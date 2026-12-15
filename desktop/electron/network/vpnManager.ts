import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import type { VpnNodeConfig, VpnProtocol, VpnRoutingMode, VpnSettings } from "../../shared/types/settings";

export interface VpnRuntimeStatus {
  connected: boolean;
  runningEngine: "sing-box" | "direct-proxy" | "none";
  activeNodeId: string | null;
  activeNodeName: string | null;
  routingMode: VpnRoutingMode;
  effectiveProxyUrl: string | null;
  singBoxAvailable: boolean;
  singBoxPath: string | null;
  lastError: string | null;
  connectedSince: number | null;
}

export const LOCAL_BYPASS_RULES = [
  "localhost",
  "127.0.0.1",
  "::1",
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "*.local",
];

/**
 * Parses common VPN/Proxy share URIs (`vless://`, `vmess://`, `trojan://`, `ss://`, `hy2://`,
 * `socks5://`, `http://`, or WireGuard `[Interface]` INI blocks) into normalized VpnNodeConfig objects.
 */
export function parseVpnUri(rawInput: string): VpnNodeConfig | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // WireGuard .conf block
  if (/\[Interface\]/i.test(trimmed) && /\[Peer\]/i.test(trimmed)) {
    const endpointMatch = /Endpoint\s*=\s*([^\s:#]+):(\d+)/i.exec(trimmed);
    return {
      id: `vpn_${crypto.randomUUID().slice(0, 8)}`,
      name: endpointMatch ? `WireGuard (${endpointMatch[1]})` : "WireGuard Node",
      protocol: "wireguard",
      host: endpointMatch?.[1] ?? "0.0.0.0",
      port: Number(endpointMatch?.[2] ?? 51820),
      rawUri: trimmed,
    };
  }

  // VMess base64 JSON URI
  if (trimmed.startsWith("vmess://")) {
    try {
      const jsonStr = Buffer.from(trimmed.slice("vmess://".length), "base64").toString("utf8");
      const obj = JSON.parse(jsonStr) as Record<string, unknown>;
      const host = String(obj.add ?? obj.host ?? "");
      const port = Number(obj.port ?? 443);
      if (!host) return null;
      return {
        id: `vpn_${crypto.randomUUID().slice(0, 8)}`,
        name: String(obj.ps ?? `VMess ${host}`),
        protocol: "vmess",
        host,
        port,
        rawUri: trimmed,
      };
    } catch {
      return null;
    }
  }

  // Standard URL-parseable schemes: vless, trojan, ss, hy2, hysteria2, socks5, socks, http, https
  try {
    const u = new URL(trimmed);
    const scheme = u.protocol.replace(/:$/, "").toLowerCase();
    let protocol: VpnProtocol | null = null;
    if (scheme === "vless") protocol = "vless";
    else if (scheme === "trojan") protocol = "trojan";
    else if (scheme === "ss") protocol = "shadowsocks";
    else if (scheme === "hy2" || scheme === "hysteria2") protocol = "hysteria2";
    else if (scheme === "socks5" || scheme === "socks" || scheme === "socks5h") protocol = "socks5";
    else if (scheme === "http" || scheme === "https") protocol = "http";
    if (!protocol) return null;

    let host = u.hostname;
    let port = Number(u.port || (protocol === "http" ? 8080 : protocol === "socks5" ? 1080 : 443));

    // Handle legacy base64-encoded ss://base64(method:pass@host:port)#name
    if (protocol === "shadowsocks" && !u.password && u.username && !host.includes(".")) {
      const decoded = Buffer.from(decodeURIComponent(u.username), "base64").toString("utf8");
      const atIdx = decoded.lastIndexOf("@");
      if (atIdx > 0) {
        const hp = decoded.slice(atIdx + 1).split(":");
        host = hp[0] || host;
        port = Number(hp[1] || port);
      }
    }

    const label = u.hash ? decodeURIComponent(u.hash.slice(1)).trim() : `${protocol.toUpperCase()} ${host}:${port}`;
    return {
      id: `vpn_${crypto.randomUUID().slice(0, 8)}`,
      name: label || `${protocol.toUpperCase()} ${host}`,
      protocol,
      host,
      port,
      rawUri: trimmed,
    };
  } catch {
    return null;
  }
}

export function parseVpnBatch(text: string): VpnNodeConfig[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (/\[Interface\]/i.test(trimmed) && /\[Peer\]/i.test(trimmed)) {
    const wg = parseVpnUri(trimmed);
    return wg ? [wg] : [];
  }
  // Support base64-encoded subscription bodies
  let rawLines = trimmed;
  if (!trimmed.includes("://") && /^[A-Za-z0-9+/=\r\n]+$/.test(trimmed)) {
    try {
      const decoded = Buffer.from(trimmed.replace(/\s+/g, ""), "base64").toString("utf8");
      if (decoded.includes("://")) rawLines = decoded;
    } catch {
      // keep raw
    }
  }
  const out: VpnNodeConfig[] = [];
  for (const line of rawLines.split(/\r?\n/)) {
    const parsed = parseVpnUri(line);
    if (parsed) out.push(parsed);
  }
  return out;
}

/**
 * Generates a clean user-space `sing-box` JSON configuration with loopback mixed/SOCKS5 inbound
 * and strict RFC1918 + localhost bypass split-tunnel routing (zero admin UAC required!).
 */
export function buildSingBoxConfig(
  node: VpnNodeConfig,
  opts: { localSocksPort: number; localHttpPort: number; routingMode: VpnRoutingMode },
): Record<string, unknown> {
  const outbound = buildSingBoxOutbound(node);
  return {
    log: { level: "warn", timestamp: false },
    dns: {
      servers: [
        { tag: "doh", address: "https://1.1.1.1/dns-query", detour: "proxy" },
        { tag: "local", address: "local", detour: "direct" },
      ],
      rules: [{ domain_suffix: ["localhost", "local"], server: "local" }],
      final: "doh",
    },
    inbounds: [
      {
        type: "socks",
        tag: "socks-in",
        listen: "127.0.0.1",
        listen_port: opts.localSocksPort,
      },
      {
        type: "http",
        tag: "http-in",
        listen: "127.0.0.1",
        listen_port: opts.localHttpPort,
      },
    ],
    outbounds: [
      outbound,
      { type: "direct", tag: "direct" },
      { type: "block", tag: "block" },
    ],
    route: {
      rules: [
        { ip_is_private: true, outbound: "direct" },
        { ip_cidr: ["127.0.0.0/8", "::1/128", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"], outbound: "direct" },
        { domain: ["localhost"], outbound: "direct" },
        { domain_suffix: ["local", "lan", "home.arpa"], outbound: "direct" },
      ],
      final: opts.routingMode === "OFF" ? "direct" : "proxy",
    },
  };
}

function buildSingBoxOutbound(node: VpnNodeConfig): Record<string, unknown> {
  if (node.protocol === "socks5") {
    const u = new URL(node.rawUri);
    return {
      type: "socks",
      tag: "proxy",
      server: node.host,
      server_port: node.port,
      ...(u.username ? { username: decodeURIComponent(u.username) } : {}),
      ...(u.password ? { password: decodeURIComponent(u.password) } : {}),
    };
  }
  if (node.protocol === "http") {
    const u = new URL(node.rawUri);
    return {
      type: "http",
      tag: "proxy",
      server: node.host,
      server_port: node.port,
      ...(u.username ? { username: decodeURIComponent(u.username) } : {}),
      ...(u.password ? { password: decodeURIComponent(u.password) } : {}),
    };
  }
  if (node.protocol === "vless") {
    const u = new URL(node.rawUri);
    const params = u.searchParams;
    const sec = params.get("security") ?? "none";
    const sni = params.get("sni") ?? node.host;
    const out: Record<string, unknown> = {
      type: "vless",
      tag: "proxy",
      server: node.host,
      server_port: node.port,
      uuid: decodeURIComponent(u.username),
      ...(params.get("flow") ? { flow: params.get("flow") } : {}),
    };
    if (sec === "tls" || sec === "reality") {
      out.tls = {
        enabled: true,
        server_name: sni,
        utls: { enabled: true, fingerprint: params.get("fp") || "chrome" },
        ...(sec === "reality"
          ? {
              reality: {
                enabled: true,
                public_key: params.get("pbk") ?? "",
                short_id: params.get("sid") ?? "",
              },
            }
          : {}),
      };
    }
    const netType = params.get("type");
    if (netType === "ws") {
      out.transport = {
        type: "ws",
        path: params.get("path") || "/",
        ...(params.get("host") ? { headers: { Host: params.get("host") } } : {}),
      };
    } else if (netType === "grpc") {
      out.transport = { type: "grpc", service_name: params.get("serviceName") || "" };
    }
    return out;
  }
  if (node.protocol === "trojan") {
    const u = new URL(node.rawUri);
    return {
      type: "trojan",
      tag: "proxy",
      server: node.host,
      server_port: node.port,
      password: decodeURIComponent(u.username),
      tls: {
        enabled: true,
        server_name: u.searchParams.get("sni") || node.host,
      },
    };
  }
  if (node.protocol === "shadowsocks") {
    const u = new URL(node.rawUri);
    let method = "aes-256-gcm";
    let password = decodeURIComponent(u.password || "");
    if (u.username && !u.password) {
      const dec = Buffer.from(decodeURIComponent(u.username), "base64").toString("utf8");
      const [m, p] = dec.split(":");
      if (m) method = m;
      if (p) password = p;
    } else if (u.username) {
      method = decodeURIComponent(u.username);
    }
    return {
      type: "shadowsocks",
      tag: "proxy",
      server: node.host,
      server_port: node.port,
      method,
      password,
    };
  }
  if (node.protocol === "hysteria2") {
    const u = new URL(node.rawUri);
    return {
      type: "hysteria2",
      tag: "proxy",
      server: node.host,
      server_port: node.port,
      password: decodeURIComponent(u.username),
      tls: { enabled: true, server_name: u.searchParams.get("sni") || node.host },
    };
  }
  // Fallback direct
  return { type: "direct", tag: "proxy" };
}

export function tcpPingNode(host: string, port: number, timeoutMs = 3_000): Promise<number | null> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const sock = net.createConnection({ host, port });
    let settled = false;
    const done = (val: number | null) => {
      if (settled) return;
      settled = true;
      sock.destroy();
      resolve(val);
    };
    sock.setTimeout(timeoutMs);
    sock.once("connect", () => done(Date.now() - t0));
    sock.once("timeout", () => done(null));
    sock.once("error", () => done(null));
  });
}

export class VpnManager {
  private proc: ChildProcess | null = null;
  private status: VpnRuntimeStatus;

  constructor(
    private readonly userDataDir: string,
    private readonly onProxyChanged?: (proxyUrl: string | null) => void,
  ) {
    const sbPath = this.resolveSingBoxBinary();
    this.status = {
      connected: false,
      runningEngine: "none",
      activeNodeId: null,
      activeNodeName: null,
      routingMode: "AI_AND_BROWSER",
      effectiveProxyUrl: null,
      singBoxAvailable: Boolean(sbPath),
      singBoxPath: sbPath,
      lastError: null,
      connectedSince: null,
    };
  }

  resolveSingBoxBinary(): string | null {
    const exe = process.platform === "win32" ? "sing-box.exe" : "sing-box";
    const resPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ?? "";
    const candidates = [
      path.join(this.userDataDir, "bin", exe),
      path.join(resPath, "resources", "bin", exe),
      path.resolve(__dirname, "..", "..", "..", "resources", "bin", exe),
    ];
    return candidates.find((c) => fs.existsSync(c)) ?? null;
  }

  getStatus(): VpnRuntimeStatus {
    const sbPath = this.resolveSingBoxBinary();
    this.status.singBoxAvailable = Boolean(sbPath);
    this.status.singBoxPath = sbPath;
    return { ...this.status };
  }

  async pingAllNodes(nodes: VpnNodeConfig[]): Promise<Record<string, number | null>> {
    const entries = await Promise.all(
      nodes.map(async (n) => [n.id, await tcpPingNode(n.host, n.port, 3_000)] as const),
    );
    return Object.fromEntries(entries);
  }

  async connect(vpnSettings: VpnSettings): Promise<VpnRuntimeStatus> {
    this.disconnect();
    if (!vpnSettings.enabled || vpnSettings.routingMode === "OFF") {
      return this.getStatus();
    }

    let node = vpnSettings.nodes.find((n) => n.id === vpnSettings.activeNodeId) ?? vpnSettings.nodes[0] ?? null;
    if (vpnSettings.autoFastest && vpnSettings.nodes.length > 1) {
      const pings = await this.pingAllNodes(vpnSettings.nodes);
      const reachable = vpnSettings.nodes
        .filter((n) => typeof pings[n.id] === "number")
        .sort((a, b) => (pings[a.id] ?? 99999) - (pings[b.id] ?? 99999));
      if (reachable[0]) node = reachable[0];
    }

    if (!node) {
      this.status.lastError = "No VPN/proxy node configured.";
      return this.getStatus();
    }

    // Direct SOCKS5 / HTTP nodes work natively with ZERO external binary required!
    if (node.protocol === "socks5" || node.protocol === "http") {
      this.status = {
        ...this.getStatus(),
        connected: true,
        runningEngine: "direct-proxy",
        activeNodeId: node.id,
        activeNodeName: node.name,
        routingMode: vpnSettings.routingMode,
        effectiveProxyUrl: node.rawUri,
        lastError: null,
        connectedSince: Date.now(),
      };
      this.onProxyChanged?.(node.rawUri);
      return this.getStatus();
    }

    // VLESS / VMess / Trojan / Shadowsocks / Hysteria2 / WireGuard use user-space sing-box
    const sbPath = this.resolveSingBoxBinary();
    if (!sbPath) {
      this.status.lastError =
        `Protocol "${node.protocol}" requires sing-box binary in ${path.join(this.userDataDir, "bin")} (or use a direct socks5:// / http:// node).`;
      return this.getStatus();
    }

    const socksPort = vpnSettings.localSocksPort || 10808;
    const httpPort = vpnSettings.localHttpPort || 10809;
    const cfg = buildSingBoxConfig(node, {
      localSocksPort: socksPort,
      localHttpPort: httpPort,
      routingMode: vpnSettings.routingMode,
    });
    const cfgDir = path.join(this.userDataDir, "vpn");
    fs.mkdirSync(cfgDir, { recursive: true });
    const cfgFile = path.join(cfgDir, "sing-box-active.json");
    fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2), "utf8");

    const child = spawn(sbPath, ["run", "-c", cfgFile], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.proc = child;
    let stderr = "";
    child.stderr?.on("data", (d: Buffer) => {
      if (stderr.length < 2000) stderr += d.toString("utf8");
    });
    child.on("exit", (code) => {
      if (this.proc === child) {
        this.proc = null;
        this.status.connected = false;
        this.status.runningEngine = "none";
        this.status.effectiveProxyUrl = null;
        if (code && code !== 0) this.status.lastError = stderr.trim() || `sing-box exited (${code})`;
        this.onProxyChanged?.(null);
      }
    });

    const localProxy = `http://127.0.0.1:${httpPort}`;
    this.status = {
      ...this.getStatus(),
      connected: true,
      runningEngine: "sing-box",
      activeNodeId: node.id,
      activeNodeName: node.name,
      routingMode: vpnSettings.routingMode,
      effectiveProxyUrl: localProxy,
      lastError: null,
      connectedSince: Date.now(),
    };
    this.onProxyChanged?.(localProxy);
    return this.getStatus();
  }

  disconnect(): void {
    if (this.proc) {
      try { this.proc.kill(); } catch { /* ignore */ }
      this.proc = null;
    }
    this.status.connected = false;
    this.status.runningEngine = "none";
    this.status.activeNodeId = null;
    this.status.activeNodeName = null;
    this.status.effectiveProxyUrl = null;
    this.status.connectedSince = null;
    this.onProxyChanged?.(null);
  }
}
