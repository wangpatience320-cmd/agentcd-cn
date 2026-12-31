<div align="center">

# AgentCD-CN

**海内外 AI 编程与办公助手的额度与 Token 消耗，一个面板全部看清。**

直接复用 [HikAr131/AgentCD](https://github.com/HikAr131/AgentCD) 对 **Codex、Claude Code / Desktop、Google Antigravity** 的读取规则，并原生扩展国内主流 AI 助手：**DeepSeek Harness (`dsh`)、腾讯 WorkBuddy、腾讯 CodeBuddy、豆包工作台 (DoubaoWork)、通义 Qwen Code、Kimi CLI、Trae**。

一个单文件免安装 `AgentCD-CN.exe`，不再需要在两个监控工具之间来回切换。

[![License: MIT](https://img.shields.io/badge/license-MIT-4f5bd5?style=flat-square)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.15-339933?style=flat-square)](https://nodejs.org/)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-555?style=flat-square)](#快速开始)

**简体中文** · [English](README.en.md)

<br>

[**⬇️ 下载 Windows 单文件免安装版 (`AgentCD-CN.exe`)**](https://github.com/wangpatience320-cmd/agentcd-cn/releases/latest) &nbsp;·&nbsp; [**📦 下载压缩包 (`AgentCD-CN-win-x64.zip`)**](https://github.com/wangpatience320-cmd/agentcd-cn/releases/latest)

</div>

---

## 一键下载使用（无需命令行 / 无需安装 Node.js）

普通用户无需敲任何 PowerShell 命令，直接前往 [**Releases**](https://github.com/wangpatience320-cmd/agentcd-cn/releases/latest) 下载：

- **Windows 10 / 11（64 位）**：下载 `AgentCD-CN.exe`（或解压 `AgentCD-CN-win-x64.zip`），**直接双击运行**即可：
  - 绿色单文件免安装，**无需预先安装 Node.js**；
  - 自动在本地 `127.0.0.1:3721` 启动只读监控服务并打开可视化看板；
  - 自动在右下角任务栏显示系统托盘图标（悬停可看今日消耗与剩余额度，右键可随时重新打开面板或退出监控）；
  - 再次双击会自动唤醒已运行的面板，不会重复多开；
  - *首次运行如 Windows SmartScreen 提示「已保护你的电脑」，因开源工具未购买商业代码签名证书，点击「更多信息」→「仍要运行」即可。*
- **源码用户双击启动**：克隆仓库后也可直接双击 Windows 下的 `start-agentcd-cn.bat` 或 macOS 下的 `AgentCD-CN.command`。

---

## 核心特性

- **实时额度与重置倒计时**：像 AgentCD 一样，自动解析 WorkBuddy / CodeBuddy 日志中的 `quota.percent` 与 `reset_at`，直观呈现剩余额度进度条与倒计时。
- **全维度 Token 拆解**：精确统计 **未命中输入、前缀缓存命中（Prefix Cache）、输出、深度思考（Reasoning/Thinking）** Token 与缓存命中率——尤其适合观察 DeepSeek Harness 95%~99% 的前缀缓存威力。
- **三种使用形态，开箱即用**：
  - **终端面板 (`agentcd-cn`)**：毫秒级渲染彩色 CLI 报表，支持 `--watch` 实时刷新与 `--json` 管道输出。
  - **本地 Web 看板 (`agentcd-cn --web`)**：参考 AgentCD 的中性灰 + 靛蓝设计语言，自带深浅色主题、中英双语、90 天热力图、堆叠构成趋势图、模型与高耗会话排行榜。
  - **Windows 系统托盘 (`agentcd-cn tray`)**：轻量原生 NotifyIcon，无需 Rust/C++ 编译即可常驻任务栏悬停查看今日用量与剩余额度。
- **一键「分享战绩」PNG**：支持日报 / 周报 / 月报 / 生涯维度，自动匹配趣味称号（如「前缀缓存炼金师」「多端智能体调度官」），可隐藏费用、切换深浅色卡片，一键复制或下载 2x 高清 PNG。
- **100% 本地只读，严格隐私保护**：
  - 仅读取各 AI 客户端原本写入本机磁盘的会话/追踪日志；
  - **绝不读取**账号密码、Cookie、API Key 或登录 Token；
  - **绝不调用**任何厂商云端接口，Web 服务仅绑定 `127.0.0.1`，零数据上传；
  - 诚实标注数据精度：带官方计数器的日志标为 `精确日志`，仅含对话轨迹的日志标为 `轨迹估算`，绝不伪造数字。

---

## 支持的 AI 助手（海外 AgentCD 全量 + 国内全生态）

### 海外 AI 助手（复用 AgentCD 规则）

| 助手 | 厂商 | 本地读取来源 | 实时额度/倒计时 | Token 精确统计 |
| --- | --- | --- | :---: | :---: |
| **OpenAI Codex** | OpenAI | `~/.codex/sessions/**/rollout-*.jsonl`（及 `archived_sessions`） | 支持（5h / 7d） | 支持 |
| **Claude Code / Desktop** | Anthropic | `~/.claude.json` (`cachedUsageUtilization`) 与 `~/.claude/projects/**/*.jsonl` | 支持（5h / 7d） | 支持 |
| **Google Antigravity** | Google | `agy -p /usage --output-format json`（官方只读报告，不耗额度） | 支持（5h / 7d 分模型组） | — |

### 国内 AI 助手（原生扩展）

| 助手 | 厂商 | 本地读取路径 | 实时额度/倒计时 | 数据精度 |
| --- | --- | --- | :---: | :---: |
| **DeepSeek Harness (`dsh`)** | 深度求索 | `~/.dsh/sessions/**/session.v4.jsonl(.zstd)`（支持 `$DSH_HOME`） | — | 精确（含前缀缓存） |
| **WorkBuddy** | 腾讯 | `~/.workbuddy/projects/**/*.jsonl`（及 `usage-archive`） | 支持 | 精确（含思考与积分） |
| **CodeBuddy** | 腾讯代码助手 | `~/.codebuddy/projects/**/*.jsonl`（及 `traces` 兜底） | 支持 | 精确（含思考与积分） |
| **豆包工作台 (DoubaoWork)** | 字节跳动 | `%LOCALAPPDATA%/DoubaoWork/User Data/Default/.doubaowork/.../.sessions/**/trajectory.jsonl` | — | 有 `usage` 精确，否则中英校准估算 |
| **Qwen Code** | 阿里云通义 | `~/.qwen/projects/**/*.jsonl`、`~/.qwen/tmp` | — | 精确 |
| **Kimi CLI** | 月之暗面 | `~/.kimi/sessions/**/*.jsonl` | — | 精确 |
| **Trae / Trae CN** | 字节跳动 | `%APPDATA%/Trae CN/logs`、`~/.trae/usage`（仅可读 JSONL） | — | 精确 |
| **自定义 JSONL 目录** | 任意兼容工具 | 通过 `~/.agentcd-cn/config.json` 配置 | — | 精确 |

> **关于 `.jsonl.zstd` 解压**：DeepSeek Harness v4 会话日志采用 Zstandard 压缩。Node.js ≥ 22.15 内置 `zlib.zstdDecompressSync`，无需安装任何原生插件即可直接极速解压读取。

---

## 快速开始

### 环境要求
- **Node.js ≥ 22.15**（推荐 Node 24+，以获得内置 Zstd 支持）

### 从源码运行

```bash
git clone https://github.com/wangpatience320-cmd/agentcd-cn.git
cd agentcd-cn
npm install
npm run build

# 1. 在终端查看实时用量与额度
node bin/agentcd-cn.mjs

# 2. 启动本地 Web 看板（默认 http://127.0.0.1:3721）
node bin/agentcd-cn.mjs --web

# 3. [Windows] 启动轻量系统托盘图标
node bin/agentcd-cn.mjs tray

# 4. 自行打包单文件免安装可执行程序（输出至 release/AgentCD-CN.exe）
npm run build:exe
```

也可以全局链接为 `agentcd-cn` 命令：

```bash
npm link
agentcd-cn --web
```

### 常用 CLI 参数

```bash
agentcd-cn                       # 终端彩色概览
agentcd-cn --web                 # 打开本地 Web 面板 + 分享战绩 PNG
agentcd-cn --web --port 4000     # 指定端口（仍仅绑定 127.0.0.1）
agentcd-cn --watch               # 每 5 秒自动刷新终端
agentcd-cn --json                # 输出完整 JSON，适合接入 tmux / PowerShell 状态栏
agentcd-cn --days 90             # 统计最近 90 天趋势
agentcd-cn --source dsh,workbuddy # 仅筛选指定助手
agentcd-cn tray                  # Windows 任务栏托盘常驻监控
```

---

## 自定义日志目录

如果你的助手数据目录不在默认位置，或想接入其他兼容 OpenAI/Anthropic `usage` 格式的国产工具，可创建 `~/.agentcd-cn/config.json`：

```json
{
  "paths": {
    "deepseek-harness": ["D:/custom-dsh/sessions"],
    "workbuddy": ["D:/WorkBuddyData/projects"]
  },
  "customJsonlDirs": [
    "D:/my-local-agent/logs"
  ]
}
```

---

## 架构概览

```text
agentcd-cn/
├── bin/agentcd-cn.mjs                # CLI 可执行入口
├── src/
│   ├── core/
│   │   ├── adapters/
│   │   │   ├── deepseek-harness.ts   # DeepSeek Harness (.jsonl.zstd / .jsonl)
│   │   │   ├── tencent-buddy.ts      # WorkBuddy & CodeBuddy (含实时 quota 倒计时)
│   │   │   ├── doubaowork.ts         # 豆包工作台轨迹解析 + 中英校准分词估算
│   │   │   └── domestic-extras.ts    # Qwen Code / Kimi CLI / Trae / Custom JSONL
│   │   ├── analytics.ts              # 聚合、热力图、连击与战绩称号引擎
│   │   ├── pricing.ts                # 国产主流模型人民币/美元参考费率表
│   │   ├── tokenizer.ts              # CJK + ASCII 校准 Token 估算器
│   │   └── scanner.ts                # 统一调度与缓存层
│   ├── server/index.ts               # 零依赖 127.0.0.1 HTTP + SSE 实时服务
│   └── cli/                          # 终端彩色渲染与命令解析
├── web/                              # Vue 3 + Vite AgentCD 风格看板 & Canvas 战绩卡
├── scripts/tray.ps1                  # Windows 原生 NotifyIcon 系统托盘脚本
└── tests/adapters.test.mjs           # Node 内置测试套件
```

---

## 贡献与扩展新助手

国内 AI 助手迭代极快！欢迎通过 PR 为更多国内工具（如通义灵码、文心快码、智谱 CodeGeeX、MiniMax Agent、扣子编程等）添加本地日志适配器。详细步骤请见 [CONTRIBUTING.md](CONTRIBUTING.md)。

---

## 致谢与许可

- 界面美学、隐私原则与「分享战绩」理念深受 [HikAr131/AgentCD](https://github.com/HikAr131/AgentCD)（MIT）启发，特此致谢。
- 本项目采用 [MIT License](LICENSE) 开源。
