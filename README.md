# Michi Bot

A lightweight, local-first Windows desktop AI workspace inspired by **Grok Bot** — powered by your own LLM API keys or local models.

Built with **Rust + Tauri v2 + WebView2 + React + TypeScript + Tailwind CSS**, Michi Bot ships as a native Windows installer (~2.5 MB NSIS setup) with minimal memory footprint and zero bundled Chromium.

---

## Features

- **Clean Roster Workspace**: Create your own custom bots from scratch (no preset clutter), organized into pinned and collapsible sidebar sections with 8 distinct Michi portrait variants and official AI model/provider SVG logos.
- **Model Family Selector + Reasoning Effort Slider**: Groups model effort variants cleanly in the chatbar picker and controls thinking/reasoning depth (`Auto | Low | Medium | High | XHigh | Max`) via a live slider across AGY CLI, OpenAI, Anthropic, and Gemini.
- **Built-in Right-Sidebar Preview Browser & File Viewer**: Toggle **Preview** or click any link or produced workspace file chip in chat to preview live localhost web apps (`<iframe>`), rendered HTML pages, images/SVG, PDFs, Markdown, and line-numbered source code side-by-side.
- **Harness-Style Progress & Clean Final Output**: Live thinking, working notes, and tool actions stream in a human-readable progress drawer that automatically collapses once done — presenting a concise Markdown final answer with clickable generated file chips.
- **Full Markdown for Both User & Assistant**: Rich GFM Markdown (headings, tables, task lists, code-block Copy headers, and clickable file/link pills) across user messages and bot responses.
- **Custom `/` Slash Commands**: Built-in `/preview`, `/files`, `/goals`, `/effort`, `/clear`, `/overview`, `/plugins`, `/commands`, `/new` plus user-defined `/command` prompt templates with `{{args}}`.
- **Extensible Plugins & Integrations**: Connect **Google Gmail** & **Google Calendar** (via PKCE OAuth 2.0), **GitHub** (PAT or `gh` CLI import), **Notion**, **Slack**, **Discord**, **Linear**, **Web Search**, and custom HTTP/webhook endpoints.
- **Attachments, To-Do Goals, Swarm Overview & Live Telemetry**: Drag-and-drop/paste screenshots (`Ctrl+V`), minimizable `update_todos` goal checklist, visual Swarm agent topology & team logs, context window fill, live `tok/s`, session API `$` spend, and `agy usage` quota tracking.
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
- **NSIS Setup**: `Michi.Bot_0.5.0_x64-setup.exe`
- **MSI Installer**: `Michi.Bot_0.5.0_x64_en-US.msi`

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
