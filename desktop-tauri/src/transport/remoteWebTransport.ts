/**
 * Mobile/Web Remote Transport Adapter for porting KX3 Code UI to Android/iOS (Tauri v2 Mobile or PWA).
 * Speaks the exact same REST + WebSocket protocol defined in `crates/kx3-remote-protocol`.
 */

export interface MobileRemoteCredentials {
  hostUrl: string;
  token: string;
  hostName: string;
  deviceId: string;
}

const STORAGE_KEY = "kx3:mobile-remote-creds";

export function loadMobileRemoteCredentials(): MobileRemoteCredentials | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as MobileRemoteCredentials) : null;
  } catch {
    return null;
  }
}

export function saveMobileRemoteCredentials(creds: MobileRemoteCredentials | null) {
  try {
    if (!creds) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(creds));
  } catch {
    // ignore storage errors
  }
}

export class RemoteWebTransport {
  private ws: WebSocket | null = null;
  private listeners = new Set<(event: Record<string, unknown>) => void>();

  constructor(private creds: MobileRemoteCredentials) {}

  static async pairWithPin(
    hostUrl: string,
    pin: string,
    deviceName = "KX3 Mobile",
    platform = "mobile",
  ): Promise<MobileRemoteCredentials> {
    const base = hostUrl.replace(/\/+$/, "");
    const res = await fetch(`${base}/api/v1/pair/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin, deviceName, platform }),
    });
    if (!res.ok) {
      throw new Error(`Pairing failed (HTTP ${res.status}): ${await res.text()}`);
    }
    const data = (await res.json()) as {
      token: string;
      hostName: string;
      deviceId: string;
    };
    const creds: MobileRemoteCredentials = {
      hostUrl: base,
      token: data.token,
      hostName: data.hostName,
      deviceId: data.deviceId,
    };
    saveMobileRemoteCredentials(creds);
    return creds;
  }

  private headers(): HeadersInit {
    return {
      Authorization: `Bearer ${this.creds.token}`,
      "Content-Type": "application/json",
    };
  }

  async bootstrap(): Promise<Record<string, unknown>> {
    const res = await fetch(`${this.creds.hostUrl}/api/v1/bootstrap`, {
      headers: this.headers(),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as Record<string, unknown>;
  }

  async sendMessage(threadId: string, content: string): Promise<void> {
    await fetch(`${this.creds.hostUrl}/api/v1/threads/${encodeURIComponent(threadId)}/send`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ content }),
    });
  }

  async resolveApproval(approvalId: string, approved: boolean): Promise<void> {
    await fetch(`${this.creds.hostUrl}/api/v1/approvals/${encodeURIComponent(approvalId)}`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ approved }),
    });
  }

  connectEvents(onEvent: (ev: Record<string, unknown>) => void): () => void {
    this.listeners.add(onEvent);
    if (!this.ws || this.ws.readyState > WebSocket.OPEN) {
      const wsBase = this.creds.hostUrl.replace(/^http/, "ws");
      this.ws = new WebSocket(`${wsBase}/api/v1/ws?token=${encodeURIComponent(this.creds.token)}`);
      this.ws.onmessage = (e) => {
        try {
          const parsed = JSON.parse(String(e.data)) as Record<string, unknown>;
          this.listeners.forEach((fn) => fn(parsed));
        } catch {
          // ignore malformed frame
        }
      };
    }
    return () => {
      this.listeners.delete(onEvent);
      if (this.listeners.size === 0 && this.ws) {
        this.ws.close();
        this.ws = null;
      }
    };
  }

  sendCommand(cmd: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(cmd));
    }
  }
}
