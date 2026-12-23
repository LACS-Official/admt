import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildToolRunPlan, getToolCallName, type ToolRunMessageLike } from "../utils/chatToolRunUtils";

function user(id: string): ToolRunMessageLike {
  return { id, role: "user", content: "查设备" };
}

function assistantToolCalls(id: string, calls: Array<{ id: string; name: string; args?: string }>, content = ""): ToolRunMessageLike {
  return {
    id,
    role: "assistant",
    content,
    tool_calls: calls.map((c) => ({
      id: c.id,
      type: "function",
      function: { name: c.name, arguments: c.args ?? "{}" },
    })),
  };
}

function toolResult(id: string, callId: string, toolName: string): ToolRunMessageLike {
  return {
    id,
    role: "tool",
    tool_call_id: callId,
    toolName,
    content: JSON.stringify({ ok: true }),
    toolResult: { ok: true },
  };
}

function assistantReply(id: string, content: string): ToolRunMessageLike {
  return { id, role: "assistant", content };
}

describe("工具调用记录分组", () => {
  it("工具调用与结果挂载到最终回复消息上方并从消息流中隐藏", () => {
    const messages: ToolRunMessageLike[] = [
      user("u1"),
      assistantToolCalls("a1", [{ id: "c1", name: "admt_get_devices" }]),
      toolResult("t1", "c1", "admt_get_devices"),
      assistantReply("a2", "设备是 Redmi K40"),
    ];
    const plan = buildToolRunPlan(messages);
    const run = plan.runByHostId["a2"];
    expect(run).toBeTruthy();
    expect(run.standalone).toBe(false);
    expect(run.entries).toHaveLength(1);
    expect(run.entries[0].result?.id).toBe("t1");
    expect(plan.skipIds.has("a1")).toBe(true);
    expect(plan.skipIds.has("t1")).toBe(true);
    expect(plan.skipIds.has("u1")).toBe(false);
    expect(plan.skipIds.has("a2")).toBe(false);
    expect(plan.runByHostId["a1"]).toBeUndefined();
  });

  it("多轮连续工具调用合并为同一组并保留中间过渡文本", () => {
    const messages: ToolRunMessageLike[] = [
      user("u1"),
      assistantToolCalls("a1", [{ id: "c1", name: "admt_get_devices" }], "我先看看设备"),
      toolResult("t1", "c1", "admt_get_devices"),
      assistantToolCalls("a2", [{ id: "c2", name: "admt_get_device_info" }]),
      toolResult("t2", "c2", "admt_get_device_info"),
      assistantReply("a3", "最终结论"),
    ];
    const plan = buildToolRunPlan(messages);
    const run = plan.runByHostId["a3"];
    expect(run.entries.map((e) => getToolCallName(e.toolCall))).toEqual([
      "admt_get_devices",
      "admt_get_device_info",
    ]);
    expect(run.entries.every((e) => !!e.result)).toBe(true);
    expect(run.transitionalTexts).toEqual(["我先看看设备"]);
    for (const id of ["a1", "a2", "t1", "t2"]) {
      expect(plan.skipIds.has(id)).toBe(true);
    }
    expect(plan.runByHostId["a1"]).toBeUndefined();
    expect(plan.runByHostId["a2"]).toBeUndefined();
  });

  it("没有最终回复时以首条工具调用消息为宿主独立展示（手动确认场景）", () => {
    const messages: ToolRunMessageLike[] = [
      user("u1"),
      assistantToolCalls("a1", [{ id: "c1", name: "admt_flash_image" }], "准备执行"),
    ];
    const plan = buildToolRunPlan(messages);
    const run = plan.runByHostId["a1"];
    expect(run).toBeTruthy();
    expect(run.standalone).toBe(true);
    expect(run.entries[0].result).toBeUndefined();
    expect(plan.skipIds.has("a1")).toBe(false);
    expect(run.transitionalTexts).toEqual([]);
  });

  it("工具组后遇到新的用户消息时收束为独立组，不挂到后续回复", () => {
    const messages: ToolRunMessageLike[] = [
      assistantToolCalls("a1", [{ id: "c1", name: "admt_get_devices" }]),
      toolResult("t1", "c1", "admt_get_devices"),
      user("u2"),
      assistantReply("a2", "这是新问题的回复"),
    ];
    const plan = buildToolRunPlan(messages);
    expect(plan.runByHostId["a1"].standalone).toBe(true);
    expect(plan.skipIds.has("t1")).toBe(true);
    expect(plan.runByHostId["a2"]).toBeUndefined();
  });

  it("按 tool_call_id 精确绑定结果，孤儿工具消息保持原样渲染", () => {
    const messages: ToolRunMessageLike[] = [
      assistantToolCalls("a1", [
        { id: "c1", name: "admt_tool_a" },
        { id: "c2", name: "admt_tool_b" },
      ]),
      toolResult("t2", "c2", "admt_tool_b"),
      toolResult("t1", "c1", "admt_tool_a"),
      toolResult("orphan", "c_missing", "admt_tool_c"),
      assistantReply("a2", "完成"),
    ];
    const plan = buildToolRunPlan(messages);
    const run = plan.runByHostId["a2"];
    expect(run.entries[0].result?.id).toBe("t1");
    expect(run.entries[1].result?.id).toBe("t2");
    expect(plan.skipIds.has("orphan")).toBe(false);
    expect(plan.skipIds.has("t1")).toBe(true);
    expect(plan.skipIds.has("t2")).toBe(true);
  });

  it("空内容 assistant 消息不作为宿主", () => {
    const messages: ToolRunMessageLike[] = [
      assistantToolCalls("a1", [{ id: "c1", name: "admt_get_devices" }]),
      toolResult("t1", "c1", "admt_get_devices"),
      assistantReply("a2", "   "),
    ];
    const plan = buildToolRunPlan(messages);
    expect(plan.runByHostId["a1"].standalone).toBe(true);
    expect(plan.runByHostId["a2"]).toBeUndefined();
  });
});

describe("思考过程并入工具记录", () => {
  it("中间轮次 assistant 的思考过程并入工具记录组，最终回复自身思考由消息展示", () => {
    const messages: ToolRunMessageLike[] = [
      user("u1"),
      {
        ...assistantToolCalls("a1", [{ id: "c1", name: "admt_get_devices" }]),
        reasoning: "第一轮思考",
      },
      toolResult("t1", "c1", "admt_get_devices"),
      {
        ...assistantToolCalls("a2", [{ id: "c2", name: "admt_get_device_info" }]),
        reasoning: "第二轮思考",
      },
      toolResult("t2", "c2", "admt_get_device_info"),
      { ...assistantReply("a3", "最终回复"), reasoning: "最终思考" },
    ];
    const plan = buildToolRunPlan(messages);
    const run = plan.runByHostId["a3"];
    expect(run.reasoningTexts).toEqual(["第一轮思考", "第二轮思考"]);
    expect((messages.find((m) => m.id === "a3") as ToolRunMessageLike).reasoning).toBe("最终思考");
  });

  it("独立工具记录保留宿主自身思考，其余并入 reasoningTexts", () => {
    const messages: ToolRunMessageLike[] = [
      { ...assistantToolCalls("a1", [{ id: "c1", name: "admt_flash_image" }]), reasoning: "宿主思考" },
      { ...assistantToolCalls("a2", [{ id: "c2", name: "admt_get_device_info" }]), reasoning: "后续思考" },
      toolResult("t2", "c2", "admt_get_device_info"),
    ];
    const plan = buildToolRunPlan(messages);
    const run = plan.runByHostId["a1"];
    expect(run.standalone).toBe(true);
    expect(run.reasoningTexts).toEqual(["后续思考"]);
  });
});

describe("对话记录一键复制契约", () => {
  const source = readFileSync(resolve(process.cwd(), "src/components/Console/AIChatPanel.tsx"), "utf-8");

  it("当前对话操作按钮复制 Markdown 记录到剪贴板而不是下载文件", () => {
    expect(source).toContain("handleCopyConversationMarkdown");
    expect(source).toContain("onClick={handleCopyConversationMarkdown}");
    expect(source).toContain("navigator.clipboard.writeText(text)");
    expect(source).not.toContain("handleExportMarkdown");
    expect(source).not.toContain("导出当前对话为 Markdown 格式");
  });
});

