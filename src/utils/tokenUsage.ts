export interface TokenUsage {
  /** 本轮发送给模型的输入 Tokens（prompt / input） */
  promptTokens: number;
  /** 本轮模型生成的输出 Tokens（completion / output） */
  completionTokens: number;
  /** 本轮合计 Tokens */
  totalTokens: number;
  /** 缓存命中的输入 Tokens（服务商返回时才有） */
  cachedTokens?: number;
  /** 服务商未返回 usage 时，按字符数估算的近似值 */
  estimated?: boolean;
}

export interface TokenUsageMessageLike {
  content?: string | null;
  tool_calls?: any;
  name?: string;
}

export const toTokenNumber = (value: any): number | undefined => {
  const num = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : undefined;
};

/**
 * 归一化不同服务商的 usage 结构（OpenAI / Anthropic / Gemini / DeepSeek 等）
 */
export function normalizeTokenUsage(raw: any): TokenUsage | undefined {
  if (!raw || typeof raw !== "object") return undefined;

  const promptTokens =
    toTokenNumber(raw.prompt_tokens) ??
    toTokenNumber(raw.input_tokens) ??
    toTokenNumber(raw.promptTokens) ??
    toTokenNumber(raw.promptTokenCount);
  const rawCompletion =
    toTokenNumber(raw.completion_tokens) ??
    toTokenNumber(raw.output_tokens) ??
    toTokenNumber(raw.completionTokens) ??
    toTokenNumber(raw.candidatesTokenCount);
  const reportedTotal =
    toTokenNumber(raw.total_tokens) ??
    toTokenNumber(raw.totalTokens) ??
    toTokenNumber(raw.totalTokenCount);

  if (promptTokens === undefined && rawCompletion === undefined && reportedTotal === undefined) {
    return undefined;
  }

  const prompt = promptTokens ?? 0;
  let completion = rawCompletion;
  if (completion !== undefined && reportedTotal !== undefined && reportedTotal > prompt + completion) {
    // 例如 Gemini 的思考 Tokens 计入 totalTokenCount 但不计入 candidatesTokenCount
    completion = reportedTotal - prompt;
  }
  if (completion === undefined) {
    completion = Math.max(0, (reportedTotal ?? 0) - prompt);
  }
  const total = reportedTotal ?? prompt + completion;

  const cachedTokens =
    toTokenNumber(raw.prompt_tokens_details?.cached_tokens) ??
    toTokenNumber(raw.cached_tokens) ??
    toTokenNumber(raw.prompt_cache_hit_tokens) ??
    toTokenNumber(raw.cache_read_input_tokens);

  return {
    promptTokens: prompt,
    completionTokens: completion,
    totalTokens: total,
    ...(cachedTokens !== undefined ? { cachedTokens } : {}),
  };
}

/**
 * 粗略估算文本的 Token 数（CJK 约 1 字 1 Token，其余约 4 字符 1 Token），仅用于服务商未返回 usage 时的兜底显示
 */
export function estimateTextTokens(text: string): number {
  if (!text) return 0;
  const cjkMatches = text.match(/[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff]/g);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const otherCount = Math.max(0, text.length - cjkCount);
  return Math.max(1, Math.ceil(cjkCount + otherCount / 4));
}

export function estimateMessagesTokens(messages: TokenUsageMessageLike[], tools?: any[]): number {
  let total = 0;
  for (const m of messages) {
    total += 4;
    total += estimateTextTokens(m.content || "");
    if (m.tool_calls) total += estimateTextTokens(JSON.stringify(m.tool_calls));
    if (m.name) total += estimateTextTokens(m.name);
  }
  if (tools && tools.length > 0) {
    total += estimateTextTokens(JSON.stringify(tools));
  }
  return total;
}

/**
 * 汇总一组消息/响应的 Token 消耗，用于对话左下角等处的会话级统计
 */
export function sumTokenUsages(usages: Array<TokenUsage | undefined | null>) {
  const totals = {
    hasUsage: false,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    cachedTokens: 0,
    calls: 0,
    estimated: false,
  };
  for (const usage of usages) {
    if (!usage) continue;
    totals.hasUsage = true;
    totals.calls += 1;
    totals.promptTokens += usage.promptTokens || 0;
    totals.completionTokens += usage.completionTokens || 0;
    totals.totalTokens +=
      usage.totalTokens || (usage.promptTokens || 0) + (usage.completionTokens || 0);
    totals.cachedTokens += usage.cachedTokens || 0;
    if (usage.estimated) totals.estimated = true;
  }
  return totals;
}
