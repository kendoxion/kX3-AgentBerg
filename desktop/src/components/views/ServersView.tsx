import React, { useEffect, useRef, useState } from "react";
import Editor from "@monaco-editor/react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import {
  ArrowUp,
  Bot,
  Cpu,
  Download,
  FileCode2,
  Folder,
  FolderOpen,
  HardDrive,
  Import,
  Plus,
  Power,
  RefreshCw,
  Save,
  Server,
  Terminal,
  Trash2,
  Upload,
} from "lucide-react";
import type { SshServerConfig } from "@shared/types/settings";
import { useWorkstationStore } from "@/store/useWorkstationStore";

export const ServersView: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  const navigate = useWorkstationStore((s) => s.navigate);
  const refreshFoldersAndChats = useWorkstationStore((s) => s.refreshFoldersAndChats);
  const showToast = useWorkstationStore((s) => s.showToast);

  const servers = settings?.network.sshServers ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(servers[0]?.id ?? null);
  const [connStates, setConnStates] = useState<Record<string, boolean>>({});
  const [connecting, setConnecting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<Omit<SshServerConfig, "id">>({
    name: "",
    host: "",
    port: 22,
    username: "root",
    authType: "key_file",
    privateKeyPath: "~/.ssh/id_ed25519",
    password: "",
    defaultPath: "~",
  });

  const [remotePath, setRemotePath] = useState(".");
  const [entries, setEntries] = useState<
    Array<{ name: string; path: string; isDir: boolean; size: number; mtime: number; permissions: string }>
  >([]);
  const [openFilePath, setOpenFilePath] = useState<string | null>(null);
  const [editorValue, setEditorValue] = useState("");
  const [dirty, setDirty] = useState(false);
  const [telemetry, setTelemetry] = useState<Awaited<ReturnType<typeof window.kx3.ssh.getTelemetry>> | null>(null);
  const [shellId, setShellId] = useState<string | null>(null);

  const termHostRef = useRef<HTMLDivElement>(null);

  const selectedServer = servers.find((s) => s.id === selectedId) ?? null;
  const isConnected = Boolean(selectedId && connStates[selectedId]);

  useEffect(() => {
    void window.kx3.ssh.getStates().then(setConnStates).catch(() => undefined);
  }, []);

  const loadDir = async (serverId: string, dir: string) => {
    try {
      const res = await window.kx3.ssh.sftpListDir(serverId, dir);
      setRemotePath(res.resolvedPath);
      setEntries(res.entries);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleConnectToggle = async (srv: SshServerConfig) => {
    if (connStates[srv.id]) {
      await window.kx3.ssh.disconnect(srv.id);
      if (shellId) {
        await window.kx3.ssh.closeShell(shellId);
        setShellId(null);
      }
      setConnStates(await window.kx3.ssh.getStates());
      setTelemetry(null);
      showToast(`Disconnected ${srv.name}`);
      return;
    }
    setConnecting(true);
    try {
      const res = await window.kx3.ssh.connect(srv.id);
      setConnStates(await window.kx3.ssh.getStates());
      if (res.ok) {
        showToast(`SSH connected: ${srv.name}`);
        void loadDir(srv.id, srv.defaultPath || ".");
        void window.kx3.ssh.getTelemetry(srv.id).then(setTelemetry).catch(() => undefined);
        const sh = await window.kx3.ssh.openShell(srv.id, 100, 16);
        setShellId(sh.shellId);
      } else {
        showToast(`SSH error: ${res.error}`);
      }
    } finally {
      setConnecting(false);
    }
  };

  // Mount live SSH XTerm when shellId opens
  useEffect(() => {
    const host = termHostRef.current;
    if (!shellId || !host) return;
    host.innerHTML = "";
    const term = new XTerm({
      cursorBlink: true,
      fontFamily: `"${settings?.ui.codeFontFamily ?? "JetBrains Mono"}", Consolas, monospace`,
      fontSize: 12,
      theme: { background: "#08080A", foreground: "#F4F4F6", cursor: "#34D399" },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    const subInput = term.onData((data) => void window.kx3.ssh.writeShell(shellId, data));
    const offData = window.kx3.ssh.onShellData(({ shellId: id, data }) => {
      if (id === shellId) term.write(data);
    });
    const offExit = window.kx3.ssh.onShellExit(({ shellId: id }) => {
      if (id === shellId) term.writeln("\r\n[SSH session closed]");
    });
    const doFit = () => {
      try {
        fit.fit();
        void window.kx3.ssh.resizeShell(shellId, term.cols, term.rows);
      } catch {
        // ignore
      }
    };
    const ro = new ResizeObserver(doFit);
    ro.observe(host);
    setTimeout(doFit, 60);
    return () => {
      ro.disconnect();
      subInput.dispose();
      offData();
      offExit();
      term.dispose();
    };
  }, [shellId, settings?.ui.codeFontFamily]);

  const handleSaveServer = async () => {
    if (!settings || !draft.host.trim()) return;
    const id = `ssh_${Date.now().toString(36)}`;
    const entry: SshServerConfig = {
      ...draft,
      id,
      name: draft.name.trim() || `${draft.username}@${draft.host}`,
    };
    await saveSettings({
      ...settings,
      network: { ...settings.network, sshServers: [...servers, entry] },
    });
    setSelectedId(id);
    setAdding(false);
    showToast(`Added SSH server ${entry.name}`);
  };

  const handleOpenRemoteFile = async (fp: string) => {
    if (!selectedId) return;
    try {
      const res = await window.kx3.ssh.sftpReadFile(selectedId, fp);
      setOpenFilePath(fp);
      setEditorValue(res.content);
      setDirty(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveRemoteFile = async () => {
    if (!selectedId || !openFilePath) return;
    try {
      await window.kx3.ssh.sftpWriteFile(selectedId, openFilePath, editorValue);
      setDirty(false);
      showToast(`Saved ${openFilePath} via SFTP`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const startAgentOnServer = async () => {
    if (!selectedServer) return;
    const sshUri = `ssh://${selectedServer.id}${remotePath.startsWith("/") ? remotePath : `/${remotePath}`}`;
    const folder = await window.kx3.chats.createFolder({
      name: `SSH: ${selectedServer.name}`,
      workspacePath: sshUri,
    });
    const chat = await window.kx3.chats.createChat({
      title: `Remote: ${selectedServer.name} (${remotePath})`,
      folderId: folder.id,
      harnessMode: "build",
    });
    await refreshFoldersAndChats();
    await navigate("chat", chat.id);
    showToast(`Agent bound to remote SSH workspace: ${sshUri}`);
  };

  return (
    <section className="flex h-full flex-1 overflow-hidden text-xs" style={{ background: "var(--kx-canvas)" }}>
      {/* Left Rail: Saved SSH Servers */}
      <div className="flex w-64 shrink-0 flex-col border-r border-[var(--kx-hairline)] bg-[var(--kx-sidebar)] p-2.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-[var(--kx-text)]">
            <Server size={14} className="text-[var(--kx-primary)]" />
            <span>SSH Servers</span>
          </span>
          <div className="flex items-center gap-1">
            <button
              onClick={async () => {
                const res = await window.kx3.ssh.importLocalConfig();
                if (res.ok) {
                  await useWorkstationStore.getState().refreshSettings();
                  showToast(`Imported ${res.added} host(s) from ~/.ssh/config`);
                } else {
                  showToast("No new hosts in ~/.ssh/config");
                }
              }}
              className="rounded border border-[var(--kx-hairline)] p-1 text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
              title="Import ~/.ssh/config"
            >
              <Import size={12} />
            </button>
            <button
              onClick={() => setAdding((v) => !v)}
              className="rounded border border-[var(--kx-primary)]/45 bg-[var(--kx-primary-container)]/50 p-1 text-[var(--kx-primary)]"
              title="Add SSH Server"
            >
              <Plus size={12} />
            </button>
          </div>
        </div>

        {adding && (
          <div className="mb-2.5 space-y-1.5 rounded-xl border border-[var(--kx-primary)]/40 bg-[var(--kx-surface)] p-2.5">
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="Label (e.g. Prod GPU Box)"
              className="w-full rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 text-[11px] outline-none"
            />
            <div className="flex gap-1">
              <input
                value={draft.host}
                onChange={(e) => setDraft({ ...draft, host: e.target.value })}
                placeholder="Host / IP"
                className="min-w-0 flex-1 rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono text-[11px] outline-none"
              />
              <input
                type="number"
                value={draft.port}
                onChange={(e) => setDraft({ ...draft, port: Number(e.target.value) || 22 })}
                className="w-14 rounded border border-[var(--kx-hairline)] bg-black/40 px-1.5 py-1 font-mono text-[11px] outline-none"
              />
            </div>
            <input
              value={draft.username}
              onChange={(e) => setDraft({ ...draft, username: e.target.value })}
              placeholder="Username"
              className="w-full rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono text-[11px] outline-none"
            />
            <select
              value={draft.authType}
              onChange={(e) => setDraft({ ...draft, authType: e.target.value as SshServerConfig["authType"] })}
              className="w-full rounded border border-[var(--kx-hairline)] bg-black/50 px-2 py-1 text-[11px] outline-none"
            >
              <option value="key_file" className="bg-[#111]">Private Key File</option>
              <option value="password" className="bg-[#111]">Password (DPAPI encrypted)</option>
              <option value="agent" className="bg-[#111]">SSH Agent</option>
            </select>
            {draft.authType === "key_file" && (
              <input
                value={draft.privateKeyPath ?? ""}
                onChange={(e) => setDraft({ ...draft, privateKeyPath: e.target.value })}
                placeholder="~/.ssh/id_ed25519"
                className="w-full rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono text-[11px] outline-none"
              />
            )}
            {draft.authType === "password" && (
              <input
                type="password"
                value={draft.password ?? ""}
                onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                placeholder="SSH Password"
                className="w-full rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono text-[11px] outline-none"
              />
            )}
            <button
              onClick={() => void handleSaveServer()}
              className="w-full rounded-lg py-1 font-semibold"
              style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
            >
              Save Server
            </button>
          </div>
        )}

        <div className="flex-1 space-y-1 overflow-y-auto">
          {servers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--kx-hairline)] p-4 text-center text-[11px] text-[var(--kx-text-muted)]">
              Add an SSH server or import <code className="font-mono">~/.ssh/config</code> to edit remote files via SFTP and run remote AI agents.
            </div>
          ) : (
            servers.map((srv) => {
              const online = Boolean(connStates[srv.id]);
              const active = selectedId === srv.id;
              return (
                <div
                  key={srv.id}
                  onClick={() => setSelectedId(srv.id)}
                  className={`flex cursor-pointer items-center justify-between rounded-lg border px-2.5 py-2 transition ${
                    active ? "border-[var(--kx-primary)]/50 bg-[var(--kx-surface-high)]" : "border-transparent hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-medium text-[var(--kx-text)]">
                      <span className={`h-2 w-2 rounded-full ${online ? "bg-emerald-400" : "bg-zinc-600"}`} />
                      <span className="truncate">{srv.name}</span>
                    </div>
                    <div className="truncate font-mono text-[10px] text-[var(--kx-text-muted)]">
                      {srv.username}@{srv.host}:{srv.port}
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!settings) return;
                      void saveSettings({
                        ...settings,
                        network: { ...settings.network, sshServers: servers.filter((x) => x.id !== srv.id) },
                      });
                    }}
                    className="rounded p-1 text-red-400/60 hover:bg-red-500/15 hover:text-red-300"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Main Area: Telemetry Bar + SFTP File Browser + Monaco Remote Editor + SSH PTY */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {selectedServer ? (
          <>
            {/* Top Server Header & Telemetry Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] px-4 py-2">
              <div className="flex items-center gap-3">
                <span className="font-semibold text-[var(--kx-text)]">{selectedServer.name}</span>
                <span className="font-mono text-[11px] text-[var(--kx-text-muted)]">
                  {selectedServer.username}@{selectedServer.host}:{selectedServer.port}
                </span>
                {telemetry && (
                  <div className="hidden items-center gap-2.5 font-mono text-[10.5px] text-[var(--kx-text-muted)] xl:flex">
                    <span className="flex items-center gap-1"><Cpu size={11} className="text-[var(--kx-primary)]" /> {telemetry.loadAvg}</span>
                    <span>RAM {telemetry.memUsedMb}/{telemetry.memTotalMb}MB</span>
                    <span className="flex items-center gap-1"><HardDrive size={11} /> {telemetry.diskUsage}</span>
                    {telemetry.gpuSummary && <span className="text-emerald-300">GPU: {telemetry.gpuSummary}</span>}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {isConnected && (
                  <button
                    onClick={() => void startAgentOnServer()}
                    className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-secondary)]/50 bg-[var(--kx-secondary)]/15 px-2.5 py-1 font-medium text-[var(--kx-secondary)] hover:bg-[var(--kx-secondary)]/25"
                  >
                    <Bot size={12} />
                    <span>Run AI Agent Here</span>
                  </button>
                )}
                <button
                  disabled={connecting}
                  onClick={() => void handleConnectToggle(selectedServer)}
                  className="flex items-center gap-1.5 rounded-lg px-3 py-1 font-semibold disabled:opacity-45"
                  style={{
                    background: isConnected ? "rgba(239,68,68,0.2)" : "var(--kx-primary)",
                    color: isConnected ? "#fca5a5" : "var(--kx-on-primary)",
                  }}
                >
                  <Power size={12} />
                  <span>{connecting ? "Connecting…" : isConnected ? "Disconnect" : "Connect SSH"}</span>
                </button>
              </div>
            </div>

            {isConnected ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {/* Upper Split: SFTP Explorer + Monaco Remote Editor */}
                <div className="flex min-h-0 flex-1 overflow-hidden border-b border-[var(--kx-hairline)]">
                  {/* SFTP Tree */}
                  <div className="flex w-72 shrink-0 flex-col border-r border-[var(--kx-hairline)] bg-[var(--kx-sidebar)]/60">
                    <div className="flex items-center gap-1 border-b border-[var(--kx-hairline)] px-2 py-1.5">
                      <button
                        onClick={() => {
                          const parent = remotePath.replace(/\/[^/]+\/?$/, "") || "/";
                          void loadDir(selectedServer.id, parent);
                        }}
                        className="rounded p-1 hover:bg-white/10"
                        title="Parent directory"
                      >
                        <ArrowUp size={12} />
                      </button>
                      <span className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-[var(--kx-text)]" title={remotePath}>
                        {remotePath}
                      </span>
                      <button
                        onClick={() => void loadDir(selectedServer.id, remotePath)}
                        className="rounded p-1 hover:bg-white/10"
                        title="Refresh"
                      >
                        <RefreshCw size={11} />
                      </button>
                      <button
                        onClick={() =>
                          void window.kx3.ssh.sftpUploadDialog(selectedServer.id, remotePath).then((r) => {
                            if (r.ok) {
                              showToast(`Uploaded ${r.count} file(s)`);
                              void loadDir(selectedServer.id, remotePath);
                            }
                          })
                        }
                        className="rounded p-1 hover:bg-white/10"
                        title="Upload local files via SFTP"
                      >
                        <Upload size={11} />
                      </button>
                    </div>
                    <div className="flex-1 overflow-y-auto p-1">
                      {entries.map((ent) => (
                        <div
                          key={ent.path}
                          onClick={() => (ent.isDir ? void loadDir(selectedServer.id, ent.path) : void handleOpenRemoteFile(ent.path))}
                          className={`group flex cursor-pointer items-center justify-between gap-1 rounded px-2 py-1 text-[11.5px] transition ${
                            openFilePath === ent.path ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "hover:bg-white/[0.05]"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-1.5 truncate">
                            {ent.isDir ? (
                              <Folder size={12} className="shrink-0 text-[var(--kx-primary)]/85" />
                            ) : (
                              <FileCode2 size={12} className="shrink-0 text-[var(--kx-text-muted)]" />
                            )}
                            <span className="truncate font-mono">{ent.name}</span>
                          </span>
                          {!ent.isDir && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                void window.kx3.ssh.sftpDownloadDialog(selectedServer.id, ent.path).then((r) => {
                                  if (r.ok) showToast(`Saved to ${r.localPath}`);
                                });
                              }}
                              className="rounded p-0.5 opacity-0 hover:bg-white/10 group-hover:opacity-80"
                              title="Download file"
                            >
                              <Download size={10} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Monaco Remote Editor */}
                  <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
                    <div className="flex items-center justify-between border-b border-[var(--kx-hairline)] bg-black/25 px-3 py-1">
                      <span className="truncate font-mono text-[11px] text-[var(--kx-text-muted)]">
                        {openFilePath ? `${openFilePath}${dirty ? " •" : ""}` : "Select a remote file to edit via SFTP"}
                      </span>
                      {openFilePath && (
                        <button
                          disabled={!dirty}
                          onClick={() => void handleSaveRemoteFile()}
                          className="flex items-center gap-1 rounded-md px-2.5 py-0.5 text-[11px] font-semibold disabled:opacity-35"
                          style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                        >
                          <Save size={11} />
                          <span>Save SFTP</span>
                        </button>
                      )}
                    </div>
                    <div className="flex-1 overflow-hidden">
                      {openFilePath ? (
                        <Editor
                          height="100%"
                          theme="vs-dark"
                          path={openFilePath}
                          value={editorValue}
                          onChange={(v) => {
                            setEditorValue(v ?? "");
                            setDirty(true);
                          }}
                          options={{
                            minimap: { enabled: false },
                            fontSize: 13,
                            fontFamily: settings?.ui.codeFontFamily ?? "JetBrains Mono",
                            automaticLayout: true,
                          }}
                        />
                      ) : (
                        <div className="flex h-full flex-col items-center justify-center text-[var(--kx-text-muted)]">
                          <FolderOpen size={24} className="mb-2 opacity-40" />
                          <span>Click any remote file on the left to edit it live over SFTP.</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Bottom Embedded Live SSH Shell */}
                <div className="flex h-56 shrink-0 flex-col bg-[#08080A]">
                  <div className="flex items-center gap-1.5 border-b border-[var(--kx-hairline)] bg-[#0C0C0F] px-3 py-1 font-mono text-[10.5px] text-[var(--kx-text-muted)]">
                    <Terminal size={11} className="text-emerald-400" />
                    <span>SSH Live Shell — {selectedServer.username}@{selectedServer.host}</span>
                  </div>
                  <div ref={termHostRef} className="flex-1 overflow-hidden p-1" />
                </div>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center text-center text-[var(--kx-text-muted)]">
                <Server size={28} className="mb-2 opacity-40" />
                <p className="text-sm font-medium text-[var(--kx-text)]">{selectedServer.name}</p>
                <p className="mt-1">Click Connect SSH to browse SFTP files, edit code in Monaco, open a remote shell, or launch an AI agent directly on this server.</p>
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center text-[var(--kx-text-muted)]">
            Select or add an SSH server on the left.
          </div>
        )}
      </div>
    </section>
  );
};
