# InvokerKX3 v1.4.0 — Codebase Audit, Fixed Issues & Review Handoff for Claude

> **Purpose:** Complete technical audit of the Android frontend (`app/`) and Cloudflare Workers backend (`backend/`) for **InvokerKX3 (`com.kendoxion.kx3ag`)**.
> - **Section 1** lists all bugs, performance bottlenecks, security gaps, and UI/design problems **already fixed and verified in `v1.4.0`**.
> - **Section 2** lists **open findings, architectural refactor opportunities, compiler deprecations, and UI/UX polish items** with exact `file:line` references for Claude (or a follow-up sprint) to inspect and resolve.

---

## 1. Fixed & Verified in `v1.4.0`

### 1.1 Backend (`backend/` — Cloudflare Workers + Hono + D1 + KV)
| # | Severity | Location | Issue Found | Fix Applied |
|---|---|---|---|---|
| B1 | **High (Security)** | `backend/src/index.ts` (`/v1/auth/refresh`) | Refresh endpoint validated JWT signature/expiry but did **not** check D1 `access_keys.revoked`, letting revoked keys keep minting 24h access tokens for 30 days. | Added D1 revocation lookup + live `rpm_limit` / `daily_token_quota` refresh before issuing new access tokens. |
| B2 | **High (Reliability)** | `backend/src/index.ts` (`/v1/search`, `/v1/audio/*`) | Upstream `fetch()` calls to Tavily, Brave, Perplexity, and OpenAI Audio had no `AbortSignal.timeout` and no `try/catch` failover — a single network drop on Tavily threw an unhandled HTTP 500 instead of failing over to Brave/Perplexity. | Added `AbortSignal.timeout(15_000)` + `try/catch` failover chain on `/v1/search` and `AbortSignal.timeout(45_000)` + clean HTTP 502 error JSON on `/v1/audio/transcriptions` and `/v1/audio/speech`. |
| B3 | **Medium (Quota/Runtime)** | `backend/src/index.ts` (`/v1/chat/completions`) | (a) SSE streaming calls recorded `0, 0` tokens in D1 `usage_daily`, allowing streamed chats to bypass daily token quotas. (b) Direct `c.executionCtx.waitUntil(...)` threw in non-Worker runtimes/tests. | Added `estimatePromptTokens(payload.messages)` for streamed requests and safe `runBackground(c, promise)` wrapper. |
| B4 | **Medium (Availability)** | `backend/src/ratelimit.ts` (`checkRateLimit`, `checkDailyQuota`, `recordUsage`) | Uncaught KV/D1 transient errors propagated as HTTP 500 across every `/v1/*` route. | Added `try/catch` fail-open guards with structured JSON warning logs (`ratelimit.kv_fallback`, `quota.db_fallback`, `usage.db_error`). |
| B5 | **Medium (Perf/DoS)** | `backend/src/index.ts` (`/v1/models/probe`, `/v1/models`, `/v1/sync/snapshot`) | (a) `/v1/models/probe` waited up to `24_000 ms` per model. (b) `/v1/models` returned no cache headers. (c) `/v1/sync/snapshot` PUT accepted arbitrarily large bodies. | Reduced probe timeout to `10_000 ms`, added `Cache-Control: private, max-age=60` on `/v1/models`, and enforced a `2 MB` cap (`HTTP 413`) on sync snapshots. |
| B6 | **Low (Stale Metadata)** | `backend/src/index.ts:298`, `backend/src/routing.ts:187`, `backend/wrangler.jsonc:20` | `/v1/config` fallback version was hardcoded to stale `"1.0.0"`, `OpenRouter` `X-Title` still sent `"Kx3AG"`, and `anthropic` OpenRouter fallback omitted attribution headers. | Unified `DEFAULT_APP_VERSION = "1.4.0"`, updated `X-Title` to `"InvokerKX3"`, and deployed live Cloudflare Worker `v1.4.0`. |

### 1.2 Android Frontend (`app/`)
| # | Severity | Location | Issue Found | Fix Applied |
|---|---|---|---|---|
| F1 | **High (Perf)** | `app/.../net/HttpClientProvider.kt:26-28` | `networkSettings.map(::buildClient)` lacked `.distinctUntilChanged()`. Any unrelated `SettingsRepository` update could unnecessarily rebuild `OkHttpClient` / `DnsOverHttps`. | Added `.distinctUntilChanged()` upstream of `map(::buildClient)`. |
| F2 | **Medium (UX/Network)** | `app/.../net/Kx3GatewayClient.kt:150-191` | `pingHealth`, `fetchStatus`, and `probeUpstreamModels` shared the 300s LLM streaming read timeout, causing status checks to appear hung on dead endpoints. | Added bounded per-call timeouts (`8s` health, `12s` status, `25s` probe) via `http.current().newBuilder()` (reusing the same `ConnectionPool` and `Dispatcher`). |
| F3 | **Medium (Compose Perf)** | `app/.../ui/avatar/MorphlingVisuals.kt`, `data/settings/DotaHeroStats.kt` | `DotaHeroSnapshot` lacked `@Immutable`; repeated linear/radial gradient allocations inside Canvas draw paths. | Annotated `DotaHeroSnapshot` as `@Immutable`, cached static hero accent rings/palettes, and removed rainbow gradient-text clutter. |
| F4 | **Low (Redundant Logic)** | `app/.../data/changes/FileHistory.kt:68` | `if (readable && afterBytes != null)` triggered a Kotlin compiler warning because `readable` already guarantees `afterBytes != null`. | Simplified to `if (readable)`. |
| F5 | **UX / Visual Redesign** | `HeroesScreen.kt`, `HeroLoadoutSheets.kt`, `Type.kt`, `NetworkSettingsScreen.kt`, `ProviderCards.kt` | (a) Stock Google Sans font felt generic; (b) Heroes tab looked gray/cluttered with Unicode emojis & text names in top selector; (c) Base URL had no quick Auto/Manual toggle; (d) Only 2 Dota heroes existed. | Replaced `google_sans.ttf` (deleted) with bundled OFL **Exo 2** + **Russo One** + **JetBrains Mono**; rebuilt `HeroesScreen` into pitch-black obsidian (`#040508`) private-client tactical armor UI with **icon-only hero roster** (0 hero names in top switcher, 0 Unicode emoji icons); added **Phantom Lancer**, **Tinker**, and **Terrorblade** (unified AAA portraits/cutouts/abilities/items + Patch 7.42 stats + Lv. 30 talents); added **Automatic / Manual Base URL** toggles for Gateway & BYOK providers. |

---

## 2. Open Findings & Polish Backlog for Claude

Claude — please review these verified items in priority order. Each includes exact file paths and line numbers as of `v1.4.0`.

### P1 — High-Impact Performance & Correctness

1. **Non-remembered lambdas in `ChatScreen.kt` during rapid SSE streaming**
   - **Where:** `app/src/main/java/com/kendoxion/kx3ag/feature/chat/ChatScreen.kt:154-206`, `326-340`, `380-390`
   - **Problem:** `updateInput`, `startEdit`, `finishEdit`, `selectVersion`, `openPanel`, `leave`, and inline `onDelete`/`onFork` lambdas capture local Compose state directly without `remember` / `rememberUpdatedState`. Because `ChatScreen` collects `state` on every 32ms streaming frame, child composables (`ChatTopBar`, `MessageList`, `Composer`) receive fresh lambda instances and cannot skip recomposition.
   - **Suggested fix:** Move editing/draft/menu callbacks behind `remember` + `rememberUpdatedState` (or hoist `input` / `editingId` state holders into a dedicated `ChatUiController` class annotated `@Stable`), and verify skippability with Compose Compiler metrics (`composeCompiler { reportsDestination = ... }`).

2. **SSE stream termination edge case when proxy omits `Usage` and keeps HTTP/2 alive**
   - **Where:** `app/src/main/java/com/kendoxion/kx3ag/llm/ChatCompletionClient.kt:65-82`
   - **Problem:** `while (!(finished && usageSeen))` relies on receiving `[DONE]` or EOF after `CompletionEvent.Finished`. Some OpenAI-compatible self-hosted proxies (e.g., LiteLLM / Ollama / custom workers) send `finish_reason: "stop"` without a trailing `usage` chunk and delay closing keep-alive streams.
   - **Suggested fix:** Once `finished == true`, apply a short post-finish grace timeout (e.g., 1.5s) or break immediately if the provider doesn't support `stream_options.include_usage`, while still allowing `[DONE]` to close cleanly.

3. **SSE streaming token accounting in Cloudflare Worker (`backend/src/index.ts`)**
   - **Where:** `backend/src/index.ts:535-555`
   - **Problem:** `v1.4.0` improved streamed usage logging from `0, 0` to `estimatePromptTokens(payload.messages), 0`, which closes the prompt-side quota bypass, but `completion_tokens` is still `0` on SSE streams because the Worker passes `upstream.body` through zero-buffer.
   - **Suggested fix:** Optionally pipe `upstream.body` through a lightweight `TransformStream` that forwards every `Uint8Array` chunk untouched (zero latency / zero buffering) while scanning only the last `data:` frame for `"usage":{"prompt_tokens":...,"completion_tokens":...}` and falling back to output byte-length / 4 on stream close.

4. **Windows-only unit test portability (`FileLibraryTest`, `SettingsRepositoryTest`, `ProcessRunnerTest`)**
   - **Where:** `app/src/test/java/com/kendoxion/kx3ag/` (17 tests pass on Linux CI `ubuntu-24.04` but fail on Windows dev machines due to POSIX path separators `/` vs `\` and `/bin/sh` assumptions).
   - **Suggested fix:** Normalize path assertions with `File.separator` / `invariantSeparatorsPath` and gate POSIX `/bin/sh` execution tests with `Assume.assumeFalse(System.getProperty("os.name").lowercase().contains("win"))`.

---

### P2 — Code Architecture & Modularization

5. **Oversized Compose files (>650 lines) hurting maintainability & incremental compile speed**
   - `app/src/main/java/com/kendoxion/kx3ag/feature/home/HeroesScreen.kt` (~1,315 lines) — split into:
     - `HeroesScreen.kt` (screen scaffold, state, hero switcher rail)
     - `HeroSpotlightStage.kt` (cutout showcase, parallax/aura, floating toolbar)
     - `HeroCombatConsole.kt` (HP/Mana blades, STR/AGI/INT telemetry, 4-skill strip, Morphling shift bar)
   - `app/src/main/java/com/kendoxion/kx3ag/feature/settings/NetworkSettingsScreen.kt` (~988 lines) — split into:
     - `NetworkSettingsScreen.kt` (top-level route & Engine Mode switcher)
     - `CloudGatewayCard.kt` (Auto/Manual Base URL, connect/disconnect, access key)
     - `BackendControlCenterCard.kt` (live ping, provider chips, model probe & filter list)
   - `app/src/main/java/com/kendoxion/kx3ag/ui/avatar/MorphlingVisuals.kt` (~797 lines) — rename/extract hero VFX canvas functions into `HeroVisuals.kt` + `HeroSignatureAuras.kt`.

6. **Deprecated Material 3 / Compose APIs (compiler warnings)**
   - `app/src/main/java/com/kendoxion/kx3ag/feature/chat/QuotePills.kt:251`: `clipboard.nativeClipboard` — check newer Compose `Clipboard.getClipEntry()` suspend API (note: `filterTextContextMenuComponents` is synchronous, so keep an explicit `@Suppress("DEPRECATION")` with rationale or migrate when Compose exposes sync metadata).
   - Audit `rememberModalBottomSheetState`, `SwipeToDismissBoxValue`, and `Slider` usages across `feature/home/` and `feature/settings/` against Material 3 1.4+ / Expressive APIs.

---

### P3 — Design & Visual Craft Review (Recommended for Claude)

7. **Audit design cohesion outside `ГЕРОИ` tab (`Home`, `Chat`, `Settings`, `Files`)**
   - `ГЕРОИ` tab now uses a sharp obsidian (`#040508`) tactical client aesthetic with `CutCornerShape`, hairline borders, and `Exo 2` + `Russo One` + `JetBrains Mono`.
   - **Review goal:** Inspect whether `HomeScreen.kt`, `ChatScreen.kt`, `SettingsScreen.kt`, and `Theme.kt` (`DOTA_ARCANE`, `OBSIDIAN_GOLD`, `CYBER_NOIR`, etc.) feel visually unified with the new tactical typography and `ГЕРОИ` tab, especially:
     - Contrast ratio on `onSurfaceVariant` captions in dark themes (target ≥ 4.5:1 WCAG AA).
     - Consistent spacing rhythm & corner geometry on `MainNavBar` (Liquid Glass floating dock) vs bottom-most list padding on small 360dp-wide screens.
     - Verify `HeroesScreen` on compact phones (e.g., 360×740dp, `fontScale = 1.15f`) so the hero stage + combat console + 6-slot arsenal require minimal scrolling and never clip text or stat values.
     - Check whether `HeroLoadoutSheets.kt` dialogs (`SlotPickerSheet`, `TalentTreeSheet`, `LobbyCustomizeSheet`) match the exact chamfered obsidian aesthetic of `HeroesScreen.kt` across both dark and light themes.

8. **Hero artwork polish check**
   - All 5 heroes (`Morphling`, `Anti-Mage`, `Phantom Lancer`, `Tinker`, `Terrorblade`) now have unified portraits (`portrait_*.png`), cutouts (`hero_*_cutout.png`), avatars (`avatar_*.png`), ability icons (`ability_*.png`), and signature item icons (`item_*.png`) in `app/src/main/res/drawable-nodpi/`.
   - **Check:** Verify `Morphling` and `Anti-Mage` cutout style consistency alongside the newer `Phantom Lancer`, `Tinker`, and `Terrorblade` cutouts on actual device screenshots — consider harmonizing edge rim-lighting if Morphling/Anti-Mage older cutouts feel stylistically softer than the 3 new ones.

---

## 3. Build & Verification Commands

```powershell
# Backend (Cloudflare Workers + Hono + Vitest)
cd e:\agentkx3\backend
npm run typecheck
npm test

# Android (keep toolchain/caches on E: drive; run sequentially)
$env:JAVA_HOME='E:\.kx3-toolchain\jdk17'
$env:ANDROID_HOME='E:\.kx3-toolchain\android-sdk'
$env:GRADLE_USER_HOME='E:\.kx3-toolchain\gradle'
$env:TEMP='E:\.kx3-toolchain\tmp'
$env:TMP='E:\.kx3-toolchain\tmp'
cd e:\agentkx3
.\gradlew.bat --no-daemon --max-workers=1 testFullDebugUnitTest --tests "com.kendoxion.kx3ag.data.settings.*" --tests "com.kendoxion.kx3ag.tools.*"
.\gradlew.bat --no-daemon --max-workers=1 assembleFullRelease
.\gradlew.bat --no-daemon --max-workers=1 assembleLiteRelease
```
