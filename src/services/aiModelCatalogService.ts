/**
 * AI 模型目录服务：拉取服务商可用模型、按最小请求探测模型状态、读写隐藏模型记录。
 * 唯一入口：AISettingsPanel 与 AIModelListDialog 均通过本服务访问模型目录。
 */
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import type { AIConfig } from "../types/app";
import {
  AIModelInfo,
  AIModelStatus,
  getModelDisplayName,
  getModelPublisherFromId,
  getProviderLabel,
  inferModelCapabilities,
  sanitizeEndpointForLog,
} from "../utils/aiModelUtils";
import logService from "./logService";

export interface ModelCatalogCredentials {
  provider: AIConfig["provider"];
  endpoint: string;
  apiKey: string;
}

export interface ModelProbeResult {
  status: AIModelStatus;
  detail?: string;
  /** 鉴权失败，批量检测应中止后续请求 */
  authFailed?: boolean;
  /** 触发限流，批量检测应中止后续请求 */
  rateLimited?: boolean;
}

const FETCH_TIMEOUT_MS = 20000;
const PROBE_TIMEOUT_MS = 15000;
const HIDDEN_MODELS_STORAGE_KEY = "admt.ai.hiddenModels.v1";

const STATIC_ANTHROPIC_MODELS = [
  "claude-3-5-sonnet-20240620",
  "claude-3-haiku-20240307",
  "claude-3-opus-20240229",
];

function trimBase(endpoint: string | undefined): string {
  return (endpoint || "").trim().replace(/\/+$/, "");
}

/** 校验接口地址为绝对 http(s) URL，避免相对地址被 WebView 解析到 http://tauri.localhost/ */
function endpointError(base: string): string | null {
  if (!base) return "请先填写接口地址";
  if (!/^https?:\/\//i.test(base)) return "接口地址需以 http:// 或 https:// 开头";
  return null;
}

function toErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err.trim()) return err.trim();
  try {
    return JSON.stringify(err);
  } catch {
    return "未知错误";
  }
}

function toPositiveNumber(value: unknown): number | undefined {
  const num = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(num) && num > 0 ? num : undefined;
}

function extractApiErrorMessage(bodyText: string, fallback: string): string {
  const cleaned = (bodyText || "").trim();
  if (!cleaned) return fallback;
  try {
    const parsed = JSON.parse(cleaned);
    const candidate =
      parsed?.error?.message ??
      (typeof parsed?.error === "string" ? parsed.error : undefined) ??
      parsed?.message ??
      parsed?.detail ??
      parsed?.title ??
      parsed?.msg ??
      parsed?.error_msg;
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim().slice(0, 300);
    }
    if (Array.isArray(candidate) && candidate.length > 0) {
      const first = candidate[0];
      if (typeof first === "string") return first.slice(0, 300);
      if (first && typeof first === "object" && typeof (first as any).message === "string") {
        return String((first as any).message).slice(0, 300);
      }
    }
  } catch {
    // 非 JSON 响应，按纯文本截断
  }
  return cleaned.replace(/\s+/g, " ").slice(0, 300) || fallback;
}

function formatHttpError(res: Response, bodyText: string): string {
  const detail = extractApiErrorMessage(bodyText, "");
  if (detail) return `HTTP ${res.status}: ${detail}`;
  return `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ""}`;
}

async function modelFetch(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const options: RequestInit = { ...init, signal: controller.signal };

  try {
    try {
      return await tauriFetch(url, options);
    } catch (httpErr) {
      const message = toErrorMessage(httpErr);
      if (
        typeof window !== "undefined" &&
        typeof window.fetch === "function" &&
        /not allowed on the configured scope|scope/i.test(message)
      ) {
        logService.warn("Tauri http 插件权限拦截，已回退至原生 fetch", "AIModelCatalog", {
          error: message,
          url: sanitizeEndpointForLog(url),
        });
        return await window.fetch(url, options);
      }
      throw httpErr;
    }
  } catch (err) {
    if (timedOut) {
      throw new Error(`请求超时（${Math.round(timeoutMs / 1000)} 秒）`);
    }
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("请求已取消");
    }
    throw new Error(toErrorMessage(err));
  } finally {
    clearTimeout(timer);
  }
}

function openAIHeaders(apiKey: string): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  return headers;
}

function anthropicHeaders(apiKey: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
    "anthropic-dangerous-direct-browser-access": "true",
  };
}

function staticAnthropicModels(): AIModelInfo[] {
  return STATIC_ANTHROPIC_MODELS.map((id) => ({
    id,
    name: id,
    publisher: "Anthropic",
    capabilities: inferModelCapabilities(id),
    status: "unknown",
  }));
}

async function fetchGoogleModels(base: string, apiKey: string): Promise<AIModelInfo[]> {
  const url = `${base}/v1beta/models?key=${encodeURIComponent(apiKey)}`;
  const res = await modelFetch(url, { method: "GET", headers: { "Content-Type": "application/json" } }, FETCH_TIMEOUT_MS);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(formatHttpError(res, text));
  }
  const payload: any = await res.json().catch(() => null);
  const rawList: any[] = Array.isArray(payload?.models) ? payload.models : [];
  const map = new Map<string, AIModelInfo>();

  for (const raw of rawList) {
    const rawName = typeof raw?.name === "string" ? raw.name : "";
    const id = rawName.replace(/^models\//, "").trim();
    if (!id || map.has(id)) continue;
    const displayName =
      typeof raw?.displayName === "string" && raw.displayName.trim() ? raw.displayName.trim() : undefined;
    const capabilities = inferModelCapabilities(id, {
      supportedGenerationMethods: raw?.supportedGenerationMethods,
    });
    const contextWindow = toPositiveNumber(raw?.inputTokenLimit);
    const model: AIModelInfo = {
      id,
      name: displayName || getModelDisplayName(id),
      publisher: "Google",
      capabilities,
      status: "unknown",
    };
    if (contextWindow) model.contextWindow = contextWindow;
    map.set(id, model);
  }

  return Array.from(map.values());
}

async function fetchOpenAICompatibleModels(
  base: string,
  apiKey: string,
  provider: AIConfig["provider"],
): Promise<AIModelInfo[]> {
  const url = `${base}/models`;
  const res = await modelFetch(url, { method: "GET", headers: openAIHeaders(apiKey) }, FETCH_TIMEOUT_MS);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(formatHttpError(res, text));
  }
  const payload: any = await res.json().catch(() => null);
  const items: any[] = Array.isArray(payload?.data)
    ? payload.data
    : Array.isArray(payload?.models)
      ? payload.models
      : Array.isArray(payload)
        ? payload
        : [];
  const providerLabel = getProviderLabel(provider);
  const map = new Map<string, AIModelInfo>();

  for (const raw of items) {
    if (!raw) continue;
    const isStringItem = typeof raw === "string";
    const rawId = isStringItem
      ? raw
      : typeof raw?.id === "string"
        ? raw.id
        : typeof raw?.name === "string"
          ? raw.name
          : "";
    const id = rawId.replace(/^models\//, "").trim();
    if (!id || map.has(id)) continue;

    const displayName = !isStringItem && raw
      ? (typeof raw.display_name === "string" && raw.display_name.trim()) ||
        (typeof raw.displayName === "string" && raw.displayName.trim()) ||
        undefined
      : undefined;
    const ownedBy =
      !isStringItem && raw && typeof raw.owned_by === "string" && raw.owned_by.trim()
        ? raw.owned_by.trim()
        : undefined;
    const publisher = getModelPublisherFromId(id) || ownedBy || providerLabel;
    const capabilities = inferModelCapabilities(id, {
      capabilities: raw?.capabilities,
      architecture: raw?.architecture,
      type: raw?.type,
      task: raw?.task,
      model_type: raw?.model_type,
    });
    const contextWindow = toPositiveNumber(
      raw?.context_length ?? raw?.context_window ?? raw?.max_context_length ?? raw?.max_model_len,
    );
    const model: AIModelInfo = {
      id,
      name: displayName || getModelDisplayName(id),
      publisher,
      capabilities,
      status: "unknown",
    };
    if (contextWindow) model.contextWindow = contextWindow;
    map.set(id, model);
  }

  return Array.from(map.values());
}

async function fetchAnthropicModels(base: string, apiKey: string): Promise<AIModelInfo[]> {
  let res: Response;
  try {
    res = await modelFetch(
      `${base}/models?limit=1000`,
      { method: "GET", headers: anthropicHeaders(apiKey) },
      FETCH_TIMEOUT_MS,
    );
  } catch (err) {
    logService.warn("Anthropic 模型列表接口不可用，使用内置推荐列表", "AIModelCatalog", {
      reason: toErrorMessage(err),
      endpoint: sanitizeEndpointForLog(base),
      category: "network",
    });
    return staticAnthropicModels();
  }

  if (res.ok) {
    const payload: any = await res.json().catch(() => null);
    const items: any[] = Array.isArray(payload?.data) ? payload.data : [];
    const map = new Map<string, AIModelInfo>();
    for (const raw of items) {
      const id = typeof raw?.id === "string" ? raw.id.trim() : "";
      if (!id || map.has(id)) continue;
      const displayName =
        typeof raw?.display_name === "string" && raw.display_name.trim() ? raw.display_name.trim() : undefined;
      map.set(id, {
        id,
        name: displayName || getModelDisplayName(id),
        publisher: "Anthropic",
        capabilities: inferModelCapabilities(id),
        status: "unknown",
      });
    }
    if (map.size > 0) return Array.from(map.values());
  }

  if (res.status === 401 || res.status === 403) {
    const text = await res.text().catch(() => "");
    throw new Error(formatHttpError(res, text));
  }

  const fallbackText = await res.text().catch(() => "");
  logService.warn("Anthropic 模型列表接口不可用，使用内置推荐列表", "AIModelCatalog", {
    status: res.status,
    detail: extractApiErrorMessage(fallbackText, "").slice(0, 200),
    endpoint: sanitizeEndpointForLog(base),
    category: "network",
  });
  return staticAnthropicModels();
}

/** 拉取服务商可用模型列表；失败时抛出可展示的错误并记录日志 */
export async function fetchProviderModels(creds: ModelCatalogCredentials): Promise<AIModelInfo[]> {
  const provider = creds.provider;
  const apiKey = (creds.apiKey || "").trim();
  const base = trimBase(creds.endpoint);
  if (provider !== "local" && !apiKey) {
    throw new Error("请先填写 API Key");
  }
  const baseErr = endpointError(base);
  if (baseErr) {
    throw new Error(baseErr);
  }
  const startedAt = Date.now();
  logService.info(`获取模型列表: ${provider}`, "AIModelCatalog", {
    endpoint: sanitizeEndpointForLog(base),
    category: "network",
  });

  try {
    let models: AIModelInfo[];
    if (provider === "anthropic") {
      models = await fetchAnthropicModels(base, apiKey);
    } else if (provider === "google") {
      models = await fetchGoogleModels(base, apiKey);
    } else {
      models = await fetchOpenAICompatibleModels(base, apiKey, provider);
    }

    if (models.length === 0) {
      throw new Error("接口返回的模型列表为空");
    }

    models.sort((a, b) => a.id.localeCompare(b.id));
    logService.info(`模型列表获取成功: ${provider}`, "AIModelCatalog", {
      count: models.length,
      durationMs: Date.now() - startedAt,
      category: "network",
    });
    return models;
  } catch (err) {
    const message = toErrorMessage(err);
    logService.error(`获取模型列表失败: ${provider}`, "AIModelCatalog", {
      error: message,
      endpoint: sanitizeEndpointForLog(base),
      durationMs: Date.now() - startedAt,
      category: "network",
    });
    throw new Error(message);
  }
}

async function probeRequest(
  url: string,
  init: RequestInit,
): Promise<{ response?: Response; error?: string }> {
  try {
    const response = await modelFetch(url, init, PROBE_TIMEOUT_MS);
    return { response };
  } catch (err) {
    return { error: toErrorMessage(err) };
  }
}

async function classifyProbeResponse(
  res: Response,
  kind: "chat" | "embedding" | "rerank",
): Promise<ModelProbeResult> {
  if (res.ok) {
    return { status: "available" };
  }
  const status = res.status;
  const bodyText = await res.text().catch(() => "");
  const detail = extractApiErrorMessage(bodyText, `HTTP ${status}`);

  if (status === 401 || status === 403) {
    return { status: "unknown", detail, authFailed: true };
  }
  if (status === 429) {
    return { status: "unknown", detail, rateLimited: true };
  }
  if (status === 404 || status === 410) {
    if (status === 410) {
      return { status: "invalid", detail: detail || "模型已停止服务（HTTP 410）" };
    }
    if (kind === "rerank") {
      const lower = `${detail} ${bodyText}`.toLowerCase();
      if (/cannot post|route|not found/.test(lower) && !/model/.test(lower)) {
        return { status: "unknown", detail: "接口不支持重排探测" };
      }
    }
    return { status: "invalid", detail };
  }
  if (status === 400 || status === 422) {
    const looksLikeMissingModel =
      /not found|does not exist|no such model|unknown model|invalid model|unsupported model|model[_\s-]?not[_\s-]?found|unsupported_model/i.test(
        `${detail} ${bodyText}`,
      ) ||
      (/\bmodel\b/i.test(detail) && /not found|does not exist|not support|invalid|unknown|unsupported|unavailable/i.test(detail));
    if (looksLikeMissingModel) {
      return { status: "invalid", detail };
    }
    return { status: "unknown", detail };
  }
  return { status: "unknown", detail };
}

async function probeChat(creds: ModelCatalogCredentials, model: AIModelInfo): Promise<ModelProbeResult> {
  const base = trimBase(creds.endpoint);
  const apiKey = (creds.apiKey || "").trim();

  if (creds.provider === "google") {
    const url = `${base}/v1beta/models/${encodeURIComponent(model.id)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const { response, error } = await probeRequest(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: "hi" }] }],
        generationConfig: { maxOutputTokens: 8 },
      }),
    });
    if (!response) return { status: "unknown", detail: error || "请求失败" };
    return classifyProbeResponse(response, "chat");
  }

  if (creds.provider === "anthropic") {
    const { response, error } = await probeRequest(`${base}/messages`, {
      method: "POST",
      headers: anthropicHeaders(apiKey),
      body: JSON.stringify({
        model: model.id,
        max_tokens: 1,
        messages: [{ role: "user", content: "hi" }],
      }),
    });
    if (!response) return { status: "unknown", detail: error || "请求失败" };
    return classifyProbeResponse(response, "chat");
  }

  const { response, error } = await probeRequest(`${base}/chat/completions`, {
    method: "POST",
    headers: openAIHeaders(apiKey),
    body: JSON.stringify({
      model: model.id,
      max_tokens: 1,
      messages: [{ role: "user", content: "hi" }],
    }),
  });
  if (!response) return { status: "unknown", detail: error || "请求失败" };
  return classifyProbeResponse(response, "chat");
}

async function probeEmbedding(creds: ModelCatalogCredentials, model: AIModelInfo): Promise<ModelProbeResult> {
  const base = trimBase(creds.endpoint);
  const apiKey = (creds.apiKey || "").trim();

  if (creds.provider === "google") {
    const url = `${base}/v1beta/models/${encodeURIComponent(model.id)}:embedContent?key=${encodeURIComponent(apiKey)}`;
    const { response, error } = await probeRequest(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: { parts: [{ text: "ping" }] } }),
    });
    if (!response) return { status: "unknown", detail: error || "请求失败" };
    return classifyProbeResponse(response, "embedding");
  }

  if (creds.provider === "anthropic") {
    return { status: "unknown", detail: "Anthropic 不支持嵌入模型探测" };
  }

  const { response, error } = await probeRequest(`${base}/embeddings`, {
    method: "POST",
    headers: openAIHeaders(apiKey),
    body: JSON.stringify({ model: model.id, input: ["ping"] }),
  });
  if (!response) return { status: "unknown", detail: error || "请求失败" };
  return classifyProbeResponse(response, "embedding");
}

async function probeRerank(creds: ModelCatalogCredentials, model: AIModelInfo): Promise<ModelProbeResult> {
  if (creds.provider === "google" || creds.provider === "anthropic") {
    return { status: "unknown", detail: "该提供商不支持重排模型探测" };
  }
  const base = trimBase(creds.endpoint);
  const apiKey = (creds.apiKey || "").trim();
  const { response, error } = await probeRequest(`${base}/rerank`, {
    method: "POST",
    headers: openAIHeaders(apiKey),
    body: JSON.stringify({
      model: model.id,
      query: "ping",
      documents: ["ping"],
      top_n: 1,
    }),
  });
  if (!response) return { status: "unknown", detail: error || "请求失败" };
  return classifyProbeResponse(response, "rerank");
}

/** 生成类模型（仅图片/音频/视频）不做实际生成，只查详情接口确认存在性 */
async function probeModelExistence(creds: ModelCatalogCredentials, model: AIModelInfo): Promise<ModelProbeResult> {
  const base = trimBase(creds.endpoint);
  const apiKey = (creds.apiKey || "").trim();
  let url: string;
  let headers: Record<string, string>;

  if (creds.provider === "google") {
    url = `${base}/v1beta/models/${encodeURIComponent(model.id)}?key=${encodeURIComponent(apiKey)}`;
    headers = { "Content-Type": "application/json" };
  } else if (creds.provider === "anthropic") {
    url = `${base}/models/${encodeURIComponent(model.id)}`;
    headers = anthropicHeaders(apiKey);
  } else {
    url = `${base}/models/${encodeURIComponent(model.id)}`;
    headers = openAIHeaders(apiKey);
  }

  const { response, error } = await probeRequest(url, { method: "GET", headers });
  if (!response) return { status: "unknown", detail: error || "请求失败" };
  if (response.ok) return { status: "available" };

  const status = response.status;
  const bodyText = await response.text().catch(() => "");
  const detail = extractApiErrorMessage(bodyText, `HTTP ${status}`);
  if (status === 401 || status === 403) {
    return { status: "unknown", detail, authFailed: true };
  }
  if (status === 429) {
    return { status: "unknown", detail, rateLimited: true };
  }
  if (status === 404) {
    // 非 Google 的 /models/{id} 很多网关并未实现，404 不能断言模型失效
    if (creds.provider === "google") return { status: "invalid", detail };
    return { status: "unknown", detail: "详情接口不可用，未自动检测" };
  }
  if (status === 410) {
    return { status: "invalid", detail: detail || "模型已停止服务（HTTP 410）" };
  }
  return { status: "unknown", detail };
}

/** 探测单个模型状态：文本走最小对话请求，嵌入/重排走各自接口，生成类只查详情 */
export async function probeModel(
  creds: ModelCatalogCredentials,
  model: AIModelInfo,
): Promise<ModelProbeResult> {
  const apiKey = (creds.apiKey || "").trim();
  if (creds.provider !== "local" && !apiKey) {
    return { status: "unknown", detail: "缺少 API Key" };
  }
  const base = trimBase(creds.endpoint);
  const baseErr = endpointError(base);
  if (baseErr) {
    return { status: "unknown", detail: base ? baseErr : "缺少接口地址" };
  }

  try {
    if (model.capabilities.includes("text")) return await probeChat(creds, model);
    if (model.capabilities.includes("embedding")) return await probeEmbedding(creds, model);
    if (model.capabilities.includes("rerank")) return await probeRerank(creds, model);
    return await probeModelExistence(creds, model);
  } catch (err) {
    const detail = toErrorMessage(err);
    logService.warn("模型状态探测异常", "AIModelCatalog", {
      provider: creds.provider,
      model: model.id,
      error: detail,
      category: "network",
    });
    return { status: "unknown", detail };
  }
}

export function loadHiddenModelIds(scope: string): string[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(HIDDEN_MODELS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
    const entry = (parsed as Record<string, unknown>)[scope];
    if (!Array.isArray(entry)) return [];
    return entry.filter((item): item is string => typeof item === "string");
  } catch (err) {
    logService.warn("读取隐藏模型记录失败", "AIModelCatalog", {
      error: toErrorMessage(err),
      scope,
    });
    return [];
  }
}

export function saveHiddenModelIds(scope: string, ids: string[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    const raw = localStorage.getItem(HIDDEN_MODELS_STORAGE_KEY);
    let parsed: Record<string, string[]> = {};
    if (raw) {
      try {
        const existing: unknown = JSON.parse(raw);
        if (existing && typeof existing === "object" && !Array.isArray(existing)) {
          parsed = existing as Record<string, string[]>;
        }
      } catch {
        parsed = {};
      }
    }
    if (ids.length === 0) {
      delete parsed[scope];
    } else {
      parsed[scope] = Array.from(new Set(ids));
    }
    if (Object.keys(parsed).length === 0) {
      localStorage.removeItem(HIDDEN_MODELS_STORAGE_KEY);
    } else {
      localStorage.setItem(HIDDEN_MODELS_STORAGE_KEY, JSON.stringify(parsed));
    }
  } catch (err) {
    logService.warn("保存隐藏模型记录失败", "AIModelCatalog", {
      error: toErrorMessage(err),
      scope,
      count: ids.length,
    });
  }
}
