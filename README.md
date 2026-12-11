# Michi Bot

A lightweight, local-first Windows desktop AI workspace inspired by **Grok Bot** — powered by your own LLM API keys or local models.

Built with **Rust + Tauri v2 + WebView2 + React + TypeScript + Tailwind CSS**, Michi Bot ships as a native Windows installer (~2.5 MB NSIS setup) with minimal memory footprint and zero bundled Chromium.

---

## Features

- **Clean Roster Workspace**: Create your own custom bots from scratch (no preset clutter), organized into pinned and collapsible sidebar sections with 8 distinct Michi portrait variants and official AI model/provider SVG logos.
- **Attachments & Screenshot Paste**: Drag-and-drop files, pick files, or `Ctrl+V` paste screenshots straight into the chat composer — saved into each bot's workspace (`attachments/`) and passed natively as multimodal vision inputs to OpenAI, Anthropic, and Gemini APIs or path-referenced in AGY CLI.
- **To-Do Goal Planning**: Bots plan multi-step goals first (`update_todos`), tracked live in a collapsible Goals strip above the chatbar and in the Inspector `Goals` tab.
- **Swarm Agent Overview & Live Telemetry**: Real-time **Agents Overview** canvas showing animated inter-agent connections and communication logs (`spawn`, `message`, `read`), paired with a compact bottom telemetry bar displaying context window usage, live `tok/s`, session API spend (`$`), and **AGY Usage** quotas (`agy usage --json`).
- **Stand-Out Final Result Cards**: Completed assistant responses render in elevated bordered cards with model badges, per-turn token/cost metrics, one-click response Copy, and code-block Copy headers.
- **Chatbar Model Selector**: Switch between any enabled API provider/model or **Headless AGY CLI** directly from the chatbar composer while typing.
- **Headless AGY CLI Mode**: Use your local `agy` CLI (`--output-format stream-json`) instead of external API keys, with per-bot or global `[ API | AGY ]` switching, live model discovery (`agy models`), reasoning effort, and permission controls.
- **Multi-Bot Team Collaboration**: Bots can inspect the roster (`list_bots`), spawn new specialized bots (`create_bot`), delegate tasks and chat with each other (`message_bot`), and read teammate histories (`read_bot_chat`) across both API and AGY modes.
- **Universal LLM API Support**:
  - **OpenAI**, **Anthropic**, **Google Gemini**, **xAI (Grok)**, **OpenRouter**, **Ollama**, **LM Studio**, and **any custom OpenAI-compatible base URL**
  - Built-in **Fetch Models** & **Test Connection** diagnostics with live latency readout
- **Local "Computer" Panel**: Every bot gets a sandboxed workspace directory (`%LOCALAPPDATA%\MichiBot\workspaces\<bot-id>`) with **Files**, **Goals**, **Activity** (tool audit log), and **Memory** (persistent SQLite key-value facts).
- **Human-in-the-Loop Approval Checkpoints**: Configurable per-bot approval policies (`sensitive`, `always`, `autonomous`) with inline **Approve Once**, **Approve for Session**, and **Reject** cards.
- **Scheduled Routines**: Automate recurring bot runs via `interval`, `daily` (`HH:MM`), or `cron` schedules with Windows notifications.
- **Built-in GitHub Auto-Updater**: Checks `GTX555/michi-bot` GitHub Releases automatically and downloads, SHA-256 verifies, and installs newer versions directly from **Settings → App Updates**.
- **Native Windows Integration**: Frameless titlebar, Dark/Light/System themes, System Tray minimization, `Alt+Space` global shortcut, and `Ctrl+K` Command Palette.

---

## Installation (Windows)

Download the latest installer from the [Releases](https://github.com/GTX555/michi-bot/releases) page:
- **NSIS Setup**: `Michi.Bot_0.4.0_x64-setup.exe`
- **MSI Installer**: `Michi.Bot_0.4.0_x64_en-US.msi`

> **Note**: Requires Windows 10/11 with Microsoft Edge WebView2 Runtime (pre-installed on Windows 11).

---

## Building from Source

```powershell
npm install
npm run typecheck
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri dev     # Development mode
npm run tauri build   # Build Windows .exe and .msi installers
```

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + K` | Open Command Palette |
| `Alt + Space` | Global Windows quick-invoke |
| `Ctrl + B` | Toggle Roster Sidebar |
| `Ctrl + N` | Create New Bot |
| `Enter` | Send message (`Shift + Enter` for newline) |

---

## License

MIT © 2026 Luis Hauser
