<h1 align="center">
  <img src="docs/invoker-icon.png" alt="InvokerKX3" width="96"><br>
  InvokerKX3
</h1>

<p align="center">
  Hybrid AI Agent System for Android (Material 3 Expressive, Kotlin + Jetpack Compose).<br>
  Switch between <strong>God Mode</strong> (24/7 Cloudflare Workers Backend — zero keys in APK, no PC needed)<br>
  and <strong>GrandMaster</strong> (your own API keys / BYOK), with Perplexity Sonar, screen control, and MCP.
</p>

<p align="center">
  <img src="docs/banner.svg" alt="Colorful Material 3 shapes with faces look up at the words Android Agent System">
</p>

<p align="center">
  <a href="https://github.com/kendoxion/kX3-AgentBerg/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/kendoxion/kX3-AgentBerg?style=flat-square"></a>
  <a href="LICENSE"><img alt="License: GPL v3" src="https://img.shields.io/badge/license-GPLv3-blue?style=flat-square"></a>
  <img alt="Android 10 and up" src="https://img.shields.io/badge/Android-10%2B-3DDC84?style=flat-square&logo=android&logoColor=white">
  <img alt="Kotlin" src="https://img.shields.io/badge/Kotlin-2.4-7F52FF?style=flat-square&logo=kotlin&logoColor=white">
  <img alt="Jetpack Compose" src="https://img.shields.io/badge/Jetpack_Compose-Material_3_Expressive-4285F4?style=flat-square&logo=jetpackcompose&logoColor=white">
</p>

<p align="center">
  <img src="docs/screenshots/chats.png" width="32%" alt="The chat list, each chat with its own icon, color and shape">
  <img src="docs/screenshots/chat-tools.png" width="32%" alt="A reply that checked the weather and searched the web">
  <img src="docs/screenshots/chat-chart.png" width="32%" alt="A chart drawn inside a reply">
</p>
<p align="center">
  <img src="docs/screenshots/assistant.png" width="32%" alt="The assistant sheet opened over a web page, reading the screen and searching for similar pictures">
  <img src="docs/screenshots/models.png" width="32%" alt="Model picker with search and capability filters">
  <img src="docs/screenshots/playground.png" width="32%" alt="The hidden playground, where avatar shapes fall and pile up">
</p>

## What it is

**Kx3AG** (`com.kendoxion.kx3ag`) is an Android AI assistant and autonomous agent system with Material 3 Expressive UI, hardened IME/keyboard handling, native **Perplexity Sonar** support, and a **zero-secrets Cloudflare Workers Backend Gateway** alongside full BYOK (Bring Your Own Key) mode.

Ask it to search the live web with clickable sources, inspect your screen in 1 tap, parse PDF/DOCX documents, run Python scripts, manage encrypted memory backups, or control apps on your phone. Every tool has an **Off**, **Ask**, or **Auto** permission switch.

## Features

**Zero-Secrets Backend Gateway (`backend/`) & Hybrid BYOK**
- Dedicated **Cloudflare Workers + Hono + D1/KV** gateway keeping OpenAI, Anthropic, Gemini, Perplexity, OpenRouter, ElevenLabs, and Search keys strictly in server Secrets — **zero keys inside `Kx3AG.apk`**.
- Signed HMAC-SHA256 JWT auth (`/v1/auth/exchange`, `/v1/auth/refresh`), per-user RPM rate limits, daily token quotas, zero-buffer SSE streaming, smart `kx3/auto` routing with automatic 429/5xx failover, `/v1/search` proxy, and E2EE sync (`/v1/sync/snapshot`).
- Hybrid mode in **Settings → Network**: connect to your Kx3AG Cloud Backend while keeping direct BYOK keys and local Ollama / LM Studio providers working side-by-side.

**Native Perplexity Sonar & Multi-Provider Support**
- Built-in **Perplexity Sonar** provider (`sonar`, `sonar-pro`, `sonar-reasoning-pro`, `sonar-deep-research`) with collapsible `<think>` reasoning blocks, clickable `citations[]` / `search_results[]` sources, and `related_questions[]` follow-ups.
- Native OpenAI-compatible (`/chat/completions` & `/responses`), Anthropic Messages, Google Gemini, Perplexity, and ElevenLabs voice formats.
- Ready web-search presets: **Perplexity Sonar**, **Tavily**, **Brave Search**, **Serper (Google)**, **Firecrawl**, and **Exa**.

**Chats, Documents & Keyboard Polish**
- Hardened IME/keyboard handling across Android 10–16: zero leftover empty space after keyboard dismissal, overlay sheet auto-expansion with unified `WindowInsets`, smooth `imeNestedScroll` dismissal, automatic focus cleanup, and optional **Send with Enter**.
- Built-in on-device **PDF & DOCX** text extraction for chat attachments and Android Share Intent.
- Quick slash commands (`/search`, `/deep`, `/code`, `/summary`, `/translate`, `/compact`, `/revert`) plus custom skills.
- Folders, archive, trash, full-text search with highlights, Markdown with highlighted code, LaTeX math, charts, flow diagrams, and background streaming.

**Agents & Animated Avatars**
- Create unlimited custom agents with distinct system prompts, avatar shapes/colors, tool permissions, and voices.
- Prompts accept placeholders: `{agent_name}`, `{date}`, `{time}`, `{weekday}`, `{timezone}`, `{device}`, `{android}`, `{battery}` and `{locale}`.

<p align="center">
  <img src="docs/screenshots/agents.png" width="24%" alt="The agent list with Assistant, Coder, Chef and Tutor">
  <img src="docs/screenshots/editor-assistant.png" width="24%" alt="The agent editor for Assistant, with a name field and a grid of avatar shapes">
  <img src="docs/screenshots/editor-tutor.png" width="24%" alt="The agent editor for Tutor, with a four-leaf clover avatar in mint">
  <img src="docs/screenshots/editor-chef.png" width="24%" alt="The agent editor for Chef, with a flower avatar in peach">
</p>

**Tools, Overlay, Memory & MCP**
- **1-tap Screenshot button** directly in the Assistant Overlay header for instant visual screen context.
- **Memory Backup & E2EE Sync:** 1-tap export of all instant & long-term memories to a `.zip` archive (Markdown + JSON), import back, or AES-256-GCM end-to-end encrypted cloud sync via your Kx3AG Backend.
- **Remote MCP** over Streamable HTTP (Bearer token & OAuth PKCE) with 1-tap presets (**GitHub MCP**, **Context7**, **DeepWiki**).
- Optional device access: sandbox/Termux/Shizuku/root shell, embedded Python 3.13 (Chaquopy), accessibility phone control, Quick Settings tiles, reminders, and DNS over HTTPS.

## Install

Download from the [latest release](https://github.com/kendoxion/kX3-AgentBerg/releases/latest):
- **`InvokerKX3.apk`** (`com.kendoxion.kx3ag`) — Full unrestricted edition (all tools, Python 3.13, accessibility phone control, God Mode + GrandMaster).
- **`InvokerKX3-lite.apk`** (`com.kendoxion.kx3ag.lite`) — Lite edition without the `AccessibilityService` declaration (Play Protect friendly).
- **`source.code.zip`** — Clean source snapshot.

Needs Android 10 or newer (`arm64-v8a`).

## Build

```bash
git clone https://github.com/kendoxion/kX3-AgentBerg.git
cd kX3-AgentBerg
./gradlew testFullDebugUnitTest
./gradlew assembleFullRelease
./gradlew assembleLiteRelease
```

Requires JDK 17 and Android SDK Platform 37 (`sdk.dir` in `local.properties` or `ANDROID_HOME`).
GitHub Actions (`.github/workflows/build-kx3ag.yml`) automatically runs unit tests, builds signed **`Kx3AG.apk`** + **`Kx3AG-lite.apk`**, packages **`source.code.zip`**, and publishes GitHub Releases on `v*` tags.

### Backend Gateway (`backend/`)
See [backend/README.md](backend/README.md) for local tests (`npm test`) and Cloudflare Workers deployment (`npm run deploy`).

## License

GNU General Public License v3.0 — see [LICENSE](LICENSE). Third-party libraries, fonts, and vendor icons are documented in [THIRD_PARTY.md](THIRD_PARTY.md).
