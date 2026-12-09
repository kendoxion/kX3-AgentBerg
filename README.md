<h1 align="center">
  <img src="docs/invoker-icon.png" alt="InvokerKX3" width="82" valign="middle">&nbsp;&nbsp;InvokerKX3
</h1>

<p align="center">
  Open-source hybrid AI agent replacement for Gemini on Android. Summon it by gesture,<br>
  switch between <strong>GrandMaster</strong> (your own API keys), <strong>Hybrid</strong> (Cloud + Local Keys with auto-fallback),<br>
  and <strong>God Mode</strong> (24/7 Cloudflare Workers Backend — zero keys in APK),<br>
  with Arcane Obsidian &amp; Gold Material 3 Expressive design, Dota Hero Tiers (Lv. 1–30), screen reading, and phone control.
</p>

<p align="center">
  <img src="docs/banner.svg" alt="Colorful Material 3 shapes with faces look up at the words Android Agent System">
</p>

<p align="center">
  <a href="https://github.com/kendoxion/kX3-AgentBerg/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/kendoxion/kX3-AgentBerg?style=flat-square&color=E86C2C"></a>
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

**InvokerKX3** (`com.kendoxion.kx3ag`) talks to the model provider you choose — either directly with your own API keys (**GrandMaster**) or through your self-hosted 24/7 Cloudflare Workers Gateway (**God Mode**) — and hands the model a full set of tools. Ask it to search the live web via Perplexity Sonar, check the weather, read a web page, parse PDF/DOCX documents, run a Python script, set a reminder, sort a folder, or tap through another app, and it does that on your phone. Every tool has an **Off**, **Ask**, or **Auto** switch, and the risky ones ask first by default.

Chats live in a local SQLite WAL database, API keys are encrypted with the Android Keystore, and there is zero telemetry or tracking. Every prompt you send earns **+500 XP** toward your **Dota Hero Tier Profile** (Levels 1 to 30 Grandmaster).

The project is actively evolving at **v2.0.0** with **1-tap signed QR / Deep Link setup (`kx3://setup?...` with constant-time HMAC-SHA256 verification, Arcane Obsidian & Gold confirmation dialog, Android Keystore encryption, auto Hybrid/God Mode switching, and live ping)**, full **Ukrainian (`uk`) / Russian (`ru`) / English (`en`)** localization, authentic **Dota 2 wide hero portraits & transparent mascot cutouts** for all **5 built-in Special Heroes** (**Morphling**, **Anti-Mage**, **Phantom Lancer**, **Tinker**, and **Terrorblade**) inside a Private-Client Tactical HUD, custom non-Google typography (**Exo 2** + **Russo One** + **JetBrains Mono**), **Auto / Manual Base URL** switching + guided **Settings → Network & Models** UX, a complete **20/20 Autonomous AI Agent Stack**, and hardened Cloudflare Workers Gateway `v2.0.0`. Bug reports and ideas are welcome.

## Features

**3-Mode Engine: GrandMaster ⇄ Hybrid ⇄ God Mode**
- 1-tap mode selector pill in the **Home top bar** (opens the Engine Mode sheet) and 3-way switcher in **Settings → Network**.
- **GrandMaster (BYOK):** your own API keys directly on the phone (encrypted with Android Keystore) — OpenAI, Anthropic, Google Gemini, Perplexity, OpenRouter, Ollama, and LM Studio.
- **Hybrid (Auto-Fallback):** runs your **Cloudflare God Mode gateway** and **local BYOK keys** side-by-side — if either side hits a rate limit, quota, or network outage, InvokerKX3 seamlessly fails over to the other without breaking your chat.
- **God Mode (Cloudflare Workers Backend — `backend/`):** runs 24/7 on Cloudflare's free edge tier (100k req/day, **no PC needed**). Deploy in 1 click with [`backend/DEPLOY-CLOUDFLARE.bat`](backend/DEPLOY-CLOUDFLARE.bat) (`deploy-cloudflare.ps1`). Zero keys inside `InvokerKX3.apk`, HMAC-SHA256 JWT auth, rate limits, zero-buffer SSE streaming, smart `kx3/auto` failover, `/v1/search` proxy, and E2EE sync.
- **Backend Control Center & Live Upstream Models Monitor:** in **Settings → Network**, view live Cloudflare gateway status (`Online/Offline`, ping ms, daily token quota bar, configured provider secrets), toggle the live status dot on the Home header pill, run **Live Probe** across all upstream models (`Working / Failed / No key` + latency in ms), filter by status or provider, and switch active models in 1 tap.

**Providers and models**
- Four native API formats: OpenAI-compatible (`/chat/completions` & `/responses` — OpenAI, OpenRouter, Ollama, LM Studio, plus ChatGPT subscription OAuth), Anthropic Messages, Google Gemini, and native **Perplexity Sonar** (`sonar`, `sonar-pro`, `sonar-reasoning-pro`, `sonar-deep-research`).
- Custom base URL and any number of extra headers for every provider.
- Live model list from the provider, cached on the device, with search and filters for vision, reasoning, and image output.
- High-throughput streaming in all formats (32ms UI frame pacing, HTTP/2 connection pooling, 25s ping keep-alive, 300s read timeout), including tool calls and token usage.
- Reasoning effort per chat, with the model's thinking shown in a collapsible block. Signed thinking blocks from Anthropic, thought signatures from Gemini, `reasoning_details` from OpenAI-format servers, and `<think>` blocks + clickable `citations[]` / `related_questions[]` from Perplexity are preserved.
- Prompt caching for Claude models and image output for models that can draw.

**Profile Level & Dota Tiers (Lv. 1–30)**
- Every message you send to the assistant awards **+500 XP** and levels up your profile from **Lv. 1** to **Lv. 30 Grandmaster**.
- Live **XP Progress Bar** card at the top of **Settings** and inside the navigation drawer (tap the card to expand the full 6-tier roadmap).
- Balanced Dota-inspired progression curve: generous fast leveling across **Lv. 1–18** (`1.0×` base), **+50% XP requirement (`1.50×`)** across **Lv. 18–25 (Platinum)**, and **+75% XP requirement (`1.75×`)** across **Lv. 25–30 (Master → Grandmaster)**.

| Badge | Tier | Levels | XP Scaling | Cumulative XP (Requests) |
| :---: | :--- | :---: | :--- | :--- |
| <img src="docs/tiers/tier_bronze.webp" width="32" alt="Bronze"> | **Bronze** | Lv. 1–5 | Fast early (`1.0×`) | 0 XP (0 req) |
| <img src="docs/tiers/tier_silver.webp" width="32" alt="Silver"> | **Silver** | Lv. 6–11 | Fast early (`1.0×`) | 3,500 XP (7 req) |
| <img src="docs/tiers/tier_gold.webp" width="32" alt="Gold"> | **Gold** | Lv. 12–17 | Fast early (`1.0×`) | 10,700 XP (22 req) |
| <img src="docs/tiers/tier_platinum.webp" width="32" alt="Platinum"> | **Platinum** | Lv. 18–24 | Challenge (`+50%`) | 22,100 XP (45 req) |
| <img src="docs/tiers/tier_master.png" width="32" alt="Master"> | **Master** | Lv. 25–29 | Endgame (`+75%`) | 48,350 XP (97 req) |
| <img src="docs/tiers/tier_grandmaster.png" width="32" alt="Grandmaster"> | **Grandmaster** | Lv. 30 | Max Tier (`+75%`) | 75,475 XP (151 req) |

**Chats**
- Folders, archive, a trash that empties after 30 days, swipe actions you can change, and long-press or drag to select many chats.
- Search across titles and message text, with highlighted snippets that jump straight to the message.
- After the first reply a chat gets a title, an icon, a color, and a shape (41 icons, 12 colors, 16 shapes). Change them any time or turn automatic naming off.
- Replies keep streaming in the background when you leave the app, and the notification has a Stop button.
- Drafts per chat, regenerate, edit/revert checkpoints, incognito chats, and attachments: images are resized, text files are inlined, and **PDF & DOCX** documents are extracted on-device.
- Quick slash commands (`/plan`, `/debug`, `/harness`, `/creator`, `/project`, `/search`, `/deep`, `/code`, `/summary`, `/translate`, `/compact`, `/revert`) plus installable Skills (1-tap **Import `.ZIP`**, **GitHub** repo/subpath/archive importer, and Creator Mode `create_skill`).
- **In-Chat Project Folders:** create a project folder right inside any chat (`Create project folder` button/menu or `/project <name>`) — automatically organizes the chat in a Room folder and initializes a live `workspace/projects/<slug>/` directory accessible to file, shell, and Python tools.
- Markdown with highlighted code, LaTeX math, charts and flow diagrams drawn in the chat, quick-reply chips, and source pills with favicons.
- Hardened Android 10–16 keyboard/IME handling: zero leftover empty space on dismiss, `imeNestedScroll`, automatic focus cleanup, and optional **Send with Enter**.

**Dedicated HEROES (`ГЕРОИ`) Tab — Private-Client Tactical HUD, 5 Dota 2 Heroes, 6-Slot Arsenal & Lv. 30 Talents**
- **Centered Tactical Dock Button:** bold **`Russo One`** **`ГЕРОИ` / `HEROES`** centerpiece in the middle of the Liquid Glass bottom dock (`[Chats] [Files] [ГЕРОИ] [Settings] [New Chat]`) opening the pitch-black obsidian (`#040508`) tactical hero arena with chamfered steel panels, corner L-brackets, vector stat telemetry, and **icon-only hero selector** (zero hero name clutter in the top switcher).
- **5 Built-in Special Heroes (Unified Dark-Fantasy Art + Transparent Foreground PNG Cutouts + Patch 7.42 Base Stats):**
  - **`Morphling`** (<img src="docs/heroes/icon_hero_morphling.jpg" width="28" valign="middle">): live **Attribute Shift (Agility ⇄ Strength)** recalculating HP/Armor/Damage live + signature **Ethereal Blade** (`+25 ALL`).
  - **`Anti-Mage`** (<img src="docs/heroes/icon_hero_antimage.webp" width="28" valign="middle">): animated purple **Counterspell** hexagonal shield + magic resistance boost + signature **Divine Rapier** (`+350 DMG`).
  - **`Phantom Lancer`** (<img src="docs/heroes/icon_hero_phantom_lancer.jpg" width="28" valign="middle">): golden **Doppelganger** ghost-split illusion animation + **Phantom Rush** (`+36 AGI`) + signature **Diffusal Blade**.
  - **`Tinker`** (<img src="docs/heroes/icon_hero_tinker.jpg" width="28" valign="middle">): electric **Rearm / Defense Matrix** hex-gear overdrive (`+20% MR`, `+4.5 MP/s`) + signature **Blink Dagger**.
  - **`Terrorblade`** (<img src="docs/heroes/icon_hero_terrorblade.jpg" width="28" valign="middle">): crimson demon **Metamorphosis** aura (`+60 DMG`, `-25 MS`, Patch 7.42 base armor `9.83`) + signature **Eye of Skadi**.
- **Custom Non-Google Typography & Auto/Manual Base URL:** bundled OFL **Exo 2** (UI sans, full Cyrillic/Latin), **Russo One** (tactical display), and **JetBrains Mono** (tabular HUD telemetry), plus 1-tap **Automatic / Manual Base URL** toggles for Cloudflare Gateway and all BYOK endpoints.
- **Level 30 Hero Talent Trees:** dedicated Left/Right Lv. 10 / 15 / 20 / 25 / 30 Grandmaster talent trees for all 5 heroes — active talents automatically steer each agent's system prompt!
- Make as many agents as you like. Each one has a name, a system prompt, an avatar shape and color (28 shapes, 12 colors), its own tool permissions and, if you add a voice provider, its own voice. One agent is the default for new chats and every chat remembers its own.
- Prompts accept placeholders: `{agent_name}`, `{date}`, `{time}`, `{weekday}`, `{timezone}`, `{device}`, `{android}`, `{battery}` and `{locale}`.
- The avatar is a small animated character. It morphs through the agent's shapes while it works, blinks, follows what you type, and reacts when poked. A hidden playground lets you throw the shapes around with real physics.

<p align="center">
  <img src="docs/screenshots/agents.png" width="24%" alt="The agent list with Assistant, Coder, Chef and Tutor">
  <img src="docs/screenshots/editor-assistant.png" width="24%" alt="The agent editor for Assistant, with a name field and a grid of avatar shapes">
  <img src="docs/screenshots/editor-tutor.png" width="24%" alt="The agent editor for Tutor, with a four-leaf clover avatar in mint">
  <img src="docs/screenshots/editor-chef.png" width="24%" alt="The agent editor for Chef, with a flower avatar in peach">
</p>

**Tools**

36+ built-in tools (complete **20/20 Autonomous Agent Stack**: `index_project`, `git_diff`, `progress_tracker`, `auto_debug`, `create_skill`, `grep_files`, `http_request`, memory, compaction, rollback, shell, Python, phone use, web/vision) plus any number of [MCP](https://modelcontextprotocol.io) servers. Each tool is **Off**, **Ask**, or **Auto**, globally in Settings and per agent in the agent editor. An Ask tool pauses the reply and shows a card with the arguments: Allow, Deny, or Always allow in this session. A notification asks if the app is in the background.

<details>
<summary>All built-in tools</summary>

| Tool | What it does | Default |
|---|---|---|
| `web_search` | Search through DuckDuckGo (default), SearXNG, Brave API, God Mode `/v1/search`, or ready presets for **Perplexity Sonar, Tavily, Brave, Serper, Firecrawl, and Exa** | Auto |
| `read_webpage` | Read a page as clean text through Jina Reader (default), directly, or a reader of your own | Auto |
| `get_weather` | Current weather and a 1 to 7 day forecast from Open-Meteo | Auto |
| `read_screen` | Text of the app the assistant overlay was opened over | Auto |
| `phone_screen` | The live screen as a numbered list of elements, through the accessibility service | Auto |
| `phone_action` | Tap, type, scroll, swipe, press system keys, open apps | Ask |
| `phone_handoff` | Pause and ask you to unlock the phone, use biometrics, or enter a sensitive code | Auto |
| `show_ui` | Quick-reply chips and buttons under an answer | Auto |
| `show_chart` | Line, bar, or pie chart drawn in the chat | Auto |
| `show_diagram` | Flow diagram drawn in the chat | Auto |
| `ask_user` | A multiple-choice question that waits for you | Auto |
| `memory_save`, `memory_update`, `memory_delete`, `memory_search` | Manage and search instant and long-term memories | Auto |
| `run_command` | Shell command in the sandbox, Termux, Shizuku, or root | Ask |
| `run_python` | Python 3.13 script, standard library only | Ask |
| `list_files`, `read_file` | Browse and read files inside the allowed scope | Auto |
| `write_file`, `edit_file` | Create, append, or patch text files | Ask |
| `send_files` | Show phone files and images in the chat | Auto |
| `set_reminder`, `list_reminders`, `cancel_reminder` | Reminders that notify you and open the chat | Auto |
| `set_alarm`, `set_timer` | Alarm or timer in the system clock app (needs InvokerKX3 on screen) | Auto |
| `list_chats`, `read_chat`, `search_messages` | Look through your other chats | Auto |
| `export_chat` | Save a chat as a Markdown file | Ask |
| `use_skill`, `todo` | Load installed skills and maintain multi-step task checklists | Auto |

Tools that come from MCP servers always start as **Ask**.

</details>

**MCP**
- Remote servers over Streamable HTTP, with a bearer token or OAuth (metadata discovery, dynamic client registration, PKCE).
- **MCP Plugin Manager** inside **Settings → MCP**: scrollable catalog of 14+ ready Streamable HTTP MCP plugins (Context7, DeepWiki, Cloudflare Docs & Workers Control, GitHub MCP, Fetch, Sequential Thinking, Exa, Tavily, Firecrawl, Linear, Notion, Supabase, Sentry) with search, category chips, **No key needed** filter, and 1-tap install.
- Server tools show up as `mcp_<server>_<tool>`, server instructions go into the prompt, and elicitation requests appear as forms in the chat.

**Device access (optional)**
- Shell modes: sandbox (default, no root), Termux, Shizuku, or root.
- Phone control through an accessibility service (`InvokerKX3.apk` Full edition). It reads the screen as numbered elements and refuses to act on InvokerKX3's own screen.
- File scope: the app folder (default), phone storage with All files access, or root.
- Python 3.13 through Chaquopy, bundled, standard library only.

**Memory**
- Two tiers: instant memories are always in the system prompt, long-term ones are searched when needed.
- Keyword search by default, with optional embeddings from Gemini or any OpenAI-compatible `/embeddings` server.
- 1-tap backup export to `.zip` (Markdown + JSON in `Downloads/InvokerKX3`), import back anytime, plus optional **AES-256-GCM end-to-end encrypted cloud sync** through your God Mode backend.
- The model manages memories through tools, and you can add, edit, and delete them in Settings.

**Voice and assistant**
- Dictation sends your recording to a transcription endpoint of your choice (OpenAI format, Gemini, or ElevenLabs). Replies can be read aloud with the system voice or a provider voice.
- Set **InvokerKX3** as the default digital assistant to open a chat sheet over any app. It can read the text of the app underneath through `read_screen` and includes a **1-tap Screenshot button** right in the overlay header for instant visual context.

**Files, look and feel**
- A Files tab with recent media, your uploads, and the files the agent creates or sends.
- **8 Handcrafted Color Themes** in **Settings → Appearance** (Invoker Gold, **Dota 2 Test**, Morphling Aqua, Cyber Neon, Emerald Forest, Dire Crimson, Pure AMOLED, and Android 12+ Material You) plus a centered **Liquid Glass** translucent bottom dock (`Chats · Files · Settings`).
- English and Russian UI (plus localized system labels).
- Optional DNS over HTTPS for all network traffic.
- Tuned for speed: Room SQLite WAL mode, shared Coil 3 / OkHttp image pipeline with bounded caches, lazy cold-start initialization, and R8 Full Mode optimization.

## Install

1. Download **`InvokerKX3.apk`** (full unrestricted edition, `com.kendoxion.kx3ag`) — or **`InvokerKX3-lite.apk`** (Play Protect friendly, without `AccessibilityService`, `com.kendoxion.kx3ag.lite`) — from the [latest release](https://github.com/kendoxion/kX3-AgentBerg/releases/latest). Needs Android 10 or newer on a 64-bit ARM phone (`arm64-v8a`).
2. Open the file and allow installs from that app when Android asks.
3. Choose your mode:
   - **GrandMaster (your own keys):** in **Settings → Models**, add a provider (OpenAI, Anthropic, Gemini, Perplexity Sonar, OpenRouter, or local Ollama/LM Studio) and paste your API key.
   - **God Mode (zero-secrets cloud backend):** deploy `backend/` to Cloudflare Workers, then enter your Gateway URL and access key in **Settings → Network**. Toggle **God Mode ⇄ GrandMaster** anytime from the top bar.

If Play Protect stops the install of the full edition, see [Troubleshooting](#troubleshooting).

The app never updates itself. Check for updates in **About** checks GitHub Releases (or your God Mode backend `/v1/app/update`) only when you tap it, and hands you the matching download link.

To check that an APK is genuine, run `apksigner verify --print-certs InvokerKX3.apk` and compare the SHA-256 digest of the signer certificate with this one:

```text
099101464ada88ec23f9d10c56b5157a0eced344ec57eb434cf23520e26b467e
```

## Troubleshooting

**Play Protect says "App blocked to protect your device"**

Play Protect blocks sideloaded apps when they declare an accessibility service, SMS access, or a notification listener, because those permissions are often abused. **`InvokerKX3.apk`** (Full edition) declares an optional accessibility service for its phone control tools, so it matches the rule.

The service is optional and does nothing until you switch it on in Android's accessibility settings. The block is a blanket rule for that manifest declaration, not a finding about this app. The full source code is right here (`source.code.zip` is attached to every release), and you can verify the certificate fingerprint above.

You have two options:
- **Instant install without changing Play Protect:** install **`InvokerKX3-lite.apk`**, which removes the `AccessibilityService` declaration while keeping chats, God Mode / GrandMaster, Perplexity Sonar, Dota Tiers, MCP, Python 3.13, memory sync, and voice.
- **Keep full phone control (`InvokerKX3.apk`):** temporarily switch off Play Protect app scanning: open **Google Play → tap your profile picture → Play Protect → gear icon → turn off "Scan apps with Play Protect"**, then install **`InvokerKX3.apk`**.

**The accessibility switch is greyed out**

Android restricts accessibility for apps installed from outside a store. Open **App info** for **InvokerKX3**, tap the three dots in the top corner, choose **Allow restricted settings**, then switch the service on in Android's accessibility settings.

## Privacy

- No analytics, no crash reporting, no forced accounts. Chats are stored in a local database on the phone, provider keys and tool settings are encrypted with an Android Keystore key, and Android cloud backup is switched off.
- In **GrandMaster** mode, your messages, tool results, and attachments go straight to the provider you configured. Nothing goes to any third-party server.
- In **God Mode**, traffic goes exclusively to **your own** self-hosted Cloudflare Workers gateway (`backend/`), where your provider keys remain isolated in server Secrets and optional memory sync snapshots are encrypted end-to-end (AES-256-GCM) on your phone before upload.
- A few tools use public services by default, and each can be changed in Settings: DuckDuckGo for `web_search`, `r.jina.ai` for `read_webpage`, and Open-Meteo for `get_weather`. Source pills load each site's favicon straight from that site. The manual update check talks to `api.github.com` (or your backend) only when you tap it.
- Permissions: internet, vibration, microphone (dictation), notifications, exact alarms and boot (reminders), and a foreground service (streaming in the background). Termux commands, All files access, and the accessibility service for phone control are optional and stay off until you enable them. The app has no access to location, camera, or contacts.

## Build

```bash
git clone https://github.com/kendoxion/kX3-AgentBerg.git
cd kX3-AgentBerg
./gradlew testFullDebugUnitTest
./gradlew assembleFullRelease
./gradlew assembleLiteRelease
```

You need JDK 17 and the Android SDK with platform 37 (`sdk.dir` in `local.properties` or `ANDROID_HOME`). The wrapper downloads Gradle 9.8. Python 3.13 on the path is optional (Chaquopy uses it to precompile bytecode). Release APKs end up in `app/build/outputs/apk/full/release/` and `app/build/outputs/apk/lite/release/`.

`assembleFullRelease` / `assembleLiteRelease` need your own signing key. Create `keystore/keystore.properties` (git-ignored) with `storeFile`, `storePassword`, `keyAlias`, and `keyPassword`, where `storeFile` is relative to the project root.

The unit tests run on the JVM and need no device or emulator. GitHub Actions ([`.github/workflows/build-kx3ag.yml`](.github/workflows/build-kx3ag.yml)) automatically tests the backend & Android app, signs `InvokerKX3.apk` + `InvokerKX3-lite.apk`, packages `source.code.zip`, and creates a GitHub Release on `v*` tags.

For the serverless **God Mode** gateway (`backend/`), see [backend/README.md](backend/README.md) (`npm test` and `npm run deploy` to Cloudflare Workers).

Built with Kotlin, Jetpack Compose, Room, DataStore, OkHttp, Coil 3, Chaquopy, Shizuku, dyn4j, and Cloudflare Workers + Hono.

## Contributing

Issues and pull requests are welcome. For anything bigger than a small fix, please open an issue first so we can agree on the direction, and run `./gradlew testFullDebugUnitTest` (and `npm test` in `backend/`) before sending a change.

## License

GNU General Public License v3.0, see [LICENSE](LICENSE). Vendor logos, the Google Sans font, and other third-party assets are listed in [THIRD_PARTY.md](THIRD_PARTY.md). Vendor trademarks belong to their owners.
