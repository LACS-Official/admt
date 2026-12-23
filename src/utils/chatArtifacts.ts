import type { Message } from "../stores/aiChatStore";

const ARTIFACT_EXT =
  "img|bin|zip|tgz|tar\\.gz|tar|gz|apk|md|txt|html?|json|log|png|jpe?g|webp|sh|bat|ps1|csv|xml|prop|lua|py|ofp|ops|kdz|ftf";

const WIN_PATH_RE = new RegExp(
  `[A-Za-z]:\\\\(?:[^\\\\/:*?"<>|\\r\\n]+\\\\)*[^\\\\/:*?"<>|\\r\\n]+\\.(?:${ARTIFACT_EXT})`,
  "gi"
);

const POSIX_PATH_RE = new RegExp(
  `/(?:[^\\s"'<>|/:\\r\\n]+/)+[^\\s"'<>|/:\\r\\n]+\\.(?:${ARTIFACT_EXT})`,
  "gi"
);

function collectStrings(value: unknown, out: string[], depth = 0): void {
  if (value == null || depth > 8) return;
  if (typeof value === "string") {
    if (value.length <= 400_000) out.push(value);
    return;
  }
  if (typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out, depth + 1);
    return;
  }
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    // 跳过图片 base64 等大块数据，避免误匹配与性能浪费
    if (/base64|dataurl/i.test(key)) continue;
    collectStrings(val, out, depth + 1);
  }
}

/**
 * 从单个对话的消息中提取该对话生成/引用的产物路径。
 * 覆盖工具返回对象里的 imagePath / outputPath / path 等字段，以及工具/助手文本中的路径。
 */
export function extractArtifactPathsFromMessages(
  messages: Pick<Message, "role" | "content" | "toolResult">[]
): string[] {
  const chunks: string[] = [];
  for (const msg of messages) {
    if (msg.toolResult !== undefined && msg.toolResult !== null) {
      collectStrings(msg.toolResult, chunks);
    }
    if ((msg.role === "tool" || msg.role === "assistant") && msg.content) {
      // 工具消息的 content 是 JSON.stringify 结果，Windows 反斜杠会变成双反斜杠
      chunks.push(msg.content.replace(/\\\\/g, "\\"));
      chunks.push(msg.content);
    }
  }

  const result: string[] = [];
  const seen = new Set<string>();
  for (const chunk of chunks) {
    for (const regex of [WIN_PATH_RE, POSIX_PATH_RE]) {
      regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(chunk)) !== null) {
        const rawPath = match[0].trim().replace(/[),.;:]+$/, "");
        if (!rawPath) continue;
        const lower = rawPath.toLowerCase();
        if (lower.includes("node_modules")) continue;
        if (lower.includes("admt/.workbuddy") || lower.includes("admt\\.workbuddy")) continue;
        if (lower.startsWith("/dev/") || lower.startsWith("/proc/") || lower.startsWith("/sys/")) continue;
        if (/\.(exe|dll|so|dylib)$/i.test(rawPath)) continue;
        if (seen.has(lower)) continue;
        seen.add(lower);
        result.push(rawPath);
        if (result.length >= 40) return result;
      }
    }
  }
  return result;
}
