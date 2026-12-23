/**
 * AI 模型目录相关的纯函数：能力推断、发布方解析、显示名与可见性作用域。
 * 不依赖 Tauri / DOM，供模型目录服务、模型列表弹窗与单元测试共用。
 */

export type AIModelCapability = "text" | "image" | "embedding" | "audio" | "video" | "rerank";

export type AIModelStatus = "unknown" | "available" | "invalid";

export interface AIModelInfo {
  id: string;
  /** 展示名：优先接口提供的显示名，否则去掉发布方前缀 */
  name: string;
  /** 分组用的发布方（模型 ID 前缀 / owned_by / 提供商兜底） */
  publisher: string;
  capabilities: AIModelCapability[];
  status: AIModelStatus;
  /** 状态检测失败或未确定时的说明（不含密钥） */
  statusDetail?: string;
  contextWindow?: number;
}

/** 能力展示与筛选的固定顺序 */
export const MODEL_CAPABILITY_ORDER: AIModelCapability[] = [
  "text",
  "image",
  "embedding",
  "audio",
  "video",
  "rerank",
];

export const MODEL_CAPABILITY_LABELS: Record<AIModelCapability, string> = {
  text: "文本",
  image: "图片",
  embedding: "嵌入",
  audio: "音频",
  video: "视频",
  rerank: "重排",
};

export const AI_PROVIDER_LABELS: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  local: "本地模型",
  zhipu: "智谱 AI",
  deepseek: "DeepSeek",
  groq: "Groq",
  qwen: "通义千问",
  siliconflow: "硅基流动",
  nvidia: "NVIDIA",
};

export function getProviderLabel(provider: string): string {
  return AI_PROVIDER_LABELS[provider] || provider;
}

/** 从模型 ID 取展示名：有发布方前缀时去掉前缀，其余保持原样 */
export function getModelDisplayName(id: string): string {
  const slash = id.indexOf("/");
  if (slash > 0 && slash < id.length - 1) {
    return id.slice(slash + 1);
  }
  return id;
}

/** 从模型 ID 取发布方：优先第一个路径段，交给调用方决定是否回退 owned_by */
export function getModelPublisherFromId(id: string): string | undefined {
  const slash = id.indexOf("/");
  if (slash > 0) {
    return id.slice(0, slash);
  }
  return undefined;
}

export interface RawModelCapabilityMeta {
  supportedGenerationMethods?: unknown;
  capabilities?: unknown;
  architecture?: unknown;
  type?: unknown;
  task?: unknown;
  model_type?: unknown;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function addCapabilityToken(set: Set<AIModelCapability>, rawToken: string): void {
  const token = rawToken.trim().toLowerCase();
  if (!token) return;

  if (/rerank/.test(token)) {
    set.add("rerank");
    return;
  }
  if (/embed/.test(token)) {
    set.add("embedding");
    return;
  }
  if (/text[-_ ]?to[-_ ]?image|image[-_ ]?(gen|generation)|text2image|t2i/.test(token)) {
    set.add("image");
    return;
  }
  if (/text[-_ ]?to[-_ ]?video|video[-_ ]?(gen|generation)|text2video|t2v/.test(token)) {
    set.add("video");
    return;
  }
  if (/text[-_ ]?to[-_ ]?audio|audio[-_ ]?(gen|generation)|tts|speech|audio|transcri|asr/.test(token)) {
    set.add("audio");
    return;
  }
  if (/chat|completion|text|llm|instruct|reasoning|generatecontent/.test(token)) {
    set.add("text");
    return;
  }
  if (/vision|multimodal/.test(token)) {
    set.add("image");
    set.add("text");
    return;
  }
  if (/image/.test(token)) {
    set.add("image");
    return;
  }
  if (/video/.test(token)) {
    set.add("video");
    return;
  }
}

function addExplicitCapabilities(set: Set<AIModelCapability>, meta: RawModelCapabilityMeta): void {
  // Google: supportedGenerationMethods
  for (const method of toStringArray(meta.supportedGenerationMethods)) {
    const lower = method.toLowerCase();
    if (lower.includes("embed")) {
      set.add("embedding");
    } else if (lower.includes("generatevideo") || lower.includes("predictlongrunning")) {
      set.add("video");
    } else if (lower.includes("generateimage")) {
      set.add("image");
    } else if (lower.includes("generatecontent") || lower.includes("streamgeneratecontent") || lower.includes("counttokens")) {
      set.add("text");
    }
  }

  // 显式 capabilities 字段：数组或布尔键对象
  if (Array.isArray(meta.capabilities)) {
    for (const item of meta.capabilities) {
      if (typeof item === "string") addCapabilityToken(set, item);
    }
  } else if (meta.capabilities && typeof meta.capabilities === "object") {
    for (const [key, value] of Object.entries(meta.capabilities as Record<string, unknown>)) {
      if (value !== true) continue;
      const lowerKey = key.toLowerCase();
      if (/^(function_calling|tool_calling|tools|json_mode|json_schema|structured_output|reasoning|chat|completion|text)$/.test(lowerKey)) {
        set.add("text");
      } else {
        addCapabilityToken(set, key);
      }
    }
  }

  // OpenRouter 风格 architecture.input_modalities / output_modalities
  if (meta.architecture && typeof meta.architecture === "object") {
    const arch = meta.architecture as Record<string, unknown>;
    const inputs = toStringArray(arch.input_modalities).map((item) => item.toLowerCase());
    const outputs = toStringArray(arch.output_modalities).map((item) => item.toLowerCase());
    for (const item of inputs) {
      if (item.includes("image")) set.add("image");
      if (item.includes("audio")) set.add("audio");
      if (item.includes("video")) set.add("video");
      // 仅输入文本不代表具备对话能力（例如文生图模型的文本提示词）
    }
    for (const item of outputs) {
      if (item.includes("text")) set.add("text");
      if (item.includes("image")) set.add("image");
      if (item.includes("audio")) set.add("audio");
      if (item.includes("video")) set.add("video");
    }
  }

  // type / task / model_type 字段
  for (const field of [meta.type, meta.task, meta.model_type]) {
    if (typeof field === "string") addCapabilityToken(set, field);
  }
}

function orderCapabilities(set: Set<AIModelCapability>): AIModelCapability[] {
  return MODEL_CAPABILITY_ORDER.filter((cap) => set.has(cap));
}

/**
 * 推断模型能力：
 * 1. 先读接口元数据（Google methods / capabilities / architecture / type 等）；
 * 2. 再按模型 ID 关键词补齐（名称无法表达的能力只能按名称推断，UI 会注明来源）。
 * 嵌入与重排模型按 ID 直接归类，避免 gemini-embedding 被当成对话模型。
 */
export function inferModelCapabilities(id: string, meta: RawModelCapabilityMeta = {}): AIModelCapability[] {
  const caps = new Set<AIModelCapability>();
  addExplicitCapabilities(caps, meta);

  const lower = id.toLowerCase();

  if (/rerank/.test(lower)) {
    return ["rerank"];
  }

  const hasEmbeddingName =
    /embed/.test(lower) ||
    /(?:^|[/_.-])(bge|m3e|gte|e5|jina-embeddings?|nomic-embed|snowflake-arctic-embed|paraphrase-multilingual)(?:[/_.-]|$)/.test(lower);
  if (hasEmbeddingName) {
    return ["embedding"];
  }

  const hasImageGen =
    /(?:^|[/_.-])(dall-?e|stable-?diffusion|sdxl|sd3(?:\.\d+)?|sd-xl|flux|imagen|midjourney|kolors|wanx|seedream|seededit|recraft|ideogram|kandinsky|playground-v|grok-2-image|gpt-image|nano-banana|qwen-image|z-image|text2image|text-to-image)(?:[/_.-]|$)/.test(lower);
  const hasVideo =
    /(?:^|[/_.-])(sora|veo\d*|video|cogvideo|hunyuan-video|wan2(?:\.\d+)?|kling|runway|pika|luma|seedance|vidu|hailuo|mochi|ltx-video|text-to-video|t2v)(?:[/_.-]|$)/.test(lower);
  const hasAudio =
    /(?:^|[/_.-])(whisper|tts|speech|audio|voice|transcribe|asr|sensevoice|cosyvoice|music|parakeet|canary|wav2vec|bark|fish-speech|minimax-speech|omni)(?:[/_.-]|$)/.test(lower);
  const isOmniAudio = /omni|audio-preview|realtime|qwen2?[-.]?audio|gpt-4o-audio/.test(lower);
  const hasVision =
    /(?:^|[/_.-])(gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|chatgpt-4o|claude-3|claude-sonnet|claude-opus|claude-haiku|gemini|gemma-3|qwen.*-vl|qvq|llava|pixtral|internvl|minicpm-v|glm-4v|glm-4\.1v|llama-3\.2.*vision|llama-4|kimi-vl|vision|multimodal|molmo|paligemma|phi-3.*vision|phi-4.*multimodal)(?:[/_.-]|$)/.test(lower);

  if (hasImageGen) caps.add("image");
  if (hasVideo) caps.add("video");
  if (hasAudio) caps.add("audio");
  if (hasVision) {
    caps.add("image");
    caps.add("text");
  }
  if (hasAudio && isOmniAudio) {
    caps.add("text");
  }

  if (caps.size === 0) {
    caps.add("text");
  }

  return orderCapabilities(caps);
}

/** 隐藏模型按「提供商 + 接口地址」隔离，避免切换服务商时串用 */
export function getModelVisibilityScope(provider: string, endpoint: string): string {
  const normalized = (endpoint || "").trim().replace(/\/+$/, "").toLowerCase();
  return `${provider}|${normalized}`;
}

/** 脱敏接口地址：去掉 query 与 userinfo，避免日志泄露 key */
export function sanitizeEndpointForLog(endpoint: string): string {
  const trimmed = (endpoint || "").trim();
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    const schemeAndHost = `${url.protocol}//${url.host}${url.pathname}`;
    return schemeAndHost.replace(/\/+$/, "");
  } catch {
    return trimmed.split("?")[0];
  }
}
