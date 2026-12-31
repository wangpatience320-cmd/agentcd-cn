<div align="center">

# AgentCD-CN

**All-in-one local-first quota & token monitor for Global (Codex, Claude, Antigravity) & Chinese AI assistants.**

Reuses [HikAr131/AgentCD](https://github.com/HikAr131/AgentCD)'s reader rules for **Codex, Claude Code/Desktop, and Antigravity**, and extends them with **DeepSeek Harness (`dsh`), Tencent WorkBuddy, CodeBuddy, ByteDance DoubaoWork, Qwen Code, Kimi CLI, and Trae** in a single zero-install executable.

[简体中文](README.md) · **English**

<br>

[**⬇️ Download Windows Standalone (`AgentCD-CN.exe`)**](https://github.com/wangpatience320-cmd/agentcd-cn/releases/latest)

</div>

---

## Download & Run (No CLI / No Node.js Required)

- **Windows 10 / 11 (x64)**: Download `AgentCD-CN.exe` (or `AgentCD-CN-win-x64.zip`) from [**Releases**](https://github.com/wangpatience320-cmd/agentcd-cn/releases/latest) and **double-click** to launch the local web dashboard + Windows system tray monitor immediately. Zero installation, zero Node.js required.
- **macOS / Windows source launchers**: Double-click `AgentCD-CN.command` (macOS) or `start-agentcd-cn.bat` (Windows).

## Highlights

- **Live Quota & Reset Countdowns**: Parses `quota.percent` and `reset_at` from WorkBuddy and CodeBuddy local session logs to display remaining capacity and reset timers.
- **Full Token Breakdown**: Tracks uncached input, prefix cache hits, output, reasoning/thinking tokens, credits, and estimated CNY/USD API value.
- **Zero Native Compilation**: Built with Node.js (≥ 22.15 native Zstd support for DeepSeek Harness `.jsonl.zstd` logs) + Vue 3 + Vite.
- **Shareable Battle Report PNG**: Generate 2x high-DPI cards for Day / Week / Month / All-Time with optional cost hiding and dark/light themes.
- **100% Local Read-Only Privacy**: Never reads credentials, cookies, or API keys; never contacts vendor APIs; local HTTP server binds strictly to `127.0.0.1`.

## Quick Start

```bash
npm install
npm run build

# Terminal summary
node bin/agentcd-cn.mjs

# Local Web Dashboard (http://127.0.0.1:3721)
node bin/agentcd-cn.mjs --web

# Machine-readable JSON output
node bin/agentcd-cn.mjs --json

# Windows lightweight system tray icon
node bin/agentcd-cn.mjs tray
```

## License

MIT © 2026 AgentCD-CN Contributors. Inspired by [HikAr131/AgentCD](https://github.com/HikAr131/AgentCD).
