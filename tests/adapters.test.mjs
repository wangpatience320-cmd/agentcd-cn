import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import zlib from "node:zlib";
import {
  parseAntigravityUsageJson,
  parseClaudeCachedQuota,
  parseClaudeProjectFile,
  parseCodexRolloutContent
} from "../dist/core/adapters/agentcd-global.js";
import { parseDeepSeekHarnessContent, deepseekHarnessAdapter } from "../dist/core/adapters/deepseek-harness.js";
import { parseTencentBuddyProjectFile, workbuddyAdapter } from "../dist/core/adapters/tencent-buddy.js";
import { parseDoubaoTrajectoryFile } from "../dist/core/adapters/doubaowork.js";
import { parseGenericUsageJsonl } from "../dist/core/adapters/domestic-extras.js";
import { buildBattleReport, buildDashboardSnapshot } from "../dist/core/analytics.js";
import { decodeDshFolderName } from "../dist/core/fsutil.js";
import { createDashboardServer } from "../dist/server/index.js";

test("DeepSeek Harness parser extracts exact tokens, cache hits, and Unicode folder names", () => {
  assert.equal(decodeDshFolderName("--C-Users-dev-Desktop-DS~0020Harness~5DE5~4F5C~533A--"), "DS Harness工作区");

  const now = Date.now();
  const sample = [
    JSON.stringify({ type: "session", id: "sess-1", cwd: "D:\\projects\\demo-app", createdAt: now - 5000 }),
    JSON.stringify({
      type: "assistant/message",
      seq: 12,
      time: now,
      data: {
        message: { id: "msg-1", source: { provider: "deepseek", model: "deepseek-flash" } },
        usage: { inputTokens: 2000, outputTokens: 500, cacheReadTokens: 18000, totalTokens: 20500 }
      }
    })
  ].join("\n");

  const records = parseDeepSeekHarnessContent(sample, "/tmp/sess-1/session.v4.jsonl", now);
  assert.equal(records.length, 1);
  assert.equal(records[0].source, "deepseek-harness");
  assert.equal(records[0].workspaceName, "demo-app");
  assert.equal(records[0].inputTokens, 2000);
  assert.equal(records[0].cacheReadTokens, 18000);
  assert.equal(records[0].outputTokens, 500);
  assert.equal(records[0].totalTokens, 20500);
  assert.equal(records[0].precision, "exact");
  assert.ok(records[0].costCny > 0);
});

test("DeepSeek Harness adapter reads .jsonl.zstd compressed logs on disk", () => {
  const zstdCompress = zlib.zstdCompressSync;
  if (typeof zstdCompress !== "function") return;

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agentcd-cn-dsh-"));
  try {
    const sessDir = path.join(tmpRoot, "--D-code-myproj--", "session-abc");
    fs.mkdirSync(sessDir, { recursive: true });
    const now = Date.now();
    const jsonl = JSON.stringify({
      type: "assistant/message",
      seq: 1,
      time: now,
      data: {
        message: { id: "m-zstd", source: { model: "deepseek-reasoner" } },
        usage: { inputTokens: 1000, outputTokens: 300, cacheReadTokens: 9000, totalTokens: 10300 }
      }
    });
    fs.writeFileSync(path.join(sessDir, "session.v4.jsonl.zstd"), zstdCompress(Buffer.from(jsonl, "utf8")));

    const res = deepseekHarnessAdapter.scan({ customPaths: [tmpRoot], nowMs: now });
    assert.equal(res.detected, true);
    assert.equal(res.filesScanned, 1);
    assert.equal(res.records.length, 1);
    assert.equal(res.records[0].model, "deepseek-reasoner");
    assert.equal(res.records[0].cacheReadTokens, 9000);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("WorkBuddy parser deduplicates messageId and parses live quota windows", () => {
  const now = Date.now();
  const futureResetSec = Math.floor((now + 3600_000) / 1000);
  const line = JSON.stringify({
    id: "line-1",
    timestamp: now,
    sessionId: "wb-sess-1",
    cwd: "C:\\Users\\alice\\WorkBuddy\\alpha",
    providerData: {
      messageId: "msg-dedup-1",
      requestModelName: "Hy4 flash",
      rawUsage: {
        prompt_tokens: 30000,
        completion_tokens: 400,
        total_tokens: 30400,
        prompt_cache_hit_tokens: 24000,
        prompt_cache_miss_tokens: 6000,
        completion_thinking_tokens: 250,
        credit: 0,
        original_credit: 1.25,
        quota: {
          model: "hy4.1-flash",
          percent: 37,
          reset_at: String(futureResetSec),
          shared_models: ["hy4-flash"]
        }
      }
    }
  });

  const seen = new Set();
  const records = parseTencentBuddyProjectFile(`${line}\n${line}`, "workbuddy", "/tmp/wb.jsonl", now, seen);
  assert.equal(records.length, 1);
  assert.equal(records[0].inputTokens, 6000);
  assert.equal(records[0].cacheReadTokens, 24000);
  assert.equal(records[0].thinkingTokens, 250);
  assert.equal(records[0].originalCredit, 1.25);
  assert.equal(records[0].quota?.model, "hy4.1-flash");
  assert.equal(records[0].quota?.usedPercent, 37);

  const snapshot = buildDashboardSnapshot(
    [
      {
        meta: workbuddyAdapter.meta,
        result: {
          source: "workbuddy",
          detected: true,
          scannedPaths: ["/tmp"],
          filesScanned: 1,
          warnings: [],
          records
        }
      }
    ],
    { nowMs: now, rangeDays: 7 }
  );

  assert.equal(snapshot.sources[0].quotas.length, 1);
  assert.equal(snapshot.sources[0].quotas[0].remainingPercent, 63);
  assert.equal(snapshot.sources[0].quotas[0].isExpired, false);
  assert.equal(snapshot.totals.cacheHitRate, 80);
});

test("DoubaoWork parser estimates CJK/ASCII tokens when usage is absent and reads exact when present", () => {
  const now = Date.now();
  const estTrajectory = [
    JSON.stringify({ role: "user", content: "请帮我总结今天的抖音小店运营数据并给出三条优化建议" }),
    JSON.stringify({ role: "assistant", content: "好的，以下为今日核心数据总结与三条可执行优化方案。" })
  ].join("\n");

  const estRecs = parseDoubaoTrajectoryFile(
    estTrajectory,
    "/DoubaoWork/.sessions/999001/agents/a1/system/trajectory.jsonl",
    now
  );
  assert.equal(estRecs.length, 1);
  assert.equal(estRecs[0].precision, "estimated");
  assert.ok(estRecs[0].totalTokens > 10);

  const exactTrajectory = JSON.stringify({
    role: "assistant",
    model: "doubao-seed-1.6",
    timestamp: now,
    usage: { prompt_tokens: 1200, completion_tokens: 300, total_tokens: 1500 }
  });
  const exactRecs = parseDoubaoTrajectoryFile(
    exactTrajectory,
    "/DoubaoWork/.sessions/999002/agents/a1/system/trajectory.jsonl",
    now
  );
  assert.equal(exactRecs.length, 1);
  assert.equal(exactRecs[0].precision, "exact");
  assert.equal(exactRecs[0].totalTokens, 1500);
});

test("Generic JSONL parser handles Qwen/Kimi OpenAI-style logs and BattleReport aggregates cleanly", () => {
  const now = Date.now();
  const qwenLog = JSON.stringify({
    id: "q-1",
    model: "qwen3-coder",
    timestamp: now,
    usage: { prompt_tokens: 5000, completion_tokens: 800, prompt_tokens_details: { cached_tokens: 4000 } }
  });
  const recs = parseGenericUsageJsonl(qwenLog, "qwen-code", "/tmp/qwen/s1.jsonl", now, "qwen3-coder");
  assert.equal(recs.length, 1);
  assert.equal(recs[0].inputTokens, 1000);
  assert.equal(recs[0].cacheReadTokens, 4000);
  assert.equal(recs[0].totalTokens, 5800);

  const report = buildBattleReport(
    [
      {
        meta: workbuddyAdapter.meta,
        result: {
          source: "workbuddy",
          detected: true,
          scannedPaths: [],
          filesScanned: 1,
          warnings: [],
          records: recs.map((r) => ({ ...r, source: "workbuddy" }))
        }
      }
    ],
    { range: "week", nowMs: now }
  );
  assert.equal(report.calls, 1);
  assert.equal(report.activeDays, 1);
  assert.equal(report.streakDays, 1);
  assert.equal(report.cacheHitRate, 80);
});

test("AgentCD global readers parse Codex rollouts, Claude cached quotas, and Antigravity agy /usage JSON", () => {
  const now = Date.now();
  const resetSec = Math.floor((now + 7200_000) / 1000);

  // 1. Codex rollout (both rate_limits and last_token_usage)
  const codexSample = [
    JSON.stringify({ type: "session_meta", payload: { id: "codex-s1", cwd: "D:\\work\\repo" } }),
    JSON.stringify({ type: "turn_context", payload: { model: "gpt-5.4-codex" } }),
    JSON.stringify({
      timestamp: new Date(now).toISOString(),
      ordinal: 10,
      type: "event_msg",
      payload: {
        type: "token_count",
        info: {
          total_token_usage: { total_tokens: 50000 },
          last_token_usage: {
            input_tokens: 20000,
            cached_input_tokens: 18000,
            output_tokens: 500,
            reasoning_output_tokens: 120,
            total_tokens: 20500
          }
        },
        rate_limits: {
          limit_id: "codex",
          primary: { used_percent: 22, window_minutes: 300, resets_at: resetSec },
          secondary: { used_percent: 45, window_minutes: 10080, resets_at: resetSec + 86400 }
        }
      }
    })
  ].join("\n");
  const codexParsed = parseCodexRolloutContent(codexSample, "/tmp/rollout-1.jsonl", now);
  assert.equal(codexParsed.records.length, 1);
  assert.equal(codexParsed.records[0].inputTokens, 2000);
  assert.equal(codexParsed.records[0].cacheReadTokens, 18000);
  assert.equal(codexParsed.quotas.length, 2);
  assert.equal(codexParsed.quotas[0].model, "Codex · 5h");
  assert.equal(codexParsed.quotas[0].usedPercent, 22);

  // 2. Claude Code ~/.claude.json cachedUsageUtilization + project JSONL
  const claudeJson = JSON.stringify({
    oauthAccount: { accountUuid: "acc-1" },
    cachedUsageUtilization: {
      accountUuid: "acc-1",
      fetchedAtMs: now,
      utilization: {
        five_hour: { utilization: 18, resets_at: new Date(now + 3600_000).toISOString() },
        seven_day: { utilization: 40, resets_at: new Date(now + 86400_000).toISOString() },
        limits: [
          {
            kind: "weekly_scoped",
            percent: 25,
            resets_at: new Date(now + 86400_000).toISOString(),
            scope: { model: { display_name: "Sonnet" } }
          }
        ]
      }
    }
  });
  const claudeQuotas = parseClaudeCachedQuota(claudeJson);
  assert.equal(claudeQuotas.length, 3);
  assert.equal(claudeQuotas[0].model, "Claude · 5h");
  assert.equal(claudeQuotas[0].usedPercent, 18);
  assert.equal(claudeQuotas[2].model, "Claude Sonnet · 7d");
  assert.equal(claudeQuotas[2].usedPercent, 25);

  const claudeProj = JSON.stringify({
    timestamp: new Date(now).toISOString(),
    sessionId: "c-1",
    cwd: "D:\\proj\\app",
    message: {
      id: "msg-c1",
      model: "claude-sonnet-4-5",
      usage: { input_tokens: 1200, cache_read_input_tokens: 8000, output_tokens: 300 }
    }
  });
  const claudeRecs = parseClaudeProjectFile(claudeProj, "/tmp/c1.jsonl", now);
  assert.equal(claudeRecs.length, 1);
  assert.equal(claudeRecs[0].totalTokens, 9500);

  // 3. Antigravity agy -p /usage --output-format json
  const agyJson = JSON.stringify({
    status: "SUCCESS",
    command: {
      name: "usage",
      data: {
        groups: [
          {
            name: "Gemini Models",
            buckets: [
              { id: "gemini-5h", window: "5h", remaining_fraction: 0.61, reset_time: new Date(now + 3600_000).toISOString() },
              { id: "gemini-weekly", window: "weekly", remaining_fraction: 0.66, reset_time: new Date(now + 86400_000).toISOString() }
            ]
          }
        ]
      }
    }
  });
  const agyQuotas = parseAntigravityUsageJson(agyJson, now);
  assert.equal(agyQuotas.length, 2);
  assert.equal(agyQuotas[0].model, "Gemini · 5h");
  assert.equal(agyQuotas[0].usedPercent, 39);
});

test("Local HTTP server serves API endpoints and static dashboard", async () => {
  const srv = createDashboardServer({ port: 0 });
  const bound = await srv.listen(0);
  try {
    const healthRes = await fetch(`${bound.url}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);

    const htmlRes = await fetch(`${bound.url}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes("AgentCD-CN"));
  } finally {
    srv.server.close();
  }
});
