# Michi Bot

A super-lightweight, local-first Windows desktop AI teammate workspace inspired by **xAI's Grok Bot** — powered by your own LLM API keys or local models.

Built with **Rust + Tauri v2 + WebView2 + React + TypeScript + Tailwind CSS**, Michi Bot ships as a native Windows installer (~2.3 MB NSIS setup) with minimal memory footprint and zero bundled Chromium.

---

## Features

- **Grok Bot–Inspired Roster Workspace**: Organize specialized AI teammates (e.g. *Michi*, *Forge*, *Scout*, *Pulse*) into pinned and collapsible sidebar sections with distinct geometric avatars and accent colors.
- **Universal LLM API Support**:
  - **OpenAI** (`gpt-4.1`, `gpt-4o`, `o3-mini`, etc.)
  - **Anthropic** (`claude-sonnet-4`, `claude-3-7-sonnet`, `claude-3-5-haiku`, etc.)
  - **Google Gemini** (`gemini-2.5-pro`, `gemini-2.5-flash`, etc.)
  - **xAI (Grok)** (`grok-3`, `grok-3-mini`, etc.)
  - **OpenRouter**, **Ollama**, **LM Studio**, **DeepSeek**, and **any custom OpenAI-compatible base URL**
  - Built-in **Fetch Models** & **Test Connection** diagnostics with live latency readout
- **Local "Computer" Panel**: Every bot gets a dedicated, sandboxed workspace directory (`%LOCALAPPDATA%\MichiBot\workspaces\<bot-id>`) with three live tabs:
  - **Files**: Browse and preview workspace files or open directly in Windows Explorer
  - **Activity**: Full chronological audit log of PowerShell, file, web, and memory tool calls
  - **Memory**: Persistent key-value memory stored in SQLite and injected into the bot's context across sessions
- **Human-in-the-Loop Approval Checkpoints**:
  - Configurable per-bot approval policies: **Sensitive** (asks before `run_command`, `write_file`, `delete_file`), **Always Ask**, or **Autonomous**
  - Inline approval cards with **Approve Once**, **Approve for Session**, and **Reject**
- **Scheduled Routines**: Automate recurring bot runs via **Interval** (every N minutes), **Daily** (`HH:MM`), or **Cron** expressions, with run history and Windows notifications.
- **Native Windows Integration**:
  - Custom frameless titlebar with **MichiNight (Dark)**, **MichiDay (Light)**, and **System Auto** themes
  - **System Tray** minimization so routines continue running quietly in the background
  - **Spotlight Command Palette** (`Ctrl+K` in-app, `Alt+Space` global shortcut)
  - Export/Import portable `.json` Bot Templates (with API keys stripped)

---

## Installation (Windows)

Download the latest installer from the [Releases](https://github.com/GTX555/michi-bot/releases) page:
- **NSIS Setup**: `Michi Bot_0.1.0_x64-setup.exe`
- **MSI Installer**: `Michi Bot_0.1.0_x64_en-US.msi`

> **Note**: Requires Windows 10/11 with Microsoft Edge WebView2 Runtime (pre-installed on Windows 11).

---

## Building from Source

### Prerequisites
- [Node.js](https://nodejs.org/) 20+
- [Rust](https://rustup.rs/) (stable MSVC toolchain)
- Visual Studio Build Tools 2022 (Desktop development with C++)

### Commands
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
