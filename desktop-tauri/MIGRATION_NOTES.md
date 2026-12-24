# Agent KX3 — Tauri v2 + Rust Migration Notes

Новый десктоп-харнес **`e:\agentkx3\desktop-tauri`** переносит 1:1 визуал, структуру экранов и все 21 раздел настроек установленного эталона **T3 Code Nightly** (`C:\Users\Administrator\AppData\Local\Programs\t3code`, `0.1.14-nightly`) поверх нативного **Tauri v2 + Rust** бэкенда с интеграцией бизнес-логики **Agent KX3** (`e:\agentkx3`).

Старый Electron-клиент (`e:\agentkx3\desktop`) и папка эталона (`C:\Users\Administrator\AppData\Local\Programs\t3code`) не изменялись.

---

## 1. Архитектура и карта переноса

| Слой | Было (`t3code` Electron / `e:\agentkx3\desktop` Electron) | Стало (`e:\agentkx3\desktop-tauri`) |
| :--- | :--- | :--- |
| **Оболочка** | Electron + `app.asar` / `server.asar` | **Tauri v2** (`decorations: false`, кастомный Windows titlebar, capabilities) |
| **Дизайн-система** | OKLCH темы + `#000` obsidian + `--stage-night-*` aurora glow + `#111` карточки + `oklch(57.1% 0.21 264)` акценты | 1:1 перенос в `src/index.css` (Obsidian, Plum, Grove, Ocean, Ember, Iris, Light/System) |
| **Сайдбар и Titlebar** | Top-left nightly glow, `←/→` история, Search + Filter + New thread, `Settled` группа со счётчиком, 6 нижних утилит, хлебные крошки `Проект / Тред`, 3 правых панели | `src/components/Sidebar.tsx`, `src/components/TitleBar.tsx` |
| **Тред и композер** | «What should we build?», `[data-slot="composer-host"]`, `Open provider settings`, вложения, микрофон, фиолетовый send-orb, `Full access` внизу справа | `src/components/ThreadView.tsx` + структурированные карточки инструментов, блок Reasoning, интерактивный баннер Approve/Deny |
| **Настройки (21 раздел)** | `General`, `Appearance`, `Chat`, `Diffs & pull requests`, `Keybindings`, `Voice`, `SnapShots`, `Providers`, `Threads`, `Browser`, `Devices`, `Scheduled tasks`, `Projects`, `Source control & issues`, `Worktrees`, `Environments`, `Sharing & access`, `Maintenance`, `Labs`, `About`, `Archive` + поиск `/` + `Restore device defaults` | `src/components/SettingsModal.tsx` (все 21 раздел интерактивны и сохраняются в SQLite) |
| **Транспорт** | WebSocket / HTTP RPC + Electron `ipcRenderer` | Единый адаптер `src/transport/tauriBridge.ts` (`invoke()` для 45 команд + `listen()` для `chat:event`, `pty:data`, `pty:exit`) |
| **Хранилище** | `node:sqlite` + JSON | `src-tauri/src/db/mod.rs` (`rusqlite` bundled SQLite, WAL-режим, таблицы `app_settings`, `projects`, `threads`, `messages`, `file_revisions`, `memories`, `snapshots`, `scheduled_tasks`, `model_quirks`) |
| **Терминал** | `@lydell/node-pty` | `src-tauri/src/pty/mod.rs` (`portable-pty` — `pwsh`/`powershell`/`cmd`/`bash`/`wsl`, мульти-табы, live resize, авто-очистка при закрытии) + `@xterm/xterm` в `RightWorkbench.tsx` |
| **LLM и Харнес** | `completionClient.ts` + `conversationRunner.ts` + `tools*.ts` | `src-tauri/src/llm/mod.rs` (`tokio` + `reqwest` + `CancellationToken`, SSE-стриминг OpenAI / OpenAI Responses / Anthropic / Gemini / DeepSeek / OpenRouter / Perplexity / KX3 Cloud Gateway / Local Ollama, self-healing wire с сохранением `model_quirks`, мульти-раундовый цикл до 20 шагов, инструменты `read_file` с SHA-256 line hashes, `write_file`, `edit_file`, `list_files`, `grep_files`, `git_diff`, `run_command`, `memory_save`, режимы разрешений `full_access` / `accept_edits` / `ask` / `plan`) |
| **Git и Worktrees** | `gitManager.ts` | `src-tauri/src/git/mod.rs` (`CREATE_NO_WINDOW`, статус, unified diff, commit, создание/удаление worktrees) |

---

## 2. Таблица ключевых IPC-команд (`invoke`) и событий (`listen`)

- **Settings:** `settings_get`, `settings_save`, `settings_restore_defaults`, `settings_import_legacy_kx3`
- **Projects:** `projects_list`, `projects_pick_and_add`, `projects_add_path`, `projects_update`, `projects_remove`
- **Threads:** `threads_list`, `threads_create`, `threads_update`, `threads_delete`, `threads_messages`, `threads_search`
- **Chat / LLM:** `chat_send`, `chat_cancel`, `chat_resolve_approval`, `chat_pick_attachments`, `llm_list_models`, `llm_test_provider`
- **Files & Revisions:** `fs_list_dir`, `fs_read_file`, `revisions_list`, `revisions_rollback`
- **Git & Worktrees:** `git_summary`, `git_diff`, `git_commit`, `git_create_worktree`, `git_remove_worktree`
- **PTY:** `pty_spawn`, `pty_write`, `pty_resize`, `pty_kill`
- **Extras & Maintenance:** `snapshots_*`, `scheduled_tasks_*`, `memories_*`, `system_diagnostics`, `system_usage_stats`, `maintenance_vacuum_db`, `maintenance_clear_archived`
- **Tauri Events (`listen`):** `chat:event`, `pty:data`, `pty:exit`

---

## 3. Команды запуска и сборки

Из директории `e:\agentkx3\desktop-tauri`:

```powershell
# Режим разработки (Vite + Tauri v2 окно с hot-reload)
npm run tauri:dev

# Только проверка типов и сборка фронтенда
npm run build

# Проверка и unit-тесты Rust-бэкенда
cd src-tauri && cargo test

# Продакшн-сборка исполняемого файла (.exe без установщика)
npx tauri build --no-bundle

# Полная сборка с NSIS-установщиком
npm run tauri:build
```

### Импорт провайдеров из старого Electron-харнеса
В окне **Settings → Providers** доступна кнопка **Import from Electron KX3**, которая подхватывает профили провайдеров, URL шлюза и прокси из `e:\agentkx3\desktop\userdata\settings.json` (или `%APPDATA%\invokerkx3-desktop\settings.json`). Ключи, зашифрованные Electron DPAPI (`enc:` / `dpapi:`), из соображений безопасности нужно ввести повторно в `Settings → Providers`.

### Расположение данных
Локальная база SQLite хранится в `%LOCALAPPDATA%\AgentKX3-Tauri\agentkx3.db`.
