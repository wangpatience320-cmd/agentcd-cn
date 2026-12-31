import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

export function homeDir(): string {
  return process.env.AGENTCD_CN_HOME || os.homedir();
}

export function localAppDataDir(): string {
  if (process.env.AGENTCD_CN_LOCALAPPDATA) return process.env.AGENTCD_CN_LOCALAPPDATA;
  if (process.platform === "win32") {
    return process.env.LOCALAPPDATA || path.join(homeDir(), "AppData", "Local");
  }
  if (process.platform === "darwin") {
    return path.join(homeDir(), "Library", "Application Support");
  }
  return process.env.XDG_CONFIG_HOME || path.join(homeDir(), ".config");
}

export function roamingAppDataDir(): string {
  if (process.env.AGENTCD_CN_APPDATA) return process.env.AGENTCD_CN_APPDATA;
  if (process.platform === "win32") {
    return process.env.APPDATA || path.join(homeDir(), "AppData", "Roaming");
  }
  if (process.platform === "darwin") {
    return path.join(homeDir(), "Library", "Application Support");
  }
  return process.env.XDG_CONFIG_HOME || path.join(homeDir(), ".config");
}

export interface WalkOptions {
  maxDepth?: number;
  maxFiles?: number;
  filter?: (filePath: string, name: string) => boolean;
}

export function walkFiles(rootDir: string, options: WalkOptions = {}): string[] {
  const maxDepth = options.maxDepth ?? 8;
  const maxFiles = options.maxFiles ?? 5000;
  const result: string[] = [];

  if (!fs.existsSync(rootDir)) return result;

  function visit(dir: string, depth: number) {
    if (depth > maxDepth || result.length >= maxFiles) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (result.length >= maxFiles) break;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === ".git") continue;
        visit(fullPath, depth + 1);
      } else if (entry.isFile()) {
        if (!options.filter || options.filter(fullPath, entry.name)) {
          result.push(fullPath);
        }
      }
    }
  }

  visit(rootDir, 0);
  return result;
}

export function readTextMaybeCompressed(filePath: string): { text: string | null; warning?: string } {
  try {
    const buf = fs.readFileSync(filePath);
    if (filePath.endsWith(".zstd") || filePath.endsWith(".zst")) {
      const zstdFn = (zlib as unknown as { zstdDecompressSync?: (b: Buffer) => Buffer }).zstdDecompressSync;
      if (typeof zstdFn !== "function") {
        return {
          text: null,
          warning: "Node.js >= 22.15 (with built-in zstd) is required to read .zstd session logs"
        };
      }
      return { text: zstdFn(buf).toString("utf8") };
    }
    if (filePath.endsWith(".gz")) {
      return { text: zlib.gunzipSync(buf).toString("utf8") };
    }
    return { text: buf.toString("utf8") };
  } catch (err) {
    return {
      text: null,
      warning: `Failed to read ${path.basename(filePath)}: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}

export function safeWorkspaceLabel(rawCwd: string | undefined | null, fallback = "default"): string {
  if (!rawCwd) return fallback;
  const cleaned = rawCwd.replace(/[\\/]+$/, "");
  const parts = cleaned.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || fallback;
}

export function decodeDshFolderName(folderName: string): string {
  // e.g. "--C-Users-11911-Desktop-DS~0020Harness~5DE5~4F5C~533A--"
  const stripped = folderName.replace(/^--/, "").replace(/--$/, "");
  const decoded = stripped.replace(/~([0-9A-Fa-f]{4})/g, (_, hex) => {
    const code = Number.parseInt(hex, 16);
    return Number.isFinite(code) ? String.fromCharCode(code) : "";
  });
  const segments = decoded.split("-").filter(Boolean);
  return segments[segments.length - 1] || decoded || "default";
}

export function toLocalDateString(timestampMs: number): string {
  const d = new Date(timestampMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function parseEpochMs(value: unknown, fallbackMs: number): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 1e12 ? Math.round(value) : Math.round(value * 1000);
  }
  if (typeof value === "string" && value.trim()) {
    const num = Number(value);
    if (Number.isFinite(num) && num > 1e8) {
      return num > 1e12 ? Math.round(num) : Math.round(num * 1000);
    }
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallbackMs;
}
