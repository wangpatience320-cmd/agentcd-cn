import { runCli } from "../cli/index.js";
import { EMBEDDED_TRAY_SCRIPT, EMBEDDED_WEB_ASSETS } from "./embedded-assets.generated.js";

const decodedAssets: Record<string, { contentType: string; body: Buffer }> = {};
for (const [key, item] of Object.entries(EMBEDDED_WEB_ASSETS)) {
  decodedAssets[key] = {
    contentType: item.contentType,
    body: Buffer.from(item.base64, "base64")
  };
}

runCli(process.argv.slice(2), {
  isStandaloneExe: true,
  embeddedAssets: decodedAssets,
  embeddedTrayScript: EMBEDDED_TRAY_SCRIPT
}).catch((err) => {
  console.error("[AgentCD-CN] 启动失败:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
