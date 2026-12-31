import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getConfigPath, UsageScanner } from "../core/scanner.js";
import type { ReportRange, SourceId } from "../core/types.js";

const __dirname =
  typeof import.meta !== "undefined" && import.meta.url
    ? path.dirname(fileURLToPath(import.meta.url))
    : process.cwd();

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2"
};

export interface EmbeddedAsset {
  contentType: string;
  body: Buffer;
}

export interface ServerOptions {
  port?: number;
  host?: string;
  scanner?: UsageScanner;
  webDistDir?: string;
  embeddedAssets?: Record<string, EmbeddedAsset>;
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

export function createDashboardServer(options: ServerOptions = {}) {
  const host = options.host ?? "127.0.0.1";
  const scanner = options.scanner ?? new UsageScanner(5_000);
  const webDistDir =
    options.webDistDir ??
    path.resolve(__dirname, "..", "web");

  const sseClients = new Set<http.ServerResponse>();

  const server = http.createServer((req, res) => {
    const method = req.method ?? "GET";
    const urlObj = new URL(req.url ?? "/", `http://${host}`);
    const pathname = urlObj.pathname;

    // Strict localhost CORS for Vite dev mode only
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (pathname === "/api/health" && method === "GET") {
      return sendJson(res, 200, { ok: true, configPath: getConfigPath() });
    }

    if (pathname === "/api/snapshot" && method === "GET") {
      const daysParam = Number(urlObj.searchParams.get("days") ?? 30);
      const days = Number.isFinite(daysParam) ? Math.max(1, Math.min(365, daysParam)) : 30;
      const force = urlObj.searchParams.get("force") === "1";
      const sourceParam = urlObj.searchParams.get("sources");
      const sources = sourceParam
        ? (sourceParam
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean) as SourceId[])
        : undefined;

      const snapshot = scanner.getDashboard({ force, rangeDays: days, sources });
      return sendJson(res, 200, snapshot);
    }

    if (pathname === "/api/report" && method === "GET") {
      const rawRange = urlObj.searchParams.get("range") ?? "week";
      const range: ReportRange =
        rawRange === "day" || rawRange === "week" || rawRange === "month" || rawRange === "all"
          ? rawRange
          : "week";
      const rawSource = urlObj.searchParams.get("source") ?? "all";
      const sourceFilter = rawSource === "all" ? "all" : (rawSource as SourceId);
      const report = scanner.getBattleReport({ range, sourceFilter });
      return sendJson(res, 200, report);
    }

    if (pathname === "/api/refresh" && (method === "POST" || method === "GET")) {
      const daysParam = Number(urlObj.searchParams.get("days") ?? 30);
      const snapshot = scanner.getDashboard({ force: true, rangeDays: Number.isFinite(daysParam) ? daysParam : 30 });
      for (const client of sseClients) {
        try {
          client.write(`event: update\ndata: ${JSON.stringify({ generatedAtMs: snapshot.generatedAtMs })}\n\n`);
        } catch {
          sseClients.delete(client);
        }
      }
      return sendJson(res, 200, snapshot);
    }

    if (pathname === "/api/events" && method === "GET") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive"
      });
      res.write(`event: ready\ndata: ${JSON.stringify({ ok: true })}\n\n`);
      sseClients.add(res);
      req.on("close", () => {
        sseClients.delete(res);
      });
      return;
    }

    // Static web frontend serving
    if (method !== "GET" && method !== "HEAD") {
      res.writeHead(405);
      res.end("Method Not Allowed");
      return;
    }

    const safeRel = path.normalize(pathname === "/" ? "/index.html" : pathname).replace(/^(\.\.[/\\])+/, "");
    const normalizedKey = safeRel.replace(/\\/g, "/");

    // Serve from in-memory embedded assets when running as standalone single-file executable
    if (options.embeddedAssets) {
      const asset =
        options.embeddedAssets[normalizedKey] ??
        options.embeddedAssets[normalizedKey.startsWith("/") ? normalizedKey : `/${normalizedKey}`] ??
        options.embeddedAssets["/index.html"];
      if (asset) {
        res.writeHead(200, { "Content-Type": asset.contentType });
        res.end(asset.body);
        return;
      }
    }

    let filePath = path.join(webDistDir, safeRel);
    if (!filePath.startsWith(webDistDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(webDistDir, "index.html");
    }

    if (!fs.existsSync(filePath)) {
      res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Web dashboard bundle not built yet. Run `npm run build` first.");
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream" });
    fs.createReadStream(filePath).pipe(res);
  });

  // Periodic background pulse every 20s so open browser tabs stay fresh
  const pulseTimer = setInterval(() => {
    if (sseClients.size === 0) return;
    const payload = JSON.stringify({ ts: Date.now() });
    for (const client of sseClients) {
      try {
        client.write(`event: pulse\ndata: ${payload}\n\n`);
      } catch {
        sseClients.delete(client);
      }
    }
  }, 20_000);
  pulseTimer.unref();

  server.on("close", () => clearInterval(pulseTimer));

  return {
    server,
    listen(port = options.port ?? 3721): Promise<{ host: string; port: number; url: string }> {
      return new Promise((resolve, reject) => {
        const tryListen = (p: number, attemptsLeft: number) => {
          server.once("error", (err: NodeJS.ErrnoException) => {
            if (err.code === "EADDRINUSE" && attemptsLeft > 0) {
              tryListen(p + 1, attemptsLeft - 1);
            } else {
              reject(err);
            }
          });
          server.listen(p, host, () => {
            const addr = server.address();
            const boundPort = typeof addr === "object" && addr ? addr.port : p;
            resolve({ host, port: boundPort, url: `http://${host}:${boundPort}` });
          });
        };
        tryListen(port, 10);
      });
    }
  };
}
