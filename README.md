<h1 align="center">
  <img src="docs/header.svg" alt="Kx3AG" width="560">
</h1>

<p align="center">
  <strong>Kx3AG</strong> — Android AI Assistant &amp; Agent System (Material 3 Expressive, Kotlin + Jetpack Compose).<br>
  Zero-secrets Backend Gateway (Cloudflare Workers), native Perplexity Sonar citations, hardened IME/keyboard handling, MCP, voice, and on-device tools.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: GPL v3" src="https://img.shields.io/badge/license-GPLv3-blue?style=flat-square"></a>
  <img alt="Android 10 and up" src="https://img.shields.io/badge/Android-10%2B-3DDC84?style=flat-square&logo=android&logoColor=white">
  <img alt="Kotlin" src="https://img.shields.io/badge/Kotlin-2.4-7F52FF?style=flat-square&logo=kotlin&logoColor=white">
  <img alt="Jetpack Compose" src="https://img.shields.io/badge/Jetpack_Compose-Material_3_Expressive-4285F4?style=flat-square&logo=jetpackcompose&logoColor=white">
</p>

## Highlights

- **Package & Identity:** `com.kendoxion.kx3ag` (**Kx3AG**), custom Material 3 Expressive adaptive + monochrome icon, installs cleanly alongside other agents.
- **Zero-Secrets Backend Gateway (`backend/`):** Cloudflare Workers + Hono + D1/KV proxy keeping OpenAI, Anthropic, Gemini, Perplexity, OpenRouter, ElevenLabs, and Search keys strictly on the server with JWT auth, per-user rate limits, daily quotas, smart routing/failover, and E2EE sync — plus full **BYOK** mode in Settings.
- **Native Perplexity Sonar:** Built-in `PERPLEXITY` provider (`sonar`, `sonar-pro`, `sonar-reasoning-pro`, `sonar-deep-research`) with clickable citation pills, search results, related question chips, and recency/context filters, plus ready search presets (Perplexity, Tavily, Brave, Serper, Firecrawl, Exa).
- **Hardened Keyboard / IME Handling:** Fixed empty bottom space after IME dismissal, overlay `AssistantSheet` IME inset dispatch, `imeNestedScroll` smooth swipe dismissal, clean focus management, and Enter-to-send toggle.
- **Universal Agent Tools:** 1-tap screen capture in overlay, on-device PDF/DOCX/CSV/code document extraction, ZIP/Markdown memory & chat backup/export, WorkManager scheduled tasks, slash commands, Quick Settings tiles, Share menu quick actions, MCP presets, and `full` / `lite` build flavors.

## Build & Artifacts (`Kx3AG.apk` + `source.code.zip`)

GitHub Actions (`.github/workflows/build-kx3ag.yml`) automatically runs unit tests, builds signed **`Kx3AG.apk`** (plus **`Kx3AG-lite.apk`**), and packages **`source.code.zip`** on every push to `main` and release tag.

### Local Android build
```bash
./gradlew testFullDebugUnitTest
./gradlew assembleFullRelease
./gradlew assembleLiteRelease
```

### Signing secrets (optional for persistent release key)
Configure repository secrets in GitHub Settings → Secrets and variables → Actions:
- `KEYSTORE_BASE64` — base64-encoded `.jks` / `.p12` keystore
- `KEYSTORE_PASSWORD`
- `KEY_ALIAS`
- `KEY_PASSWORD`

### Backend Gateway (`backend/`)
See [`backend/README.md`](backend/README.md) for local development (`npm run dev`), unit tests (`npm test`), and deployment (`npx wrangler deploy`) to Cloudflare Workers.

## License

GNU General Public License v3.0 — see [LICENSE](LICENSE). Based on open-source GPLv3 foundations; third-party notices and assets are listed in [THIRD_PARTY.md](THIRD_PARTY.md).
