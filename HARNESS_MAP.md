# InvokerKX3 Desktop v4.5 — Verified Harness Architecture & Audit Map

> **Repository:** `e:\agentkx3\desktop` (`invokerkx3-desktop` v4.0.0 / codebase v4.5, commit `613be6d`)  
> **Runtime Stack:** Electron `45.7.0`, React `19.3`, TypeScript `7` (`tsc`), Vite `8.4`, Tailwind CSS `v4`, Node `26` (`node:sqlite` `DatabaseSync`), Rust `kx3-core` (`blake3`, `rayon`, `ignore`, `regex`), `@lydell/node-pty`, `@xterm/xterm`, Monaco Editor, Shiki, KaTeX, Mermaid, ECharts, Three.js, MCP SDK, `@vscode/ripgrep`, Vitest `5.1` (`15` suites / `61` tests passing).

---

## 1. High-Level System Topology

```mermaid
flowchart TD
    subgraph UI["Renderer (React 19 + Zustand + Tailwind v4)"]
        App["App.tsx + TopBar + Sidebar"]
        Chat["ChatView + ChatLanding + MessageItem + Composer"]
        WB["RightWorkbench (Lineage / Diff / Browser / Terminal / Plan / Media / HUD)"]
        Views["Heroes / Servers(SSH) / Skills+MCP / Hooks / Tasks / Memory / Files / Settings"]
    end

    subgraph CLI["Autonomous Standalone CLI"]
        Core["kx3-core.exe (Rust native accelerator + auto-daemon launcher)"]
        TUI["kx3Tui.cjs (Single-file zero-dep Crush TUI, line-diff ANSI)"]
    end

    subgraph Main["Electron Main Process (GUI or --headless Daemon)"]
        IPC["ipc/registerHandlers.ts + preload.ts"]
        RPC["rpc/localServer.ts (127.0.0.1 Bearer + Delta-SSE)"]
        Runner["harness/conversationRunner.ts + subagentOrchestrator.ts"]
        Tools["harness/toolRegistry.ts (Files, Harness, LSP, System, Web, Interactive, Media, Browser, MCP)"]
        Wire["llm/completionClient.ts (Self-Healing Wire + Quirks + XML Tool Bridge)"]
        Infra["ptyManager · lspManager · sshManager · vpnManager · skillManager · mcpManager · learningEngine"]
        DB["SQLite (assistant.db): chats, messages, memories, file_revisions, subagent_runs, model_quirks, trajectories"]
        Vault["security/secretVault.ts (Electron 45 async DPAPI + AES-256-GCM)"]
    end

    UI <--> IPC
    Core --> TUI
    TUI <--> RPC
    IPC --> Runner
    RPC --> Runner
    Runner --> Tools
    Runner --> Wire
    Runner --> DB
    Tools --> Infra
    Tools -. "currently NOT wired (audit finding)" .-> Core
    Vault --> DB
```

---

## 2. Complete Verified Module Map

### 2.1. Process Entry, IPC, RPC & Security (`desktop/electron/`)
| File | Lines | Responsibility |
| :--- | ---: | :--- |
| `electron/main.ts` | 500 | Electron entry, single-instance lock, `--headless` autonomous daemon mode (upgrades seamlessly to GUI on second-instance), writes `rpc-launcher.json`, wires all services & tray/shortcuts. |
| `electron/preload.ts` | 220 | Typed `contextBridge` exposing `window.kx3.*` (`window`, `settings`, `gateway`, `chats`, `claude`, `workspace`, `pty`, `ssh`, `mcp`, `skills`, `memory`, `voice`, `providers`, `vpn`, `learning`, `browser`, `media`, `ascii`). |
| `electron/ipc/registerHandlers.ts` | 978 | All `ipcMain.handle` routes connecting Renderer to SQLite, Runner, PTY, SSH, VPN, MCP, Skills, Media, Browser Design Extractor, and `custom-ascii.json`. |
| `electron/rpc/localServer.ts` | 747 | Localhost `127.0.0.1` HTTP+SSE server (per-install 256-bit Bearer token in `userData/rpc-token`). `TCP_NODELAY`, `flushHeaders()`, **delta-only SSE** (`delta`, `reasoningDelta`), `event: approval`, `event: ask_user`. |
| `electron/security/secretVault.ts` | 177 | Non-deprecated Electron 45 `safeStorage.*Async` DPAPI master-key wrapper (`vault.dpapi.key`) + AES-256-GCM fallback. |
| `electron/security/setupDeepLink.ts` | 121 | HMAC-SHA256 signed `kx3://setup` deep link parser & verifier. |

### 2.2. Local RPC API Surface (`electron/rpc/localServer.ts`)
- **Health & Settings:** `GET /v1/health`, `POST /v1/settings/permission`, `GET /v1/models[?cached=1|refresh=1]`
- **Sessions & Streaming:** `GET/POST /v1/chats`, `GET /v1/chats/:id/messages`, `GET /v1/chats/:id/stats`, `POST /v1/chats/:id/send`, `POST /v1/chats/:id/orchestrate`, `POST /v1/chats/:id/cancel`, `POST /v1/chats/:id/compact`, `POST /v1/chats/:id/model`, `POST /v1/chats/:id/rewind`, `GET /v1/chats/:id/stream` (SSE)
- **Interactive Control:** `POST /v1/approvals/:id`, `POST /v1/ask-user/:id`
- **Revisions & Undo:** `GET /v1/chats/:id/revisions`, `GET /v1/revisions/:id/diff`, `POST /v1/revisions/rollback`
- **Workspace & Harness:** `GET /v1/subagents`, `GET /v1/skills`, `GET /v1/mcp`, `GET /v1/workspace/git`, `POST /v1/workspace/commit`, `GET /v1/workspace/files`, `GET/POST /v1/ascii`, `GET /v1/system/inspect`

### 2.3. Persistence Layer (`electron/db/`)
| File | Lines | Tables / Data |
| :--- | ---: | :--- |
| `db/database.ts` | 191 | Opens WAL-mode SQLite (`node:sqlite` `DatabaseSync`), schema v4 migrations + FTS5 full-text search index. |
| `db/chatStore.ts` | 457 | `folders`, `chats` (tree `leafId`, `harnessMode`), `messages` (`parentId` branching, token/cost telemetry, tool calls, reasoning traces). |
| `db/revisionStore.ts` | 210 | `file_revisions` + disk before/after blobs (`userData/revisions/`), Myers line diff stats, conflict-checked Undo/Redo (`skipped_changed_since`). |
| `db/memoryStore.ts` | 200 | `memories` (`INSTANT` / `LONG_TERM` + vector embeddings), `reminders`. |
| `db/subagentStore.ts` | 119 | `subagent_runs` (persisted lineage, model, role, worktree path, diff stats, transcript JSON). |
| `db/settingsStore.ts` | 378 | Encrypted `settings.json` (providers, favorites, agents, network/VPN/SSH, tools/hooks, chat, voice, UI, cloud, Dota profile XP). |
| `db/memoryBackup.ts` | 117 | ZIP export/import + E2EE cloud sync payload helpers. |

### 2.4. Agent Harness Core (`electron/harness/`)
| File | Lines | Role |
| :--- | ---: | :--- |
| `conversationRunner.ts` | 1,515 | Core multi-turn tool loop (max 28 rounds), Multi-Model Orchestrator (`parallel_swarm`, `council_synthesis`, `coder_critic`), Advisor diff reviewer, stuck-loop detector, 5s `gitBranch` cache, 8ms stream coalesce, preemptive cancel (`startingChats`/`canceledBeforeStart`). |
| `subagentOrchestrator.ts` | 339 | Concurrent subagents (full tool loop, max 4 parallel), per-subagent model override (`providerId::modelId`), optional isolated Git worktrees + follow-up messaging. |
| `toolRegistry.ts` | 162 | Permission classifier (`low`/`sensitive`/`mcp`), session allowlists, `plan` read-only gate, 24 KB tool output overflow spilling to disk. |
| `toolsFiles.ts` | 580 | `read_file` (with 4-char line hashes), `write_file`, `edit_file`, `hash_patch_file` (±15 line fuzzy relocation), `multi_edit_files` (atomic rollback), `list_files`, SSH `ssh://` remote file transparency, auto-LSP error attachment. |
| `toolsHarness.ts` | 497 | `index_project`, `grep_files` (ripgrep + Node fallback), `git_diff` (status/diff/log/worktrees/smart_diff), `auto_debug`, `progress_tracker`, `todo_write`, `use_skill`, `create_skill`. |
| `toolsLsp.ts` + `lspManager.ts` | 580 | Stdio JSON-RPC 2.0 LSP client (`typescript-language-server`, `rust-analyzer`, `pyright`, `gopls`, `clangd`, `lua-language-server`): `lsp_diagnostics`, `lsp_definition`, `lsp_references`, `lsp_hover`, `lsp_symbols`. |
| `toolsSystem.ts` | 477 | `run_command`, `run_in_pty`, `stop_command`, `run_python` (embedded Python 3.13), `inspect_windows_system` (overview/drivers/processes/services/network/kernel), `capture_screen`, `spawn_subagent`, `spawn_parallel_subagents`. |
| `toolsInteractive.ts` | 416 | `ask_user`, `show_artifact`, `read_chat`, `search_chats`, `memory_*`, `reminder_*`. |
| `toolsWeb.ts` | 267 | `web_search`, `read_webpage`, `http_request`, `get_weather`. |
| `browserDesignExtractor.ts` | 578 | `browser_extract_design`, `list_captured_assets`, `browser_console_errors` (captures CSS tokens, layout blueprint & local SVG/image assets). |
| `toolsMedia.ts` | 142 | `generate_image`, `edit_image`, `generate_video`. |
| `ptyManager.ts` | 457 | Persistent `@lydell/node-pty` sessions (100 KB scrollback ring buffer), interactive handover detection, `kx3.cmd` shim, elevated Admin `cmd.exe` launcher (`Start-Process -Verb RunAs` + non-elevated fallback). |
| `nativeCoreBridge.ts` | 190 | Bridge to Rust `kx3-core.exe` (`index`, `hash_file`, `search`, `outline`) with async TS fallback. *(Audit note: currently unused by `toolsHarness.ts` / `toolsFiles.ts`!)* |
| `gitManager.ts` | 191 | Windows-native `execFile("git")` wrapper, worktree create/remove/diffStats/land/setupHook. |
| `hookEngine.ts` | 149 | PreToolUse / PostToolUse / Stop shell & regex automation hooks. |
| `learningEngine.ts` | 179 | Trajectory recording, rating, few-shot hint retrieval, JSONL/Ollama/Unsloth dataset export. |
| `schedulerService.ts` | 131 | Cron/interval background autonomous agent tasks. |
| `offlineEmbeddings.ts` + `documentExtractor.ts` | 212 | Local ONNX embeddings (`@huggingface/transformers`) + PDF/DOCX/XLSX text extraction. |

### 2.5. LLM Wire, Network, MCP, Skills & SSH (`electron/llm/`, `mcp/`, `network/`, `ssh/`)
- **Self-Healing LLM Wire (`completionClient.ts`, `modelQuirksStore.ts`, `xmlToolBridge.ts`, `wire*.ts`, `sseClient.ts`, `httpPool.ts`):** Supports OpenAI, OpenAI Responses, Anthropic (with prompt cache breakpoints), Gemini, DeepSeek (`reasoning_content` replay), Perplexity, OpenRouter, Venice, Featherless, Ollama/LM Studio/vLLM, and Cloudflare God Mode (`gatewayClient.ts`). Automatically strips rejected params (`stream_options`, `reasoning_effort`), folds `system` role when rejected, bridges native tools to XML for uncensored/local models, and persists discovered quirks in SQLite `model_quirks`.
- **Model Catalog (`modelCatalog.ts`):** `listModelsCached()` (<2ms zero-network boot) + live remote fetch + local Ollama/LM Studio/llama.cpp/vLLM auto-discovery.
- **Built-in VPN (`vpnManager.ts`):** Local SOCKS5/HTTP proxy routing (`vless`, `vmess`, `trojan`, `ss`, `hysteria2`, `wireguard`, `socks5`, `http`), latency pinging, subscription import, DoH (`httpPool.ts`).
- **SSH/SFTP (`sshManager.ts`):** `ssh2` client, `~/.ssh/config` auto-import, SFTP browser/editor, interactive remote shell, remote telemetry.
- **Skills & MCP (`skillManager.ts`, `mcpManager.ts`):** Loads local skills + `~/.agents`, `~/.gemini`, `~/.claude`, `~/.codex`, `~/.config/opencode`; MCP stdio + Streamable HTTP + Firecrawl CLI auto-auth.

### 2.6. Native Rust Core & Autonomous CLI (`crates/kx3-core/`, `electron/cli/`)
- **`crates/kx3-core/src/main.rs` (589 lines):** Compiled with `opt-level = "z"`, LTO, stripped (~1.4 MB). Runs `--stdio` JSON-RPC sidecar (`index`, `hash_file`, `search`, `outline`), `doctor`, `admin`, and when invoked with no args (double-click) or `tui`/`cli`/`run`/`models` automatically spawns detached `InvokerKX3.exe --headless` and runs `kx3Tui.cjs`.
- **`electron/cli/kx3Tui.ts` (2,716 lines — single-file, zero external imports):** Full-screen Crush-inspired TUI with 5 themes, incremental line-diff ANSI renderer (`computeDiffFrame`), per-entry wrap cache, autonomous `--headless` self-boot, Custom Image-to-ASCII rendering, inline `/` and `@` autocomplete, multiline input (`Alt+Enter`, `^X` external editor), `Shift+Tab` mode cycling, `/rewind` (`^R` / `Esc×2`), `^D` diff/undo, `^K` models, `^O` orchestrator, `!<cmd>` direct elevated shell, live `approval` & `ask_user` banners, `/sys`/`/drivers`/`/kernel`/`/doctor`/`/copy`/`/export`/`/init`.

### 2.7. Renderer UI (`desktop/src/`)
- **State (`store/useWorkstationStore.ts`, 618 lines):** Single Zustand store holding navigation, chats/folders/messages/revisions, `streamingDrafts`, `pendingChats`, `completedChats`, approvals, asks, subagents, artifacts, skills, MCP, memories, modals.
- **Core Layout:** `App.tsx` (280L), `TopBar.tsx` (295L — Heroes removed here, kept in Sidebar), `Sidebar.tsx` (521L — monochrome black/white theme, Dota XP/Tier card), `CommandPalette.tsx` (488L), `RightWorkbench.tsx` (108L).
- **Chat Surface:** `ChatView.tsx` (397L), `ChatLanding.tsx` (437L — Patrick Jane + Custom Image-to-ASCII studio), `PatrickJaneAsciiCanvas.tsx` (173L), `Composer.tsx` (799L), `ComposerPopups.tsx` (591L), `MessageItem.tsx` (344L), `NebulaEffortPopover.tsx` (215L), `OrchestratorPopover.tsx` (272L), `WorkSummaryCard.tsx` (359L), `RichOutputs.tsx` (275L), `SideChatDrawer.tsx` (94L).
- **Shared Domain (`desktop/shared/`):** `systemPrompt.ts` (2-part cache-stable prefix + volatile tail), `taskModelRouter.ts` (policy/vendor/task classifier), `themes.ts`, `profileProgress.ts` (Dota Tiers), `dotaHeroStats.ts`, `slashCommands.ts`, `types/ascii.ts`.

---

## 3. Verified Audit Findings (Exact Bugs, Bottlenecks & UI Slop)

### 3.1. Concrete Bugs (Verified in Source)
1. **Hash Algorithm Mismatch (`kx3-core` vs `toolsFiles.ts`):**
   - `crates/kx3-core/src/main.rs:58` computes 4-char line hashes with **`blake3`**.
   - `electron/harness/toolsFiles.ts:36` computes 4-char line hashes with **`sha1`**.
   - Wiring `NativeCoreBridge.hashFileLines` into `read_file` without unifying the hash function causes 100% `hash_patch_file` anchor mismatches.
2. **KaTeX & `<mark>` Regex Corrupts Code Blocks (`src/components/chat/MessageItem.tsx:21-44`):**
   - `renderMarkdownWithKatex` runs `$...$`, `$$...$$`, and `==...==` regex replacements on the raw markdown string **before** `marked.parse()`. Code fences containing PowerShell `$env:PATH`, shell `$$`, or `if (a == b && c == d)` get mangled into broken KaTeX/HTML markup.
3. **`file:///` Line-Anchor Clicks Fail (`src/components/chat/MessageItem.tsx:133-135`):**
   - `href.slice("file:///".length)` leaves `#L10-L20` attached to the local path, causing `openFileInWorkbench` to fail opening the file instead of opening it and jumping to line 10.
4. **Effect Re-subscription Loop on Busy Timer (`src/components/chat/ChatView.tsx:134-146`):**
   - `busyStartedAt` is both set inside and listed in the dependency array of the `200ms` `setInterval` effect, tearing down and recreating the timer and forcing full `ChatView` re-renders 5×/sec.
5. **GUI `@mention` Regex Blocks File Paths (`src/components/chat/Composer.tsx:185-194`):**
   - `/(?:^|\s)@([a-zA-Z]*)$/` only matches letters and checks 4 static `MENTION_ITEMS` presets; typing `@src/App.tsx` does nothing in GUI despite working in CLI.
6. **Stale Default Favorite Models (`electron/db/settingsStore.ts:81-86`):**
   - Default favorites reference legacy IDs (`claude-sonnet-4-5`, `gpt-4.1`, `gemini-2.5-pro`) instead of current catalog defaults.
7. **Orphaned Dead File (`src/components/chat/AsciiEyeCanvas.tsx`, 213 lines):**
   - No longer imported anywhere after v4.2 migrated `ascii_eye` → `mentalist_ascii`.

### 3.2. Concrete Performance Bottlenecks
1. **Rust `kx3-core.exe` Unused in Hot Agent Loops:**
   - `electron/harness/toolsHarness.ts:66-106` (`index_project`) runs synchronous `fs.readdirSync` + `fs.readFileSync` on the Electron main thread instead of using a persistent `kx3-core --stdio` worker.
   - `electron/rpc/localServer.ts:29-79` (`scanWorkspaceFiles`) also runs synchronous `fs.readdirSync` on the main thread.
2. **O(N²) Full-Message Markdown Re-Parse During Streaming (`MessageItem.tsx:121-123`):**
   - Re-parses the entire accumulated message via `marked.parse()` + KaTeX on every chunk, replacing the whole DOM subtree and destroying text selection / horizontal code scroll.
3. **125 Hz Store Broadcast Re-Renders Unrelated Tree (`useWorkstationStore.ts:612-639`, `Sidebar.tsx:53`):**
   - `Sidebar.tsx` subscribes to the full `streamingDrafts` dictionary, causing full Sidebar re-renders up to 125×/sec on every token chunk; renderer IPC stream events are not coalesced via `requestAnimationFrame`.
4. **Sequential Chat Reload Storm (`useWorkstationStore.ts:641-646`):**
   - `_onChatChanged` calls `refreshFoldersAndChats()` then `selectChat(chatId)` on every single tool message append without debouncing or incremental message patch.
5. **Continuous 60fps CSS Repaint Loops (`src/index.css:166-285, 571-576`):**
   - Infinite `@property --kx-irid-angle` `conic-gradient` rotation (`kx-irid-rotate`) + infinite `background-position` sweeps (`kx-irid-flow`) + `backdrop-filter: blur(22px) saturate(160%)` keep GPU compositing busy even while idle.

### 3.3. Concrete UI / Button / Animation Slop Audit
1. **4 Clashing Visual Dialects Simultaneously:**
   - Left Sidebar: high-contrast monochrome white glow (`kx-sidebar-mono`, `kx-mono-btn-active`).
   - TopBar & Composer buttons: glossy magenta/purple jelly gradients + 3-layer specular inset shadows (`.kx-glass-btn`, `.kx-glass-btn-active` with `rgba(232,74,150,0.42)` → `rgba(164,82,238,0.32)`).
   - Chat background: pink/violet/blue radial blobs (`.kx-ambient-iridescent`) + animated rainbow borders (`.kx-iridescent-frame::before`, `.kx-iridescent-bar::after`).
   - Prose & Settings accents: warm terracotta (`--kx-primary: #d97757`).
2. **Conflicting Active-State Button Transform (`src/index.css:339-342` vs `line 725`):**
   - Global `button:active:not(:disabled) { transform: translateY(1px); }` collides with `.kx-glass-btn:active { transform: scale(0.965) translateY(0.5px); }` and causes micro-jitter on tabs, switches, and icon buttons.
3. **Composer Chrome Overload (`Composer.tsx`, 854 lines):**
   - Two dense rows of 11+ glossy pills with identical visual prominence (Folder + 7 Modes + Attach + Screenshot + Permissions + Model + Star + Effort + Orch + Tokens + Mic + Send) create high cognitive load on first glance.
4. **Raw Tool Output Dump (`MessageItem.tsx:152-172`):**
   - Tool execution results render as a flat generic `Tool output (4821)` toggle opening an unstyled `<pre>` instead of structured Claude Code / OpenCode / Cursor tool cards showing exact tool name, path/command, status dot, and `+added -removed` diff summary.
