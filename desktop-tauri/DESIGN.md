# KX3 Code — Design System (`DESIGN.md`)

> Mode: **Operate** (Desktop coding agent workstation — precision, calm contrast, zero decorative clutter).  
> Reference Baseline: **T3 Code Nightly (`v0.1.18-nightly.20261224.6733`)** + **Invoker KX3** progression & multi-provider harness.

## Color & Surface Hierarchy
- **Default Theme (`t3-chat` Plum Nightly):**
  - Canvas (`--background`): `#18131a` (flat, calm, zero 3D background distractions)
  - Sidebar (`--sidebar`): `#140f16` with top-left atmospheric aurora fade (`--stage-night-*`)
  - Elevated Cards & Composer (`--card`, `--composer-bg`): `#211b24` / `#221c26`
  - Selected Active Thread Card: `#251e29` with `1px solid rgba(255,255,255,0.08)`
  - Primary Accent (`--primary`): `oklch(0.55 0.21 356)` (raspberry-rose switches & active focus)
  - Borders (`--border`): `rgba(255,255,255,0.08)` hairline separation — never heavy shadows + heavy borders simultaneously.
- **Secondary Built-in OKLCH Palettes:** Obsidian (`#000000` + cobalt `oklch(57.1% 0.21 264)`), Grove, Ocean, Ember, Iris, Light.

## Typography & Rhythm
- UI font: `Inter`, `Segoe UI`, system-ui at `13.5px` base, `1.5` line-height.
- Code / hostnames / timestamps / tokens: `JetBrains Mono`, `Cascadia Code`, `Consolas` with `tabular-nums`.
- Headings use crisp weight & size (`28px` empty-state prompt, `13.5px` section headers) — zero uppercase eyebrows or gradient text.

## Core Layout Surfaces
1. **Left Sidebar:**
   - Top nightly aurora header: collapse icon, `KX3 Code` mark, `← / →` thread history.
   - Search + Filter + New Thread row.
   - **Active Thread Cards (3-row):** `[KX]` green badge + project name + timestamp → bright thread title → `[Server]` hostname + right-aligned provider icon (`Codex` swirl / `Claude` starburst / API).
   - **Settled List (1-row):** compact muted rows with collapsible count badge.
   - **Dota Rank Badge:** live level, tier medal (`Bronze` → `Grandmaster`), request counter, XP bar.
   - **Bottom Utility Bar:** Settings, Git/Diff, Environments, Telemetry, About, Diagnostics.
2. **Thread Canvas & Composer:**
   - Pure solid background, zero 3D objects.
   - Composer (`[data-slot="composer-host"]`): `"Ask anything. @ files, $ skills, / commands"`, paperclip + `Ctrl+V` / Drag & Drop multimodal images on left; unified **`[ProviderIcon] Model Effort`** switcher (switches provider, model, and `Low/Medium/High/XHigh/Max` in one popover) + Mic + plum-violet Play/Stop orb on right.
   - Timeline: compact pill user bubbles (`#27202b`), `KX3 Resumed thread`, live `Working for Xs` + `Thinking`, `Run interrupted`, structured tool cards with `+added -removed`.
3. **Top-Right Workspace Card:**
   - `[Server] <HOSTNAME>` + folder picker, `Open in File Explorer`, `Browse Files Panel`, and persistent `+ Add project script` runner.
