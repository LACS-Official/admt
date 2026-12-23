/**
 * 将 AI 对话中的工具调用过程（assistant.tool_calls 与 tool 结果）聚合成可折叠的记录组，
 * 并挂载到紧随其后的最终回复消息上方；没有最终回复时以首个工具调用消息为宿主独立展示。
 */

export interface ToolCallLike {
  id: string;
  type?: string;
  name?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
  [key: string]: any;
}

export interface ToolRunMessageLike {
  id: string;
  role: string;
  content?: string;
  tool_call_id?: string;
  tool_calls?: ToolCallLike[];
  toolName?: string;
  toolResult?: any;
  reasoning?: string;
  [key: string]: any;
}

export interface ToolRunEntry<M> {
  toolCall: ToolCallLike;
  result?: M;
}

export interface ToolRunGroup<M> {
  /** 稳定分组 key（基于首条 assistant 工具调用消息） */
  id: string;
  /** 挂载该工具记录组的气泡消息 id */
  hostMsgId: string;
  entries: ToolRunEntry<M>[];
  /** 被折叠收纳的中间 assistant 文本（如「我先查一下…」） */
  transitionalTexts: string[];
  /** 被折叠收纳的中间 assistant 思考过程（合并展示在思考面板中） */
  reasoningTexts: string[];
  /** 是否为没有最终回复时的独立记录组 */
  standalone: boolean;
}

export interface ToolRunPlan<M> {
  /** host 消息 id → 该消息上方展示的工具记录组 */
  runByHostId: Record<string, ToolRunGroup<M>>;
  /** 已并入工具记录组、无需单独渲染的消息 id */
  skipIds: Set<string>;
}

interface PendingRun<M> {
  id: string;
  assistantMsgs: M[];
  entries: ToolRunEntry<M>[];
  boundToolMsgs: M[];
}

/** 获取工具调用名称（兼容 function.name 与直接 name 字段） */
export function getToolCallName(toolCall: ToolCallLike | undefined | null): string {
  if (!toolCall) return "tool";
  return toolCall.function?.name || toolCall.name || "tool";
}

export function buildToolRunPlan<M extends ToolRunMessageLike>(messages: M[]): ToolRunPlan<M> {
  const plan: ToolRunPlan<M> = { runByHostId: {}, skipIds: new Set() };
  let pending: PendingRun<M> | null = null;

  const flush = (host?: M) => {
    if (!pending) return;
    const hostMsgId = host ? host.id : (pending.assistantMsgs[0]?.id ?? "");
    const group: ToolRunGroup<M> = {
      id: pending.id,
      hostMsgId,
      entries: pending.entries,
      transitionalTexts: [],
      reasoningTexts: [],
      standalone: !host,
    };

    for (const toolMsg of pending.boundToolMsgs) {
      plan.skipIds.add(toolMsg.id);
    }

    if (host) {
      for (const assistantMsg of pending.assistantMsgs) {
        plan.skipIds.add(assistantMsg.id);
        if (assistantMsg.content && assistantMsg.content.trim()) {
          group.transitionalTexts.push(assistantMsg.content);
        }
        if (assistantMsg.reasoning && assistantMsg.reasoning.trim()) {
          group.reasoningTexts.push(assistantMsg.reasoning);
        }
      }
    } else {
      // 独立展示时保留首条工具调用消息作为宿主气泡，其余中间消息折叠进记录组
      for (const assistantMsg of pending.assistantMsgs) {
        if (assistantMsg.id === hostMsgId) continue;
        plan.skipIds.add(assistantMsg.id);
        if (assistantMsg.content && assistantMsg.content.trim()) {
          group.transitionalTexts.push(assistantMsg.content);
        }
        if (assistantMsg.reasoning && assistantMsg.reasoning.trim()) {
          group.reasoningTexts.push(assistantMsg.reasoning);
        }
      }
    }

    if (hostMsgId) {
      plan.runByHostId[hostMsgId] = group;
    }
    pending = null;
  };

  for (const msg of messages) {
    if (msg.role === "assistant" && msg.tool_calls && msg.tool_calls.length > 0) {
      if (!pending) {
        pending = {
          id: `toolrun-${msg.id}`,
          assistantMsgs: [],
          entries: [],
          boundToolMsgs: [],
        };
      }
      pending.assistantMsgs.push(msg);
      for (const toolCall of msg.tool_calls) {
        pending.entries.push({ toolCall });
      }
      continue;
    }

    if (msg.role === "tool") {
      // 找不到归属（孤儿工具结果）时保持原样独立渲染
      if (!pending) continue;
      // 同一 tool_call_id 的重试结果覆盖旧结果（旧消息也一并折叠进工具组）
      const sameCall = msg.tool_call_id
        ? pending.entries.find((e) => e.toolCall.id === msg.tool_call_id)
        : undefined;
      const entry = sameCall ?? pending.entries.find((e) => !e.result);
      if (!entry) continue;
      entry.result = msg;
      pending.boundToolMsgs.push(msg);
      continue;
    }

    if (msg.role === "assistant") {
      if (msg.content && msg.content.trim()) {
        // 有文本的 assistant 回复作为工具记录组的宿主，工具记录展示在回复上方
        flush(msg);
      }
      continue;
    }

    // 其他角色（user / system）出现时，先收束当前工具组为独立记录组
    flush();
  }

  flush();
  return plan;
}
