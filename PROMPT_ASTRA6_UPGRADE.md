================================================================================
INVOKER KX3 DESKTOP v5.0 — MASTER ENGINEERING PROMPT FOR GPT-6 ASTRA (ASTRA 6)
================================================================================
Target Repo       : e:\agentkx3\desktop (baseline commit 613be6d, 61/61 tests passing)
Architecture Map  : e:\agentkx3\HARNESS_MAP.md (READ THIS FIRST before touching code)
Execution Rule    : Run ONE PHASE per focused session (Phase 1 -> Gate -> Commit ->
                    Phase 2 -> Gate -> Commit -> Phase 3 -> Gate -> Commit -> Phase 4).
                    Never skip the verification gate or introduce partial stubs.
================================================================================


################################################################################
[SYSTEM BRIEF & NON-NEGOTIABLE INVARIANTS — INCLUDE WITH EVERY PHASE]
################################################################################

You are a Principal Systems & Product UI Engineer upgrading `InvokerKX3 Desktop`
inside `e:\agentkx3\desktop`.

FIRST ACTION:
Read `e:\agentkx3\HARNESS_MAP.md` to orient yourself on every file, SQLite table,
RPC route, Rust sidecar command, and verified audit finding. Verify exact line
numbers directly in files before editing; never assume or hallucinate symbols.

NON-NEGOTIABLE INVARIANTS:
1. ZERO VISUAL SLOP & CALM PRECISION:
   - Eliminate ALL glossy pink/purple jelly buttons, rainbow rotating borders
     (`kx-irid-rotate`), infinite `background-position` shimmer sweeps
     (`kx-irid-flow`), multi-layer specular bevels, and clashing radial ambient
     blobs.
   - Establish ONE cohesive, ultra-legible, tactile Obsidian Carbon design system
     inspired by Linear, Raycast, Cursor, OpenCode Desktop, and Anthropic Claude
     Desktop: flat disciplined dark planes (`#09090B`, `#0F0F12`, `#151519`,
     `#1C1C22`), crisp `1px` hairlines (`rgba(255,255,255,0.08)`), subtle surface
     elevation on hover (`rgba(255,255,255,0.06)`), ONE restrained accent token
     (`var(--kx-primary)`), clean micro-transitions (`120ms ease-out`, zero bounce,
     zero idle animations), and crystal-clear visual hierarchy where the eye
     immediately distinguishes primary action vs secondary controls vs quiet metadata.
   - Keep `button:active` subtle (opacity/surface press, zero layout-jittering
     scale/translate collisions).
2. PRESERVE EVERY WORKING FEATURE & USER CUSTOMIZATION:
   - KEEP the Dota Tier & XP progression system (`profileProgress.ts`,
     `DotaProfileModal.tsx`, real tier icons in `public/assets/heroes/`).
   - KEEP `Heroes` inside `Sidebar.tsx` (NOT in `TopBar.tsx`).
   - KEEP Left Sidebar monochrome obsidian aesthetic (clean, crisp, readable —
     remove exaggerated white outer blur halos while keeping clean monochrome clarity).
   - KEEP Patrick Jane ASCII + Custom Image-to-ASCII studio (Desktop + CLI sync via
     `custom-ascii.json` and `/v1/ascii`).
   - KEEP real vendor SVGs (`public/assets/vendors/ic_vendor_*.svg`), DPAPI
     `secretVault.ts`, `kx3://setup` deep links, Cloudflare 3-mode engine, VPN,
     SSH/SFTP, Dev Browser, Media Studio, autonomous `kx3-core.exe` + `--headless`
     daemon, and single-file zero-external-imports `electron/cli/kx3Tui.ts`.
3. STRICT CORRECTNESS & VERIFICATION GATE (REQUIRED AT END OF EVERY PHASE):
   - Keep `kx3Tui.ts` 100% single-file with Node built-ins only (`node:*`).
   - Preserve `LocalRpcServer` `GET /v1/health` `version: "4.0.0"` and optional
     fields on `LocalRpcDeps` so existing tests never break.
   - At the end of EVERY phase, run inside `e:\agentkx3\desktop`:
       npm run typecheck && npm test && npm run build
     (and `npm run build:rust` whenever `crates/kx3-core/` changes).
   - Report exact files modified, tests added/passed, and observed command output.


################################################################################
=== PHASE 1 OF 4: CRITICAL BUGFIXES, CORRECTNESS & DEAD CODE CLEANUP ===
################################################################################

OBJECTIVE:
Eliminate every verified bug in the current harness, renderer markdown/code
handling, hash anchoring, timers, and dead files before optimizing performance
or redesigning the UI.

TASKS:
1.1. UNIFY LINE-HASH ALGORITHM BETWEEN RUST `kx3-core` & TS `toolsFiles.ts`
- Problem (verified): `crates/kx3-core/src/main.rs` hashes lines with `blake3`
  while `electron/harness/toolsFiles.ts` (`computeLineHash`) hashes lines with
  `sha1`. Using `NativeCoreBridge.hashFileLines` with `hash_patch_file` breaks
  100% of patches.
- Fix: Standardize BOTH `crates/kx3-core/src/main.rs` and
  `electron/harness/toolsFiles.ts` on the exact same 4-hex-char deterministic
  line hash:
  - Either use `sha256` in both (`crypto.createHash("sha256")` in Node + pure
    lightweight SHA-256 or keep `blake3` in Rust and add a tiny 40-line zero-dep
    pure-TS SHA-256/BLAKE3 match — cleanest choice: keep `crypto.createHash("sha256")`
    in Node AND implement/use exact identical SHA-256 in `kx3-core` OR keep
    `blake3` in Rust only if matched bit-for-bit in TS; SHA-256 via `sha2` or
    zero-dep 50-line SHA-256 in Rust guarantees zero extra binary bloat and
    bit-identical hashes across Node and Rust!).
  - Add a unit test asserting `computeLineHash(line)` in TS matches
    `kx3-core.exe hash_file` output bit-for-bit on CRLF and LF files.

1.2. FIX MARKDOWN + KATEX CORRUPTION INSIDE CODE BLOCKS (`MessageItem.tsx`)
- Problem (verified): `renderMarkdownWithKatex` in
  `src/components/chat/MessageItem.tsx` runs regex replacements for `$...$`,
  `$$...$$`, and `==...==` BEFORE `marked.parse()`, corrupting fenced code blocks
  and inline backtick code containing `$env:PATH`, `$$`, or `==`.
- Fix:
  - Extract a clean tested utility `src/utils/markdownRenderer.ts`.
  - Protect fenced code blocks (```` ```...``` ````) and inline code spans
    (`` `...` ``) with unique sentinel placeholders BEFORE running KaTeX and
    `<mark>` transforms, then restore them cleanly before `marked.parse()`.
  - Add copy-code button enhancement + language header badge cleanly without
    breaking HTML escaping or XSS safety (sanitize dangerous `<script>`/`on*`
    attributes on rendered HTML).

1.3. FIX `file:///#L10-L20` LINE-ANCHOR NAVIGATION (`MessageItem.tsx` + `EditorDiffTab.tsx`)
- Problem (verified): Clicking `[file.ts](file:///E:/repo/file.ts#L10-L20)` in
  `MessageItem.tsx` leaves `#L10-L20` in the path passed to `openFileInWorkbench`.
- Fix:
  - Parse optional `#L(\d+)(?:-L(\d+))?` from `file:///` links cleanly, strip
    the hash fragment before passing `localPath`, and pass `openEditorLine` in
    `useWorkstationStore` so Monaco in `EditorDiffTab.tsx` scrolls straight to
    and highlights that exact line!

1.4. FIX `ChatView.tsx` BUSY TIMER EFFECT LOOP & ISOLATE LEAF COUNTER
- Problem (verified): `ChatView.tsx` lines 131-146 put `busyStartedAt` inside
  the dependency array of the `200ms` `setInterval` effect that sets it, AND
  re-render the entire `ChatView` 5 times/sec just to show elapsed seconds.
- Fix: Extract a tiny memoized `<ElapsedTimer startedAt={...} />` component
  with a clean `500ms` interval so `ChatView` itself NEVER re-renders on timer ticks.

1.5. FIX STALE FAVORITES, ORPHANED FILES & AUDIT EDGE CASES
- Delete unused dead component `src/components/chat/AsciiEyeCanvas.tsx` (confirm
  zero imports across `src/` and `tests/`).
- Update `createDefaultSettings().favoriteModels` in `electron/db/settingsStore.ts`
  to match current provider/model IDs (`deepseek-v4-pro`, `claude-opus-5-5`,
  `gpt-6-astra`, `gemini-4-neon`).
- Audit `LocalRpcServer` (`localServer.ts`) `stop()` so it removes stale
  `rpc-endpoint.json` when shutting down cleanly (only if its own `pid` matches).
- Audit `Composer.tsx` voice `MediaRecorder` stream tracks cleanup on unmount so
  microphone handles are never leaked.

VERIFICATION GATE (PHASE 1):
- Add tests in `tests/v5Phase1Fixes.test.ts`:
  1) `renderMarkdownWithKatex` leaves `$PATH`, `$$`, `a == b == c` untouched inside
     fenced & inline code while still rendering real math `$x^2 + y^2$` outside code;
  2) `parseFileLinkTarget("file:///E:/repo/a.ts#L42-L50")` returns exact path + line `42`;
  3) TS `computeLineHash` matches Rust `kx3-core` hash bit-for-bit.
- Run: `npm run build:rust && npm run typecheck && npm test && npm run build`.
=== END PHASE 1 ===


################################################################################
=== PHASE 2 OF 4: MAXIMUM SPEED ENGINE (PERSISTENT RUST CORE + ZERO-JANK RENDERER) ===
################################################################################

OBJECTIVE:
Push both Desktop GUI and CLI latency to best-in-class speed: zero main-thread
FS stalls, zero O(N²) markdown re-renders during streaming, zero wasted Sidebar
re-renders at 125 Hz, and persistent Rust native acceleration.

TASKS:
2.1. PERSISTENT RUST `kx3-core --stdio` WORKER BRIDGE (`nativeCoreBridge.ts`)
- Upgrade `electron/harness/nativeCoreBridge.ts`:
  - Keep a lazy-started, auto-restarting persistent `kx3-core.exe --stdio` child
    process with JSON-RPC request/response ID multiplexing and idle shutdown
    (after 60s inactivity) — eliminates ~35ms Windows process spawn overhead on
    every call!
  - Wire `NativeCoreBridge` into:
    1) `toolsHarness.ts` (`index_project` and `grep_files` fallback) — replace
       blocking `fs.readdirSync` / `fs.readFileSync` loops on the Electron main
       thread with async `NativeCoreBridge.indexWorkspace` + `extractOutline`!
    2) `rpc/localServer.ts` (`GET /v1/workspace/files`) — use `NativeCoreBridge`
       with a 5-second per-cwd file-list cache so `@file` autocomplete answers
       in <5ms even on 20,000-file repos!
    3) `ipc/registerHandlers.ts` (`workspace:getIndex` and new `workspace:searchFiles`
       for GUI `@file` autocomplete).
- Add a Rust `repo_map` RPC method in `crates/kx3-core/src/main.rs` (Aider pattern):
  - Indexes workspace in parallel via `rayon`, extracts top-level symbols
    (`class`, `struct`, `interface`, `fn`, `function`, `def`, `export const`),
    ranks files by symbol density + manifest importance, and returns a compact
    <= 4 KB structural map in <40ms!

2.2. INCREMENTAL BLOCK-MEMOIZED STREAMING MARKDOWN (`src/utils/markdownRenderer.ts` + `MessageItem.tsx`)
- Replace O(N²) whole-document `marked.parse()` during streaming:
  - Split incoming markdown into `stableBlocks: string[]` (completed paragraphs,
    closed code fences, headings, tables, lists) + `tailBlock: string` (the single
    actively growing block at the end).
  - Render `stableBlocks` via `React.memo(<MarkdownBlock block={b} />)` so once
    a paragraph or code block finishes streaming, its DOM is NEVER re-parsed or
    re-created!
  - Only `tailBlock` updates during streaming -> drops streaming CPU usage by
    80–95% on long responses and preserves user text selection & code scroll!

2.3. rAF-COALESCED ZUSTAND STREAMING & SELECTOR ISOLATION (`useWorkstationStore.ts` + `Sidebar.tsx`)
- In `src/store/useWorkstationStore.ts`:
  - Coalesce incoming IPC `_onStreamUpdate` bursts via a single
    `requestAnimationFrame` buffer (keeping the first token 0ms immediate and
    flushing immediately on `status === "done" | "error" | "awaiting_approval"`).
  - Track a lightweight `activeStreamingChatIds: string[]` array that ONLY
    changes reference when a chat *starts* or *finishes* streaming (NOT on every
    token chunk!).
  - Update `Sidebar.tsx` to subscribe to `activeStreamingChatIds` instead of
    `streamingDrafts` -> eliminates 125/sec full Sidebar re-renders during streaming!
  - Debounce `_onChatChanged` (80ms coalescing per `chatId`) so rapid tool-call
    bursts don't fire 6 redundant SQLite queries back-to-back.
- In `electron/harness/conversationRunner.ts`:
  - Cache `readWorkspaceRules(workspaceDir)` for 5s (invalidated on file write)
    and avoid re-calling `this.skills.list()` synchronous FS scan on every tool
    round within the same turn (snapshot once per user turn unless `create_skill`
    was called!).

2.4. LIGHTER RENDERER STARTUP & BUNDLE HYGIENE
- Audit `vite.config.ts` and `src/App.tsx`: confirm KaTeX, Mermaid, ECharts,
  Shiki, Monaco, Three.js, and XTerm stay strictly lazy-loaded (never pulled into
  initial paint path if avoidable).
- Remove unused `@font-face` preloads or redundant CSS imports if any slow first
  paint.

VERIFICATION GATE (PHASE 2):
- Add tests in `tests/v5Phase2Perf.test.ts`:
  1) `splitStableMarkdownBlocks` preserves unclosed code fences in `tailBlock`
     and freezes closed paragraphs/fences into `stableBlocks`;
  2) Persistent `NativeCoreBridge` (`--stdio` mode when `kx3-core.exe` exists +
     fallback) handles concurrent calls (`Promise.all`) and `repo_map`;
  3) `activeStreamingChatIds` reference stability across token updates in store.
- Run: `npm run build:rust && npm run typecheck && npm test && npm run build`.
=== END PHASE 2 ===


################################################################################
=== PHASE 3 OF 4: DE-SLOP DESIGN SYSTEM, CLEAN BUTTONS & INTUITIVE UX ===
################################################################################

OBJECTIVE:
Strip ALL visual slop from buttons, animations, borders, and controls. Make the
entire Desktop interface feel effortless, calm, fast, cohesive, and immediately
understandable at a glance — flagship studio craft (Linear / Raycast / Claude
Desktop / OpenCode quality), NOT neon AI slop.

TASKS:
3.1. REWRITE `src/index.css` INTO ONE UNIFIED OBSIDIAN DESIGN SYSTEM
- DELETE visual slop classes & GPU-draining infinite animations:
  - Remove `kx-irid-rotate`, `kx-irid-flow`, `.kx-iridescent-frame::before`
    rotating rainbow border, `.kx-iridescent-bar::after` moving gradient line,
    `.kx-iridescent-pill`, `.kx-iridescent-text`, `.kx-ambient-iridescent` pink/
    purple blobs, and `.kx-mono-glow-bar` animated sweep.
  - Replace glossy pink/magenta jelly `.kx-glass-btn` / `.kx-glass-btn-active` /
    `.kx-glass-icon` / `.kx-glass-danger` / `.kx-glass-switch` with clean, flat-
    elevated Obsidian primitives driven by semantic CSS tokens:
    - `--kx-surface-0: #09090B` (app chrome)
    - `--kx-surface-1: #0F0F12` (canvas / sidebar)
    - `--kx-surface-2: #16161B` (elevated composer / cards / popovers)
    - `--kx-surface-3: #1E1E25` (hover / active control fill)
    - `--kx-border-subtle: rgba(255, 255, 255, 0.07)`
    - `--kx-border-strong: rgba(255, 255, 255, 0.14)`
    - `.kx-btn` (clean `h-7` / `h-6` neutral tactile button: transparent or
      `surface-2`, `1px solid border-subtle`, subtle fill lift on hover, NO
      3-layer bevels, NO magenta glow, NO scale-bounce jitter!).
    - `.kx-btn-primary` (crisp high-contrast solid accent `var(--kx-primary)` or
      pure crisp white `#F4F4F6` with `#09090B` ink for primary CTA like Send).
    - `.kx-btn-active` (clean subtle accent tint `color-mix(in srgb, var(--kx-primary) 16%, transparent)`
      + crisp `1px` accent border — immediately readable, zero neon bloom!).
    - `.kx-btn-danger` (restrained crimson tint `rgba(239,68,68,0.14)` + crisp
      `rgba(248,113,113,0.35)` border + `#FCA5A5` text).
    - `.kx-surface-pop` (clean solid-translucent `rgba(18,18,22,0.96)` with mild
      `backdrop-filter: blur(12px)` and crisp single drop shadow `0 12px 32px rgba(0,0,0,0.55)`).
  - Fix `Sidebar.tsx` monochrome classes (`.kx-sidebar-mono`, `.kx-mono-btn`,
    `.kx-mono-btn-active`): keep strict sleek monochrome black/white contrast,
    remove fuzzy white `text-shadow` / `box-shadow: 0 0 24px` haze so labels and
    session titles look razor-sharp like Vercel/Linear dark mode.
  - Remove the conflicting global `button:active:not(:disabled) { transform: translateY(1px); }`
    on line 725 of `index.css`.

3.2. DE-CLUTTER & DECOMPOSE `Composer.tsx` FOR INSTANT CLARITY
- Refactor the 854-line `Composer.tsx` cleanly into focused subcomponents
  (`Composer.tsx`, `ComposerToolbar.tsx`, `ComposerAttachments.tsx`).
- Establish clear 2-level visual hierarchy in the Composer (inspired by Claude
  Desktop + OpenCode + T3 Code):
  - **Clean borderless textarea** inside a single crisp rounded-2xl `surface-2`
    card with a focused `1px` border highlight (`border-white/20` on focus).
  - **Single tidy bottom control bar** (no double-row button wall!):
    - Left:
      1) **Mode pill** (single clean dropdown/cycler with `Shift+Tab` hint:
         `Ultra Codex`, `Build`, `Plan`, `Debug`, `3D/UI`, `Chat` — replaces the
         7-button mode strip cluttering the top of the composer!).
      2) **Model pill** (real vendor SVG + model name + favorite star inside
         popover, not cramping the bar).
      3) **Effort pill** (clean compact label `Auto`/`High`/`Ultra`).
      4) **`+` Tools / Extras menu** (Attach file, Screenshot, Folder,
         Permissions badge, Orchestrator toggle — active badges like `Orch ×3`
         or `Unleashed` surface as quiet compact tags ONLY when non-default!).
    - Right:
      5) Quiet monospace context pill (e.g. `18k · 82% cached`) when > 0 tokens.
      6) Voice mic icon button.
      7) High-contrast **Send** (`↑`) or **Stop** (`■ Esc`) button.
- Simplify `TopBar.tsx`:
  - Unify every button to consistent `h-[26px]` calm ghost/subtle styling,
    remove rainbow underline bar, keep only essential controls: Brand, Sidebar
    toggle, Breadcrumb (`Project / Session`), `CLI`, `VPN`, `Engine Mode`,
    Workbench tabs, Window controls.
- Simplify `ChatLanding.tsx`:
  - Keep the Patrick Jane / Custom Image-to-ASCII showcase cleanly framed with a
    crisp `1px` hairline border (no spinning rainbow conic border), compact scene
    pills (`ASCII`, `Astra`, `Nebula`, `Grid`, `Off`, `+ASCII`), and 4–6 clean
    flat-elevated starter chips.

3.3. STRUCTURED COLLAPSIBLE TOOL & DIFF CARDS IN `MessageItem.tsx`
- Replace generic `<pre>Tool output (4821)</pre>` (`MessageItem.tsx:152-172`)
  with crisp Claude Code / OpenCode style **Tool Execution Cards**:
  - Group each assistant `tool_call` with its matching `TOOL` result message by
    `toolCallId` when rendering in `ChatView.tsx` / `MessageItem.tsx`!
  - Collapsed header (1 compact row, 30px height): status dot (green ok / red
    error / spinning active), clean tool label (`Read`, `Edit`, `HashPatch`,
    `Command`, `Grep`, `LSP`, `System`, `Subagent`, `MCP`), exact target summary
    (e.g. `src/App.tsx` or `npm test`), and `+12 -3` diff pill if file edited.
  - Expanded body: syntax-colored unified diff for edits, clean scrollable
    terminal box for commands, or clean preview for reads.

VERIFICATION GATE (PHASE 3):
- Audit `src/index.css` & `src/**/*.tsx`: confirm ZERO references to
  `kx-irid-rotate`, `kx-irid-flow`, `kx-iridescent-*`, or `kx-glass-btn-active`
  remain.
- Run: `npm run typecheck && npm test && npm run build`.
- Launch packaged/dev app and visually verify: zero clipped popovers, crisp
  contrast, consistent button heights, smooth scroll, working Custom ASCII +
  Effort slider + Model Picker + CLI button.
=== END PHASE 3 ===


################################################################################
=== PHASE 4 OF 4: FLAGSHIP GITHUB HARNESS PARITY (CLAUDE CODE + OPENCODE + AIDER + CLINE) ===
################################################################################

OBJECTIVE:
Port the highest-leverage battle-tested workflows from the top open-source
coding harnesses into BOTH Desktop GUI and Autonomous Crush CLI so they share
one unified, rock-solid engineering brain.

TASKS:
4.1. DECLARATIVE PERMISSION RULES ENGINE (CLAUDE CODE / OPENCODE PATTERN)
- Create `desktop/shared/domain/permissionRules.ts` + wire into `toolRegistry.ts`
  and `conversationRunner.ts`:
  - Supports ordered `allow` / `ask` / `deny` glob rules stored in project
    `.kx3/permissions.json` AND global `settings.tools.permissionRules`:
    - Examples: `read_file(**)`, `run_command(npm test*)`, `run_command(git status*)`,
      `write_file(src/**)`, `deny: read_file(.env*)`, `deny: run_command(rm -rf *)`.
  - Evaluated deterministically BEFORE falling back to coarse `permissionMode`
    (`default` / `acceptEdits` / `auto` / `plan` / `bypassPermissions`).
  - When user clicks **"Always Allow"** in GUI or `[A]` in CLI, offer/persist
    a scoped rule (e.g. `run_command(npm test*)`) rather than blindly approving
    every command globally.
  - Expose simple rules editor inside `HooksView.tsx` (or `SettingsAgentsChatTab.tsx`)
    and `/rules` command in `kx3Tui.ts`.

4.2. GUI CHECKPOINT REWIND & SESSION FORK (CLAUDE CODE / OPENCODE PARITY)
- Wire the existing `POST /v1/chats/:id/rewind` logic into a shared helper
  called by BOTH IPC (`chats:rewind`) and `LocalRpcServer`:
  - On hover of any `USER` message in `MessageItem.tsx`, add two crisp icon
    actions alongside Edit & Copy:
    1) **Rewind to here** (compact popover: *Code + Chat* / *Code only* / *Chat only*)
    2) **Fork session from here** (creates a new branched chat copying messages
       up to that turn so you can explore an alternative approach safely!).
- Add `Shift+Tab` global mode cycling in GUI `Composer.tsx` matching CLI TUI
  (`ultra_codex` -> `build` -> `plan` -> `debug` -> `design_3d` -> `chat`).

4.3. REAL FUZZY `@file` AUTOCOMPLETE IN GUI COMPOSER (OPENCODE / CLAUDE CODE / CURSOR PARITY)
- Upgrade `Composer.tsx` + `ComposerPopups.tsx`:
  - Fix `@` regex to match file paths (`/(?:^|\s)@([^\s@]*)$/`).
  - Query live workspace files via IPC `workspace:searchFiles` (backed by cached
    `NativeCoreBridge`, <5ms!) alongside the quick semantic presets (`@git`,
    `@errors`, `@diff`, `@tree`).
  - Selecting `@path/to/file.ts` inserts an interactive inline token / expands
    file context cleanly when sending (or passes relative path clearly to the
    harness so the agent reads it immediately on turn 1).

4.4. AIDER-STYLE `repo_map` TOOL + SMART AUTO-COMPACT GUARD
- Register `repo_map` read-only tool in `toolsHarness.ts` powered by Rust
  `kx3-core` `repo_map` (with async TS fallback) so in `ultra_codex` and `plan`
  modes the agent gets the full symbol map of a codebase in 1 fast tool call.
- Add automatic **Context Budget Guard** in `conversationRunner.ts`:
  - Track exact `promptTokens` and `cachedTokens` ratio per turn.
  - Surface live `ctx %` and `cache hit %` in both GUI Composer and CLI Sidebar.
  - When `promptTokens >= settings.chat.compactSuggestAt` (default 100k), emit a
    non-intrusive banner (or auto-compact if `settings.chat.autoCompact` is ON)
    so long coding sessions never hit context-limit errors mid-refactor.

4.5. CLI `kx3Tui.ts` FINAL ERGONOMICS POLISH
- Add `/rules` (show active permission rules), `/fork` (fork current session to
  a new SQLite chat), and `/map` (print instant Rust `repo_map` summary).
- Add persistent TUI preferences file (`userData/tui-prefs.json`) remembering
  the user's chosen Crush theme, sidebar visibility, and default policy filter
  across restarts!

VERIFICATION GATE (PHASE 4 & FINAL RELEASE):
- Add unit tests in `tests/v5Phase4HarnessParity.test.ts` covering:
  1) `evaluatePermissionRule` glob matching (`deny` precedence > `allow` > `ask`,
     exact command prefix & path globs);
  2) `rewindChat` (code + chat) and `forkChat` preserving original branch intact;
  3) `repo_map` output structure & bounded size;
  4) TUI prefs load/save roundtrip.
- Run FULL final verification:
  1) `cd e:\agentkx3\desktop`
  2) `npm run build:rust`
  3) `npm run typecheck`
  4) `npm test` (ALL existing 61 + all new Phase 1–4 tests passing, 0 failures)
  5) `npm run build`
  6) `npx electron-builder --win dir --x64`
  7) Run live packaged smoke verification on `release\win-unpacked\InvokerKX3.exe`
     AND autonomous `release\win-unpacked\resources\resources\bin\kx3-core.exe`
     confirming: `AUTONOMOUS_CORE_OK=True`, `HEADLESS_NO_WINDOW=True`,
     `GUI_ALIVE=True`, `GUI_HAS_WINDOW=True`, `STDERR_BYTES=0`.
=== END PHASE 4 ===
