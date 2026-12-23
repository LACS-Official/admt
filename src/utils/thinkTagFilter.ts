/**
 * 流式解析将思考内容包裹在 <think> 标签中的模型输出（如 Qwen3 / 本地 Ollama / vLLM 网关），
 * 将标签内的文本分流到 onThink，标签外的正文分流到 onContent。
 */

const OPEN_TAG = String.fromCharCode(60) + "think" + String.fromCharCode(62);
const CLOSE_TAG = String.fromCharCode(60) + "/think" + String.fromCharCode(62);

function longestHoldback(buffer: string, tag: string): number {
  const max = Math.min(buffer.length, tag.length - 1);
  for (let k = max; k > 0; k--) {
    if (buffer.endsWith(tag.slice(0, k))) return k;
  }
  return 0;
}

export interface ThinkTagFilter {
  push: (chunk: string) => void;
  flush: () => void;
}

export function createThinkTagFilter(
  onContent: (text: string) => void,
  onThink: (text: string) => void
): ThinkTagFilter {
  let buffer = "";
  let inThink = false;

  return {
    push(chunk: string) {
      if (!chunk) return;
      buffer += chunk;

      while (buffer.length > 0) {
        if (!inThink) {
          const start = buffer.indexOf(OPEN_TAG);
          if (start === -1) {
            const hold = longestHoldback(buffer, OPEN_TAG);
            const emit = buffer.slice(0, buffer.length - hold);
            if (emit) onContent(emit);
            buffer = buffer.slice(buffer.length - hold);
            return;
          }
          if (start > 0) onContent(buffer.slice(0, start));
          buffer = buffer.slice(start + OPEN_TAG.length);
          inThink = true;
        } else {
          const end = buffer.indexOf(CLOSE_TAG);
          if (end === -1) {
            const hold = longestHoldback(buffer, CLOSE_TAG);
            const emit = buffer.slice(0, buffer.length - hold);
            if (emit) onThink(emit);
            buffer = buffer.slice(buffer.length - hold);
            return;
          }
          if (end > 0) onThink(buffer.slice(0, end));
          buffer = buffer.slice(end + CLOSE_TAG.length);
          inThink = false;
        }
      }
    },
    flush() {
      if (!buffer) return;
      if (inThink) onThink(buffer);
      else onContent(buffer);
      buffer = "";
    },
  };
}
