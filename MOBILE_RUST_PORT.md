# KX3 Code — Rust Mobile Port Architecture (`v22.0.0`)

KX3 Code is now architected for a clean, 100% Rust-powered mobile port (Android & iOS) sharing the exact wire protocol, async client SDK, reactive mobile state engine, and responsive React UI.

## 1. Shared Rust Crates (Zero Desktop / Windows Dependencies)

Located in `e:\agentkx3\crates\`:

| Crate | Purpose | Mobile Targets |
|---|---|---|
| `crates/kx3-remote-protocol` | Pure `serde` REST + WebSocket wire protocol (`PROTOCOL_VERSION = 1`, `RemoteCommand`, `RemoteEvent`, QR pairing URI parser) | `aarch64-linux-android`, `armv7-linux-androideabi`, `aarch64-apple-ios`, `wasm32` |
| `crates/kx3-remote-client` | Async `Kx3RemoteClient` (`reqwest` + `tokio-tungstenite`) with `pair()`, `bootstrap()`, `send_message()`, `resolve_approval()`, `answer_ask_user()`, `connect_events()` + `kx3-remote-cli` | Android, iOS, Desktop |
| `crates/kx3-mobile-core` | Pure-Rust reactive state engine (`MobileRemoteSession`, `MobileUiState`, `apply_event`) managing QR pairing, live Steps/Focus, Artifacts (`Proceed`), `ask_user`, Approvals, Background Tasks, and PTY tail | Android, iOS, Desktop |

## 2. Two Supported Rust Mobile Port Paths

### Path A: Tauri v2 Mobile (Android APK / iOS IPA — Reuses React UI + `kx3-mobile-core`)
1. Install Android Rust targets & NDK:
   ```powershell
   rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
   ```
2. Create a thin Tauri v2 Mobile shell (e.g. `e:\agentkx3\mobile-tauri`) pointing its `frontendDist` to `desktop-tauri/dist` and linking `kx3-mobile-core = { path = "../crates/kx3-mobile-core" }`:
   ```powershell
   npx @tauri-apps/cli@latest android init
   npx @tauri-apps/cli@latest android build --apk
   ```
3. The React frontend already includes `src/transport/remoteWebTransport.ts`, which automatically connects over REST + WebSocket to the desktop KX3 Code host when running outside Desktop Tauri or in Mobile Remote mode.

### Path B: Native Rust/Kotlin Android (`e:\agentkx3\app` via `cargo-ndk` / UniFFI)
1. Cross-compile `kx3-mobile-core` to `.so` for Android:
   ```powershell
   cargo install cargo-ndk
   cargo ndk -t arm64-v8a -t armeabi-v7a -o app/src/main/jniLibs build --release --manifest-path crates/Cargo.toml -p kx3-mobile-core
   ```
2. Call `MobileRemoteSession::pair_from_qr`, `refresh_bootstrap`, `connect_live`, and `send_command` directly from Kotlin/Jetpack Compose or a pure Rust mobile UI (Dioxus Mobile / Slint / egui).

## 3. Desktop Host Pairing (Already Built-In & Tested)
- Open **KX3 Code Desktop → Settings → Devices & Mobile Remote**
- Choose `Local LAN (0.0.0.0)` (port `47831`) or configure an optional Cloudflare Relay URL (`e:\agentkx3\backend`)
- Scan the inline SVG QR code (`kx3remote://pair?host=...&port=47831&code=<6-digit PIN>&fp=...`) or open `http://<LAN_IP>:47831/remote` directly on your phone browser for instant zero-install testing!
