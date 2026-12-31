#!/usr/bin/env node
import { runCli } from "../dist/cli/index.js";

runCli().catch((err) => {
  console.error("[AgentCD-CN] 启动失败:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
