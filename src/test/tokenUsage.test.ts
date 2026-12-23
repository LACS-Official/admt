import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  normalizeTokenUsage,
  estimateTextTokens,
  estimateMessagesTokens,
  sumTokenUsages,
} from "../utils/tokenUsage";

const ROOT = process.cwd();
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf-8");

describe("Token 用量归一化", () => {
  it("解析 OpenAI 兼容 usage 及缓存命中", () => {
    expect(
      normalizeTokenUsage({
        prompt_tokens: 1200,
        completion_tokens: 300,
        total_tokens: 1500,
        prompt_tokens_details: { cached_tokens: 800 },
      })
    ).toEqual({
      promptTokens: 1200,
      completionTokens: 300,
      totalTokens: 1500,
      cachedTokens: 800,
    });
  });

  it("兼容 DeepSeek 缓存字段且无 total 时自动求和", () => {
    const u = normalizeTokenUsage({ prompt_tokens: 500, completion_tokens: 42, prompt_cache_hit_tokens: 128 });
    expect(u).toEqual({
      promptTokens: 500,
      completionTokens: 42,
      totalTokens: 542,
      cachedTokens: 128,
    });
  });

  it("解析 Gemini usageMetadata（含思考 Tokens）", () => {
    const u = normalizeTokenUsage({
      promptTokenCount: 100,
      candidatesTokenCount: 20,
      thoughtsTokenCount: 30,
      totalTokenCount: 150,
    });
    expect(u).toEqual({ promptTokens: 100, completionTokens: 50, totalTokens: 150 });
  });

  it("解析 Anthropic 风格 input/output tokens", () => {
    expect(normalizeTokenUsage({ input_tokens: 60, output_tokens: 15, cache_read_input_tokens: 10 })).toEqual({
      promptTokens: 60,
      completionTokens: 15,
      totalTokens: 75,
      cachedTokens: 10,
    });
  });

  it("无有效字段时返回 undefined", () => {
    expect(normalizeTokenUsage(null)).toBeUndefined();
    expect(normalizeTokenUsage({})).toBeUndefined();
    expect(normalizeTokenUsage({ total_tokens: "abc" })).toBeUndefined();
  });
});

describe("Token 兜底估算", () => {
  it("中文按字估算、英文按 4 字符估算", () => {
    expect(estimateTextTokens("")).toBe(0);
    expect(estimateTextTokens("你好世界")).toBe(4);
    expect(estimateTextTokens("abcdefgh")).toBe(2);
  });

  it("估算请求消息时计入工具定义与工具调用参数", () => {
    const base = estimateMessagesTokens([{ content: "hi" }]);
    const withTools = estimateMessagesTokens(
      [{ content: "hi", tool_calls: [{ id: "1", function: { name: "adb", arguments: "{}" } }] }],
      [{ name: "adb", description: "执行 adb 命令" }]
    );
    expect(base).toBeGreaterThan(0);
    expect(withTools).toBeGreaterThan(base);
  });
});

describe("会话 Token 累计统计", () => {
  it("累加多轮消息并标记估算", () => {
    const total = sumTokenUsages([
      { promptTokens: 100, completionTokens: 20, totalTokens: 120 },
      undefined,
      { promptTokens: 200, completionTokens: 30, totalTokens: 230, cachedTokens: 50, estimated: true },
    ]);
    expect(total).toEqual({
      hasUsage: true,
      promptTokens: 300,
      completionTokens: 50,
      totalTokens: 350,
      cachedTokens: 50,
      calls: 2,
      estimated: true,
    });
  });

  it("totalTokens 缺失时按输入+输出兜底", () => {
    const total = sumTokenUsages([{ promptTokens: 10, completionTokens: 5, totalTokens: 0 }]);
    expect(total.totalTokens).toBe(15);
  });
});

describe("Token 统计管线契约", () => {
  const aiService = read("src/services/aiService.ts");
  const panel = read("src/components/Console/AIChatPanel.tsx");

  it("OpenAI 兼容请求开启 stream_options.include_usage，且不支持时自动重试", () => {
    expect(aiService).toMatch(/stream_options:\s*\{\s*include_usage:\s*true\s*\}/);
    expect(aiService).toMatch(/delete body\.stream_options/);
  });

  it("流式解析覆盖 OpenAI / Anthropic / Google 的 usage 字段", () => {
    expect(aiService).toMatch(/normalizeTokenUsage\(parsed\.usage\)/);
    expect(aiService).toMatch(/parsed\.type === "message_start"[\s\S]{0,200}message\.usage/);
    expect(aiService).toMatch(/parsed\.usageMetadata/);
    expect(aiService).toMatch(/usage:\s*finalUsage/);
  });

  it("对话面板将每轮 usage 写入消息，并在右侧边栏展示 Token 消耗", () => {
    expect(panel).toMatch(/sumTokenUsages\(messages\.map\(\(msg\) => msg\.usage\)\)/);
    expect(panel).toMatch(/<span>Token 消耗<\/span>/);
    expect(panel).toMatch(/className=\{styles\.aiSidebar\}[\s\S]*className=\{styles\.tokenCard\}/);
    expect(panel).not.toMatch(/对话左下角：本会话累计消耗/);
    expect(panel).toMatch(/usage:\s*response\.usage/);
    expect(panel).toMatch(/usage:\s*finalSummaryRes\.usage/);
  });
});
