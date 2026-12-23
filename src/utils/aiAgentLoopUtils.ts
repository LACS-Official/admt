/**
 * 内置 AI Agent 循环的纯函数工具集：
 * - 历史消息清洗 / 补齐 tool 响应 / 截断超长工具输出 / 控制上下文预算
 * - 不同服务商（OpenAI 兼容 / Anthropic / Google）的 tool calling 消息格式化
 * - 工具执行结果到模型可读文本的统一格式化
 * 不依赖 Tauri / DOM，可被单测直接覆盖。
 */

export interface AgentLoopMessage {
  role: "system" | "user" | "assistant" | "tool" | string;
  content: string;
  name?: string;
  tool_call_id?: string;
  tool_calls?: any[];
  [key: string]: any;
}

export interface SanitizeHistoryOptions {
  /** 最多保留的消息条数（默认 20） */
  maxMessages?: number;
  /** 单条工具结果最大字符数（默认 12000） */
  maxToolChars?: number;
  /** 历史消息内容总字符预算（默认 60000） */
  maxTotalChars?: number;
}

export const DEFAULT_AGENT_MAX_MESSAGES = 20;
export const DEFAULT_TOOL_RESULT_MAX_CHARS = 12000;
export const DEFAULT_AGENT_HISTORY_MAX_CHARS = 60000;
export const DEFAULT_AI_IDLE_TIMEOUT_MS = 60000;

/** 工具输出超长时保留头尾并标注截断，避免撑爆上下文窗口 */
export function truncateToolContent(content: string, maxChars = DEFAULT_TOOL_RESULT_MAX_CHARS): string {
  const text = typeof content === "string" ? content : String(content ?? "");
  if (maxChars <= 0 || text.length <= maxChars) return text;
  const headLen = Math.max(1, Math.floor(maxChars * 0.7));
  const tailLen = Math.max(0, maxChars - headLen);
  const head = text.slice(0, headLen);
  const tail = tailLen > 0 ? text.slice(text.length - tailLen) : "";
  const omitted = text.length - head.length - tail.length;
  return `${head}\n\n…[工具输出过长已截断，省略 ${omitted} 字符，原始长度 ${text.length} 字符]…\n\n${tail}`;
}

/** 工具结果到模型消息 content 的统一格式：成功/失败都带明确状态，避免失败被误读为成功 */
export function formatToolResultContent(
  success: boolean,
  result?: any,
  error?: string
): string {
  if (!success) {
    return JSON.stringify({
      success: false,
      error: error || "工具执行失败（未返回具体原因）",
    });
  }
  if (typeof result === "string") return result;
  if (result === null || result === undefined) {
    return JSON.stringify({ success: true, message: "执行完成，无返回值" });
  }
  return JSON.stringify(result);
}

/** 解析 assistant 的原生 tool_calls（兼容 {function:{name,arguments}} 与 {name, arguments}） */
export function normalizeToolCallList(toolCalls: any[] | undefined): Array<{
  id: string;
  name: string;
  arguments: Record<string, any>;
  rawArguments: string;
}> {
  if (!Array.isArray(toolCalls)) return [];
  return toolCalls.map((tc, idx) => {
    const rawName = tc?.function?.name || tc?.name || "tool";
    let rawArgs = tc?.function?.arguments;
    if (rawArgs === undefined || rawArgs === null) rawArgs = tc?.arguments ?? {};
    let argsObj: Record<string, any> = {};
    let rawStr = "";
    if (typeof rawArgs === "string") {
      rawStr = rawArgs;
      try {
        const parsed = JSON.parse(rawArgs || "{}");
        argsObj = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : { value: parsed };
      } catch {
        argsObj = { raw: rawArgs };
      }
    } else if (rawArgs && typeof rawArgs === "object") {
      argsObj = rawArgs as Record<string, any>;
      rawStr = JSON.stringify(rawArgs);
    } else {
      rawStr = "{}";
    }
    return {
      id: tc?.id || `call_${idx}`,
      name: rawName,
      arguments: argsObj,
      rawArguments: rawStr,
    };
  });
}

/**
 * 清洗送往模型的历史消息：
 * 1. 每个 assistant.tool_calls 后按顺序补齐对应 tool 响应（缺失时插入占位），重复 tool 响应只保留最新一条；
 * 2. 丢弃孤立 tool 消息；
 * 3. 截断超长工具输出；
 * 4. 按「消息条数 + 总字符预算」从最新消息向前裁剪，不拆散 assistant(tool_calls)+tool 组。
 */
export function sanitizeAgentHistory<T extends AgentLoopMessage>(
  messages: T[],
  options: SanitizeHistoryOptions = {}
): T[] {
  const maxMessages = options.maxMessages ?? DEFAULT_AGENT_MAX_MESSAGES;
  const maxToolChars = options.maxToolChars ?? DEFAULT_TOOL_RESULT_MAX_CHARS;
  const maxTotalChars = options.maxTotalChars ?? DEFAULT_AGENT_HISTORY_MAX_CHARS;

  // 1) 建立 tool_call_id -> 最新一条 tool 消息的索引（支持重试后同一 id 覆盖旧结果）
  const latestToolByCallId = new Map<string, T>();
  for (const msg of messages) {
    if (msg.role === "tool" && msg.tool_call_id) {
      latestToolByCallId.set(msg.tool_call_id, msg);
    }
  }

  const canonical: T[] = [];
  for (const msg of messages) {
    if (msg.role === "tool") continue; // tool 消息统一由所属 assistant 展开
    if (msg.role === "assistant" && Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
      const calls = normalizeToolCallList(msg.tool_calls);
      canonical.push({
        ...msg,
        tool_calls: calls.map((c) => ({
          id: c.id,
          type: "function",
          function: { name: c.name, arguments: c.rawArguments || JSON.stringify(c.arguments) },
        })),
      });
      for (const call of calls) {
        const matched = latestToolByCallId.get(call.id);
        if (matched) {
          canonical.push({
            ...matched,
            content: truncateToolContent(matched.content, maxToolChars),
          });
        } else {
          canonical.push({
            role: "tool",
            tool_call_id: call.id,
            content: JSON.stringify({ success: false, skipped: true, message: "未执行此工具调用或已被跳过" }),
          } as unknown as T);
        }
      }
      continue;
    }
    canonical.push(msg);
  }

  // 2) 按「assistant + 其 tool 响应」为整体分组，从最新向前按预算裁剪
  type Unit = { messages: T[]; chars: number };
  const units: Unit[] = [];
  for (let i = 0; i < canonical.length; i++) {
    const msg = canonical[i];
    const group: T[] = [msg];
    if (msg.role === "assistant" && Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
      while (i + 1 < canonical.length && canonical[i + 1].role === "tool") {
        i++;
        group.push(canonical[i]);
      }
    }
    const chars = group.reduce((sum, m) => sum + (typeof m.content === "string" ? m.content.length : 0), 0);
    units.push({ messages: group, chars });
  }

  const picked: T[][] = [];
  let totalChars = 0;
  let totalCount = 0;
  for (let u = units.length - 1; u >= 0; u--) {
    const unit = units[u];
    const groupLen = unit.messages.length;
    if (groupLen === 0) continue;
    // 至少保留最近一组消息
    if (picked.length > 0) {
      if (totalCount + groupLen > maxMessages) break;
      if (totalChars + unit.chars > maxTotalChars) break;
    }
    picked.push(unit.messages);
    totalChars += unit.chars;
    totalCount += groupLen;
  }

  const result = picked.reverse().flat();
  // 兜底：裁掉可能出现的开头孤立的 tool 消息
  while (result.length > 0 && result[0].role === "tool") {
    result.shift();
  }
  return result;
}

function safeJsonArgs(content: string): Record<string, any> {
  try {
    const parsed = JSON.parse(content);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    return { result: parsed };
  } catch {
    return { result: content };
  }
}

/** Anthropic Messages API：把 assistant.tool_calls 转成 tool_use 块，tool 消息转成 tool_result 块，并合并相邻同角色消息 */
export function formatAnthropicMessages(messages: AgentLoopMessage[]): any[] {
  const out: any[] = [];
  const push = (role: "user" | "assistant", blocks: any[]) => {
    if (blocks.length === 0) return;
    const last = out[out.length - 1];
    if (last && last.role === role && Array.isArray(last.content)) {
      last.content.push(...blocks);
      return;
    }
    out.push({ role, content: blocks });
  };

  for (const m of messages) {
    if (m.role === "system") continue;
    if (m.role === "assistant") {
      const blocks: any[] = [];
      if (m.content && m.content.trim()) blocks.push({ type: "text", text: m.content });
      for (const call of normalizeToolCallList(m.tool_calls)) {
        blocks.push({ type: "tool_use", id: call.id, name: call.name, input: call.arguments });
      }
      if (blocks.length === 0) blocks.push({ type: "text", text: m.content || "" });
      push("assistant", blocks);
    } else if (m.role === "tool") {
      push("user", [
        {
          type: "tool_result",
          tool_use_id: m.tool_call_id || "tool_result",
          content: m.content,
        },
      ]);
    } else {
      push("user", [{ type: "text", text: m.content || "" }]);
    }
  }
  return out;
}

/** Google Gemini generateContent API：正确映射 model.functionCall 与 user.functionResponse */
export function formatGoogleContents(messages: AgentLoopMessage[]): any[] {
  // 建立 tool_call_id -> 工具名映射，供 functionResponse.name 使用
  const nameByCallId = new Map<string, string>();
  for (const m of messages) {
    for (const call of normalizeToolCallList(m.tool_calls)) {
      nameByCallId.set(call.id, call.name);
    }
  }

  const contents: any[] = [];
  const push = (role: "user" | "model", parts: any[]) => {
    if (parts.length === 0) return;
    const last = contents[contents.length - 1];
    if (last && last.role === role) {
      last.parts.push(...parts);
      return;
    }
    contents.push({ role, parts });
  };

  for (const m of messages) {
    if (m.role === "system") continue;
    if (m.role === "assistant") {
      const parts: any[] = [];
      if (m.content && m.content.trim()) parts.push({ text: m.content });
      for (const call of normalizeToolCallList(m.tool_calls)) {
        parts.push({ functionCall: { name: call.name, args: call.arguments } });
      }
      if (parts.length === 0) parts.push({ text: m.content || "" });
      push("model", parts);
    } else if (m.role === "tool") {
      const toolName = m.name || (m.tool_call_id ? nameByCallId.get(m.tool_call_id) : undefined) || "tool";
      push("user", [
        {
          functionResponse: {
            name: toolName,
            response: safeJsonArgs(m.content),
          },
        },
      ]);
    } else {
      push("user", [{ text: m.content || "" }]);
    }
  }
  return contents;
}
