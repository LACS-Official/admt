import { useAppStore } from "../stores/appStore";
import { fetch } from "@tauri-apps/plugin-http";
import { logService } from "./logService";
import { createThinkTagFilter } from "../utils/thinkTagFilter";
import {
  DEFAULT_AI_IDLE_TIMEOUT_MS,
  formatAnthropicMessages,
  formatGoogleContents,
} from "../utils/aiAgentLoopUtils";
import {
  normalizeTokenUsage,
  estimateTextTokens,
  estimateMessagesTokens,
  toTokenNumber,
  type TokenUsage,
} from "../utils/tokenUsage";

export { normalizeTokenUsage, estimateTextTokens, estimateMessagesTokens };
export type { TokenUsage };

export interface ChatToolCall {
  id: string;
  name: string;
  arguments: Record<string, any>;
  rawArguments?: string;
}

export interface ChatMessage {
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  name?: string;
  tool_call_id?: string;
  tool_calls?: {
    id: string;
    type: "function";
    function: {
      name: string;
      arguments: string;
    };
  }[];
}

export interface AIResponse {
  content: string;
  /** 推理模型返回的思考过程（reasoning_content / thinking / thought 等） */
  reasoning?: string;
  toolCalls?: ChatToolCall[];
  /** 本轮请求消耗的 Token 用量 */
  usage?: TokenUsage;
  error?: string;
}

export interface ChatStreamParams {
  messages: ChatMessage[];
  tools?: any[];
  signal?: AbortSignal;
  onChunk?: (chunk: string) => void;
  /** 思考过程流式回调（DeepSeek reasoning_content、Anthropic thinking、Gemini thought 等） */
  onReasoning?: (chunk: string) => void;
  onToolCalls?: (calls: ChatToolCall[]) => void;
  /** 流式读取空闲超时（毫秒），超过该时间未收到任何新数据则中止并报错，默认 60s */
  idleTimeoutMs?: number;
}

const sanitizeUrl = (url: string): string => {
  try {
    const urlObj = new URL(url);
    if (urlObj.searchParams.has("key")) {
      urlObj.searchParams.set("key", "******");
    }
    return urlObj.toString();
  } catch (e) {
    return url.replace(/key=[^&]+/g, "key=******");
  }
};

/**
 * 解析并提取 DeepSeek DSML 格式工具调用 (<｜｜DSML｜｜ calls> ... </｜｜DSML｜｜ calls>)
 */
export function parseDsmlToolCalls(content: string): { cleanedContent: string; toolCalls: ChatToolCall[] } {
  if (!content || (!content.includes("DSML") && !content.includes("invoke"))) {
    return { cleanedContent: content, toolCalls: [] };
  }

  const toolCalls: ChatToolCall[] = [];
  const invokeRegex = /<[|｜]{2}DSML[|｜]{2}\s*invoke\s+name=["']([^"']+)["']>([\s\S]*?)<\/[|｜]{2}DSML[|｜]{2}\s*invoke>/g;
  const paramRegex = /<[|｜]{2}DSML[|｜]{2}\s*parameter\s+name=["']([^"']+)["'][^>]*>([\s\S]*?)<\/[|｜]{2}DSML[|｜]{2}\s*parameter>/g;

  let invokeMatch;
  let idx = 0;
  while ((invokeMatch = invokeRegex.exec(content)) !== null) {
    const name = invokeMatch[1];
    const body = invokeMatch[2];
    const args: Record<string, any> = {};

    let paramMatch;
    while ((paramMatch = paramRegex.exec(body)) !== null) {
      const pName = paramMatch[1];
      const pVal = paramMatch[2];
      args[pName] = pVal.trim();
    }

    toolCalls.push({
      id: `call_dsml_${Date.now()}_${idx++}`,
      name,
      arguments: args,
      rawArguments: JSON.stringify(args),
    });
  }

  const cleanedContent = content
    .replace(/<[|｜]{2}DSML[|｜]{2}\s*calls>[\s\S]*?<\/[|｜]{2}DSML[|｜]{2}\s*calls>/g, "")
    .trim();

  return { cleanedContent, toolCalls };
}

class AIService {
  /**
   * SSE 流式对话与原生 Tool Calling 统一管线
   */
  async chatStream({
    messages,
    tools,
    signal,
    onChunk,
    onReasoning,
    onToolCalls,
    idleTimeoutMs: idleTimeoutMsRaw,
  }: ChatStreamParams): Promise<AIResponse> {
    const { config } = useAppStore.getState();
    const aiConfig = config.ai;
    const provider = aiConfig?.provider || "openai";
    const endpoint = aiConfig?.endpoint || "";
    const apiKey = aiConfig?.apiKey || "";
    const model = aiConfig?.model || "";
    let fullUrl = "";

    const idleTimeoutMs = idleTimeoutMsRaw && idleTimeoutMsRaw > 0 ? idleTimeoutMsRaw : DEFAULT_AI_IDLE_TIMEOUT_MS;
    const effectiveController = new AbortController();
    let idleTimedOut = false;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        idleTimedOut = true;
        effectiveController.abort();
      }, idleTimeoutMs);
    };
    const onExternalAbort = () => effectiveController.abort();
    if (signal) {
      if (signal.aborted) effectiveController.abort();
      else signal.addEventListener("abort", onExternalAbort, { once: true });
    }
    resetIdleTimer();

    try {
      if (!apiKey) {
        throw new Error(`请先在设置中配置 ${provider.toUpperCase()} 的 API Key。`);
      }
      if (!model) {
        throw new Error("请先在设置中配置或输入 AI 模型名称。");
      }

      let body: any;
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };

      const isOpenAICompatible = [
        "openai",
        "local",
        "zhipu",
        "deepseek",
        "groq",
        "qwen",
        "siliconflow",
        "nvidia",
      ].includes(provider);

      // 格式化消息为兼容结构
      if (isOpenAICompatible) {
        headers["Authorization"] = `Bearer ${apiKey}`;
        
        // 校验并清洗 Tool Calling 消息序列，确保每一个 assistant.tool_calls 都有对应且合规的 tool 回包
        const formattedMessages: any[] = [];
        for (let i = 0; i < messages.length; i++) {
          const m = messages[i];
          if (m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
            formattedMessages.push({
              role: "assistant",
              content: m.content || "",
              tool_calls: m.tool_calls,
            });

            // 查找该 assistant 之后的所有已响应 tool 消息
            const expectedIds = new Set(m.tool_calls.map((tc: any) => tc.id));
            const foundResponses = new Map<string, any>();

            // 1) 优先扫描紧随其后的 tool 消息
            let j = i + 1;
            while (j < messages.length && messages[j].role === "tool") {
              const tm = messages[j];
              if (tm.tool_call_id && expectedIds.has(tm.tool_call_id)) {
                foundResponses.set(tm.tool_call_id, tm);
              }
              j++;
            }

            // 2) 扫描更靠后的同轮或历史 tool 消息
            for (let k = j; k < messages.length; k++) {
              const km = messages[k];
              if (km.role === "tool" && km.tool_call_id && expectedIds.has(km.tool_call_id) && !foundResponses.has(km.tool_call_id)) {
                foundResponses.set(km.tool_call_id, km);
              }
            }

            // 3) 严格按照 m.tool_calls 的定义顺序，紧随其后输出每一个 tool 响应
            for (const tc of m.tool_calls) {
              const matched = foundResponses.get(tc.id);
              if (matched) {
                formattedMessages.push({
                  role: "tool",
                  tool_call_id: tc.id,
                  content: typeof matched.content === "string" ? matched.content : JSON.stringify(matched.content || {}),
                });
              } else {
                formattedMessages.push({
                  role: "tool",
                  tool_call_id: tc.id,
                  content: JSON.stringify({ message: "未执行此工具调用或已被后续消息跳过" }),
                });
              }
            }

            i = j - 1;
            continue;
          }

          // 孤立未绑定的 tool 消息严禁发送，直接跳过以符合 OpenAI/DeepSeek 严格规范
          if (m.role === "tool") {
            continue;
          }

          formattedMessages.push({
            role: m.role,
            content: m.content,
          });
        }

        body = {
          model,
          messages: formattedMessages,
          temperature: aiConfig?.temperature ?? 1.0,
          stream: true,
          // 请求流式响应在末尾附带 usage，用于对话 Token 消耗统计
          stream_options: { include_usage: true },
        };

        if (/^gpt-5/i.test(body.model)) {
          delete body.temperature;
        } else {
          body.max_tokens = 4096;
        }

        // 原生 Function Calling 工具注册
        if (tools && tools.length > 0) {
          body.tools = tools.map((t: any) => ({
            type: "function",
            function: {
              name: t.name,
              description: t.description,
              parameters: t.inputSchema || t.parameters || { type: "object", properties: {} },
            },
          }));
          body.tool_choice = "auto";
        }
      } else if (provider === "anthropic") {
        headers["x-api-key"] = apiKey;
        headers["anthropic-version"] = "2023-06-01";

        const systemMsg = messages.find((m) => m.role === "system");
        // 正确映射 assistant.tool_calls → tool_use 块、tool 消息 → tool_result 块，
        // 并合并相邻同角色消息以满足 Anthropic 的角色交替约束
        const formatted = formatAnthropicMessages(messages as any);

        body = {
          model,
          messages: formatted,
          max_tokens: 4096,
          stream: true,
        };

        if (systemMsg) {
          body.system = systemMsg.content;
        }

        if (tools && tools.length > 0) {
          body.tools = tools.map((t: any) => ({
            name: t.name,
            description: t.description,
            input_schema: t.inputSchema || t.parameters || { type: "object", properties: {} },
          }));
        }
      } else if (provider === "google") {
        const systemMsg = messages.find((m) => m.role === "system");

        body = {
          contents: formatGoogleContents(messages as any),
          generationConfig: { maxOutputTokens: 4096 },
        };

        if (systemMsg) {
          body.systemInstruction = {
            parts: [{ text: systemMsg.content }],
          };
        }

        if (tools && tools.length > 0) {
          body.tools = [
            {
              functionDeclarations: tools.map((t: any) => ({
                name: t.name,
                description: t.description,
                parameters: t.inputSchema || t.parameters || { type: "object", properties: {} },
              })),
            },
          ];
        }
      }

      const baseUrl = endpoint.endsWith("/") ? endpoint.slice(0, -1) : endpoint;
      if (isOpenAICompatible) {
        fullUrl = `${baseUrl}/chat/completions`;
      } else if (provider === "anthropic") {
        fullUrl = `${baseUrl}/messages`;
      } else if (provider === "google") {
        fullUrl = `${baseUrl}/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${apiKey}`;
      } else {
        fullUrl = baseUrl;
      }

      logService.info("发送 AI 流式请求", "AIService", {
        provider,
        model,
        url: sanitizeUrl(fullUrl),
        messageCount: messages.length,
        hasTools: Boolean(tools && tools.length > 0),
        category: "ai",
      });

      const requestOptions = {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: effectiveController.signal,
        connectTimeout: 30000,
      };

      const doFetch = async (): Promise<Response> => {
        try {
          return await fetch(fullUrl, requestOptions);
        } catch (fetchErr: any) {
          if (
            typeof window !== "undefined" &&
            window.fetch &&
            (fetchErr?.message?.includes("not allowed on the configured scope") ||
              fetchErr?.message?.includes("scope"))
          ) {
            logService.warn("Tauri http 插件权限拦截，已自动回退到原生 Fetch", "AIService", {
              error: fetchErr.message,
              url: sanitizeUrl(fullUrl),
            });
            return await window.fetch(fullUrl, {
              method: "POST",
              headers,
              body: JSON.stringify(body),
              signal: effectiveController.signal,
            });
          }
          throw fetchErr;
        }
      };

      resetIdleTimer();
      let response: Response = await doFetch();

      if (!response.ok) {
        let errorText = await response.text();
        // 部分 OpenAI 兼容服务不认 stream_options；遇到相关 400 时自动去掉后重试，不影响基础对话
        const canRetryWithoutStreamOptions =
          response.status === 400 &&
          isOpenAICompatible &&
          Boolean(body.stream_options) &&
          /stream_options|include_usage/i.test(errorText);
        if (canRetryWithoutStreamOptions) {
          logService.warn("服务端不支持 stream_options，回退为默认流式请求", "AIService", {
            provider,
            url: sanitizeUrl(fullUrl),
          });
          delete body.stream_options;
          requestOptions.body = JSON.stringify(body);
          resetIdleTimer();
          response = await doFetch();
          if (!response.ok) {
            errorText = await response.text();
          }
        }

        if (!response.ok) {
          logService.error("AI 流式请求响应错误", "AIService", {
            status: response.status,
            statusText: response.statusText,
            errorResponse: errorText,
            url: sanitizeUrl(fullUrl),
            provider,
            category: "ai",
          });
          throw new Error(`HTTP ${response.status} (${response.statusText || "Error"}): ${errorText || "请求失败"}`);
        }
      }

      if (!response.body) {
        throw new Error("响应流为空，无法读取流式内容");
      }

      // 读取 SSE 流
      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let fullContent = "";
      let fullReasoning = "";
      let buffer = "";

      // 本轮 Token 用量（按服务商协议分别累积）
      let apiUsage: TokenUsage | undefined;
      let anthropicInputTokens = 0;
      let anthropicOutputTokens = 0;
      let anthropicCachedTokens: number | undefined;

      const appendContent = (text: string) => {
        fullContent += text;
        onChunk?.(text);
      };
      const appendReasoning = (text: string) => {
        fullReasoning += text;
        onReasoning?.(text);
      };
      // 兼容把思考过程直接包裹在 think 标签中的模型输出（Qwen3 / Ollama / vLLM 等）
      const thinkFilter = createThinkTagFilter(appendContent, appendReasoning);

      // 累积 OpenAI 格式的工具调用片段
      const partialToolCalls: Record<number, { id: string; name: string; argumentsStr: string }> = {};
      // Google 流式响应没有 index 字段，多工具调用时按出现顺序分配槽位，避免互相覆盖
      let googleToolCallSeq = 0;

      while (true) {
        if (signal?.aborted) {
          reader.cancel().catch((err) => logService.debug('取消流式读取失败', 'AIService', String(err)));
          break;
        }

        resetIdleTimer();
        const { done, value } = await reader.read();
        if (done) break;
        resetIdleTimer();

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          // 处理 OpenAI 兼容 SSE (data: {...})
          if (isOpenAICompatible) {
            if (!trimmed.startsWith("data:")) continue;
            const dataStr = trimmed.slice(5).trim();
            if (dataStr === "[DONE]") continue;

            try {
              const parsed = JSON.parse(dataStr);
              // 末尾 usage 分片（此时 choices 为空）也要先读取
              const usageChunk = normalizeTokenUsage(parsed.usage);
              if (usageChunk) {
                apiUsage = usageChunk;
              }
              const delta = parsed.choices?.[0]?.delta;
              if (!delta) continue;

              // 思考过程流式抛出（DeepSeek reasoning_content / OpenRouter reasoning 等）
              const reasoningDelta =
                typeof delta.reasoning_content === "string"
                  ? delta.reasoning_content
                  : typeof delta.reasoning === "string"
                    ? delta.reasoning
                    : typeof delta.thinking === "string"
                      ? delta.thinking
                      : "";
              if (reasoningDelta) {
                appendReasoning(reasoningDelta);
              }

              // 文本块流式抛出
              if (delta.content) {
                thinkFilter.push(delta.content);
              }

              // 工具调用流式拼接
              if (delta.tool_calls) {
                for (const tc of delta.tool_calls) {
                  const idx = tc.index ?? 0;
                  if (!partialToolCalls[idx]) {
                    partialToolCalls[idx] = {
                      id: tc.id || `call_${Date.now()}_${idx}`,
                      name: tc.function?.name || "",
                      argumentsStr: tc.function?.arguments || "",
                    };
                  } else {
                    if (tc.id) partialToolCalls[idx].id = tc.id;
                    if (tc.function?.name) partialToolCalls[idx].name += tc.function.name;
                    if (tc.function?.arguments) partialToolCalls[idx].argumentsStr += tc.function.arguments;
                  }
                }
              }
            } catch (e) {
              // 忽略解析中间块异常
            }
          }
          // 处理 Anthropic SSE
          else if (provider === "anthropic") {
            if (!trimmed.startsWith("data:")) continue;
            const dataStr = trimmed.slice(5).trim();
            try {
              const parsed = JSON.parse(dataStr);
              if (parsed.type === "message_start" && parsed.message?.usage) {
                const u = parsed.message.usage;
                // Anthropic 的 input_tokens 不含缓存部分，合计输入需加上缓存读写
                const baseInput = toTokenNumber(u.input_tokens) ?? 0;
                const cacheCreate = toTokenNumber(u.cache_creation_input_tokens) ?? 0;
                const cacheRead = toTokenNumber(u.cache_read_input_tokens) ?? 0;
                anthropicInputTokens = baseInput + cacheCreate + cacheRead;
                anthropicOutputTokens = toTokenNumber(u.output_tokens) ?? anthropicOutputTokens;
                if (cacheRead > 0) anthropicCachedTokens = cacheRead;
              }
              if (parsed.type === "message_delta" && parsed.usage) {
                const out = toTokenNumber(parsed.usage.output_tokens);
                if (out !== undefined) anthropicOutputTokens = out;
                const input = toTokenNumber(parsed.usage.input_tokens);
                if (input !== undefined) anthropicInputTokens = input;
                const cacheRead = toTokenNumber(parsed.usage.cache_read_input_tokens);
                if (cacheRead !== undefined && cacheRead > 0) anthropicCachedTokens = cacheRead;
              }
              if (parsed.type === "content_block_delta" && parsed.delta?.text) {
                appendContent(parsed.delta.text);
              }
              if (parsed.type === "content_block_delta" && parsed.delta?.type === "thinking_delta" && parsed.delta?.thinking) {
                appendReasoning(parsed.delta.thinking);
              }
              if (parsed.type === "content_block_start" && parsed.content_block?.type === "tool_use") {
                const idx = parsed.index ?? 0;
                partialToolCalls[idx] = {
                  id: parsed.content_block.id || `call_${Date.now()}_${idx}`,
                  name: parsed.content_block.name || "",
                  argumentsStr: "",
                };
              }
              if (parsed.type === "content_block_delta" && parsed.delta?.type === "input_json_delta") {
                const idx = parsed.index ?? 0;
                if (partialToolCalls[idx]) {
                  partialToolCalls[idx].argumentsStr += parsed.delta.partial_json || "";
                }
              }
            } catch (e) {
              // ignore JSON parse error for incomplete SSE chunk
            }
          }
          // 处理 Google SSE
          else if (provider === "google") {
            if (!trimmed.startsWith("data:")) continue;
            const dataStr = trimmed.slice(5).trim();
            try {
              const parsed = JSON.parse(dataStr);
              if (parsed.usageMetadata) {
                const usageChunk = normalizeTokenUsage(parsed.usageMetadata);
                if (usageChunk) apiUsage = usageChunk;
              }
              const parts = parsed.candidates?.[0]?.content?.parts;
              if (Array.isArray(parts)) {
                for (const part of parts) {
                  if (part?.text) {
                    if (part.thought) appendReasoning(part.text);
                    else appendContent(part.text);
                  }
                  if (part?.functionCall) {
                    const idx = googleToolCallSeq++;
                    partialToolCalls[idx] = {
                      id: `call_google_${Date.now()}_${idx}`,
                      name: part.functionCall.name || "",
                      argumentsStr: JSON.stringify(part.functionCall.args || {}),
                    };
                  }
                }
              }
            } catch (e) {
              // ignore JSON parse error for incomplete SSE chunk
            }
          }
        }
      }

      // 冲刷思考标签过滤器残留的未闭合文本
      thinkFilter.flush();

      // 处理组装最终工具调用参数
      const toolCalls: ChatToolCall[] = Object.values(partialToolCalls).map((tc) => {
        let parsedArgs = {};
        try {
          parsedArgs = JSON.parse(tc.argumentsStr || "{}");
        } catch {
          parsedArgs = { raw: tc.argumentsStr };
        }
        return {
          id: tc.id,
          name: tc.name,
          arguments: parsedArgs,
          rawArguments: tc.argumentsStr,
        };
      });

      // 核心修复：解析并剥离 DeepSeek DSML 标签中的工具调用
      if (fullContent && (fullContent.includes("DSML") || fullContent.includes("invoke"))) {
        const dsmlResult = parseDsmlToolCalls(fullContent);
        if (dsmlResult.toolCalls.length > 0) {
          toolCalls.push(...dsmlResult.toolCalls);
          fullContent = dsmlResult.cleanedContent;
        }
      }

      if (toolCalls.length > 0) {
        logService.info("AI 触发原生 Tool Calling", "AIService", {
          toolCount: toolCalls.length,
          tools: toolCalls.map((t) => t.name),
          category: "ai",
        });
        onToolCalls?.(toolCalls);
      }

      // 汇总本轮 Token 消耗：优先采用服务商返回的 usage，缺失时按字符估算兜底
      let finalUsage: TokenUsage | undefined = apiUsage;
      if (!finalUsage && provider === "anthropic" && (anthropicInputTokens > 0 || anthropicOutputTokens > 0)) {
        finalUsage = {
          promptTokens: anthropicInputTokens,
          completionTokens: anthropicOutputTokens,
          totalTokens: anthropicInputTokens + anthropicOutputTokens,
          ...(anthropicCachedTokens !== undefined ? { cachedTokens: anthropicCachedTokens } : {}),
        };
      }
      if (!finalUsage && !signal?.aborted && (fullContent || fullReasoning || toolCalls.length > 0)) {
        const estimatedPrompt = estimateMessagesTokens(messages, tools);
        const estimatedCompletion = estimateTextTokens(
          [
            fullContent,
            fullReasoning,
            ...toolCalls.map((tc) => `${tc.name} ${tc.rawArguments ?? JSON.stringify(tc.arguments)}`),
          ].join("\n")
        );
        finalUsage = {
          promptTokens: estimatedPrompt,
          completionTokens: estimatedCompletion,
          totalTokens: estimatedPrompt + estimatedCompletion,
          estimated: true,
        };
      }
      if (finalUsage) {
        logService.debug("本轮 AI Token 消耗", "AIService", {
          provider,
          model,
          ...finalUsage,
          category: "ai",
        });
      }

      return {
        content: fullContent,
        reasoning: fullReasoning.trim() ? fullReasoning : undefined,
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        usage: finalUsage,
      };
    } catch (error: any) {
      if (idleTimedOut) {
        const message = `AI 响应超时（${Math.round(idleTimeoutMs / 1000)} 秒未收到任何新数据），请检查网络连接或服务状态后重试`;
        logService.error("AI 流式请求空闲超时", "AIService", {
          timeoutMs: idleTimeoutMs,
          url: sanitizeUrl(fullUrl),
          provider,
          model,
          category: "ai",
        });
        return { content: "", error: message };
      }
      if (signal?.aborted) {
        logService.info("AI 请求已被用户主动中止", "AIService", { category: "ai" });
        return { content: "", error: "用户已中止生成" };
      }

      logService.error("AI 流式请求发生异常", "AIService", {
        error: error.message,
        stack: error.stack,
        url: sanitizeUrl(fullUrl),
        provider,
        model,
        category: "ai",
      });
      return {
        content: "",
        error: error.message,
      };
    } finally {
      if (idleTimer) clearTimeout(idleTimer);
      if (signal) signal.removeEventListener("abort", onExternalAbort);
    }
  }

  /**
   * 普通非流式对话（向前兼容）
   */
  async chat(messages: ChatMessage[], tools?: any[]): Promise<AIResponse> {
    return this.chatStream({
      messages,
      tools,
    });
  }
}

export const aiService = new AIService();
export default aiService;
