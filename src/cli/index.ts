import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { UsageScanner } from "../core/scanner.js";
import type { SourceId } from "../core/types.js";
import { createDashboardServer } from "../server/index.js";
import { renderTerminalReport } from "./render.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VERSION = "0.1.0";

function openBrowser(url: string) {
  if (process.platform === "win32") {
    execFile("cmd.exe", ["/c", "start", "", url], { windowsHide: true }, () => {});
  } else if (process.platform === "darwin") {
    execFile("open", [url], () => {});
  } else {
    execFile("xdg-open", [url], () => {});
  }
}

function printHelp() {
  console.log(`
AgentCD-CN v${VERSION}
国内 AI 助手（DeepSeek Harness / WorkBuddy / CodeBuddy / DoubaoWork / Qwen / Kimi / Trae）本地额度与 Token 监控面板

用法:
  agentcd-cn                   在终端输出实时用量与额度概览
  agentcd-cn --web             启动本地 Web 可视化看板（含热力图、额度倒计时与战绩分享 PNG）
  agentcd-cn --watch           每 5 秒自动刷新终端面板
  agentcd-cn --json            输出机器可读 JSON（方便接入状态栏/脚本）
  agentcd-cn tray              [Windows] 启动轻量系统托盘悬浮监控图标

选项:
  --days <N>                   趋势统计天数（默认 30，支持 7/14/30/90）
  --source <a,b>               按助手筛选（deepseek-harness,workbuddy,codebuddy,doubaowork,qwen-code,kimi-cli,trae,custom）
  --port <N>                   Web 看板端口（默认 3721，仅绑定 127.0.0.1）
  --no-open                    启动 Web 服务但不自动打开浏览器
  -v, --version                显示版本号
  -h, --help                   显示帮助信息
`);
}

const SOURCE_ALIASES: Record<string, SourceId> = {
  dsh: "deepseek-harness",
  deepseek: "deepseek-harness",
  "deepseek-harness": "deepseek-harness",
  wb: "workbuddy",
  workbuddy: "workbuddy",
  cb: "codebuddy",
  codebuddy: "codebuddy",
  doubao: "doubaowork",
  doubaowork: "doubaowork",
  qwen: "qwen-code",
  "qwen-code": "qwen-code",
  kimi: "kimi-cli",
  "kimi-cli": "kimi-cli",
  trae: "trae",
  custom: "custom"
};

export async function runCli(argv = process.argv.slice(2)) {
  const args = new Set<string>();
  let days = 30;
  let port = 3721;
  let sources: SourceId[] | undefined;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--days" && argv[i + 1]) {
      days = Math.max(1, Math.min(365, Number(argv[++i]) || 30));
    } else if (a === "--port" && argv[i + 1]) {
      port = Number(argv[++i]) || 3721;
    } else if ((a === "--source" || a === "--sources") && argv[i + 1]) {
      sources = argv[++i]
        .split(",")
        .map((s) => SOURCE_ALIASES[s.trim().toLowerCase()])
        .filter((s): s is SourceId => Boolean(s));
    } else {
      args.add(a);
    }
  }

  if (args.has("-h") || args.has("--help")) {
    printHelp();
    return;
  }

  if (args.has("-v") || args.has("--version")) {
    console.log(VERSION);
    return;
  }

  if (args.has("tray") || args.has("--tray")) {
    if (process.platform !== "win32") {
      console.error("系统托盘脚本目前仅支持 Windows，请使用 `agentcd-cn --web` 打开本地面板。");
      process.exitCode = 1;
      return;
    }
    const srv = createDashboardServer({ port });
    const bound = await srv.listen(port);
    const trayScript = path.resolve(__dirname, "..", "..", "scripts", "tray.ps1");
    console.log(`AgentCD-CN Web 服务已启动：${bound.url}`);
    console.log("正在启动 Windows 系统托盘图标...");
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", trayScript, "-Url", bound.url],
      { stdio: "ignore" }
    );
    child.on("exit", () => {
      srv.server.close();
      process.exit(0);
    });
    return;
  }

  if (args.has("--web") || args.has("web")) {
    const srv = createDashboardServer({ port });
    const bound = await srv.listen(port);
    console.log(`\n  AgentCD-CN 本地看板已启动：${bound.url}`);
    console.log("  仅监听 127.0.0.1，100% 本地只读，不读取任何账号凭据。按 Ctrl+C 退出。\n");
    if (!args.has("--no-open")) {
      openBrowser(bound.url);
    }
    return;
  }

  const scanner = new UsageScanner(2_000);

  if (args.has("--json")) {
    const snapshot = scanner.getDashboard({ force: true, rangeDays: days, sources });
    console.log(JSON.stringify(snapshot, null, 2));
    return;
  }

  if (args.has("--watch")) {
    const draw = () => {
      const snapshot = scanner.getDashboard({ force: true, rangeDays: days, sources });
      process.stdout.write("\x1b[2J\x1b[H");
      process.stdout.write(renderTerminalReport(snapshot));
      process.stdout.write("  [Watch 模式：每 5 秒自动刷新，按 Ctrl+C 退出]\n");
    };
    draw();
    setInterval(draw, 5_000);
    return;
  }

  const snapshot = scanner.getDashboard({ force: true, rangeDays: days, sources });
  process.stdout.write(renderTerminalReport(snapshot));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void runCli();
}
