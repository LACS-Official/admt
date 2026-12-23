import { describe, expect, it } from "vitest";
import {
  DEFAULT_AGENT_MAX_MESSAGES,
  formatAnthropicMessages,
  formatGoogleContents,
  formatToolResultContent,
  normalizeToolCallList,
  sanitizeAgentHistory,
  truncateToolContent,
} from "../utils/aiAgentLoopUtils";

function assistantCalls(id: string, calls: Array<{ id: string; name: string; args?: Record<string, any> }>, content = "") {
  return {
    id,
    role: "assistant" as const,
    content,
    tool_calls: calls.map((c) => ({
      id: c.id,
      type: "function",
      function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) },
    })),
  };
}

function toolMsg(id: string, callId: string, content: string, name = "admt_execute_adb") {
  return { id, role: "tool" as const, tool_call_id: callId, content, name };
}

describe("AI Agent 循环工具：工具输出与结果格式化", () => {
  it("短工具输出保持不变，超长输出按头尾保留并标注截断", () => {
    expect(truncateToolContent("hello", 100)).toBe("hello");
    const long = `HEAD_${"x".repeat(500)}_TAIL`;
    const truncated = truncateToolContent(long, 120);
    expect(truncated.length).toBeLessThan(long.length);
    expect(truncated).toContain("HEAD_");
    expect(truncated).toContain("_TAIL");
    expect(truncated).toContain("已截断");
    expect(truncated).toContain("省略");
  });

  it("失败的工具结果明确携带 success=false 与错误原因，不会被伪装成成功", () => {
    const failed = JSON.parse(formatToolResultContent(false, null, "adb.exe: unknown command echo"));
    expect(failed).toEqual({ success: false, error: "adb.exe: unknown command echo" });

    const failedNoReason = JSON.parse(formatToolResultContent(false, { output: "" }, undefined));
    expect(failedNoReason.success).toBe(false);
    expect(failedNoReason.error).toContain("失败");

    expect(formatToolResultContent(true, "device online")).toBe("device online");
    expect(JSON.parse(formatToolResultContent(true, { ok: 1 }))).toEqual({ ok: 1 });
  });

  it("normalizeToolCallList 兼容 function 包装与直接 name/arguments 两种格式", () => {
    const normalized = normalizeToolCallList([
      { id: "a", function: { name: "admt_get_devices", arguments: "{\"serial\":\"abc\"}" } },
      { id: "b", name: "admt_execute_adb", arguments: { command: "shell ls" } },
    ]);
    expect(normalized[0]).toMatchObject({ id: "a", name: "admt_get_devices", arguments: { serial: "abc" } });
    expect(normalized[1]).toMatchObject({ id: "b", name: "admt_execute_adb", arguments: { command: "shell ls" } });
  });
});

describe("AI Agent 循环工具：历史清洗与上下文预算", () => {
  it("为缺失 tool 响应的 tool_calls 按顺序补占位，并丢弃孤立 tool 消息", () => {
    const history: any[] = sanitizeAgentHistory([
      { id: "u1", role: "user", content: "查设备" },
      assistantCalls("a1", [
        { id: "c1", name: "admt_get_devices" },
        { id: "c2", name: "admt_execute_adb" },
      ]),
      toolMsg("t1", "c1", "{\"devices\":[]}"),
      { id: "orphan", role: "tool", tool_call_id: "not_exists", content: "x" },
      assistantCalls("a2", [{ id: "c3", name: "admt_get_host_info" }]),
    ]);
    const roles = history.map((m) => [m.role, m.tool_call_id ?? ""]);
    expect(roles).toEqual([
      ["user", ""],
      ["assistant", ""],
      ["tool", "c1"],
      ["tool", "c2"],
      ["assistant", ""],
      ["tool", "c3"],
    ]);
    const placeholder = JSON.parse(history[3].content);
    expect(placeholder.skipped).toBe(true);
    expect(placeholder.success).toBe(false);
    expect(history.some((m) => m.id === "orphan")).toBe(false);
  });

  it("同一 tool_call_id 的重试结果只保留最新一条", () => {
    const history = sanitizeAgentHistory([
      assistantCalls("a1", [{ id: "c1", name: "admt_execute_adb" }]),
      toolMsg("t1", "c1", JSON.stringify({ success: false, error: "失败" })),
      toolMsg("t2", "c1", JSON.stringify({ success: true, output: "ok" })),
    ]);
    const tools = history.filter((m) => m.role === "tool");
    expect(tools).toHaveLength(1);
    expect(tools[0].id).toBe("t2");
    expect(JSON.parse(tools[0].content).success).toBe(true);
  });

  it("超长工具输出在历史中被截断", () => {
    const huge = "A".repeat(20000);
    const history = sanitizeAgentHistory(
      [assistantCalls("a1", [{ id: "c1", name: "admt_get_logcat" }]), toolMsg("t1", "c1", huge)],
      { maxToolChars: 1000 }
    );
    const toolContent = history.find((m) => m.role === "tool")!.content;
    expect(toolContent.length).toBeLessThan(1500);
    expect(toolContent).toContain("已截断");
  });

  it("按消息条数裁剪时不拆散 assistant(tool_calls)+tool 组，且不以 tool 开头", () => {
    const messages: any[] = [{ id: "u1", role: "user", content: "第一问" }];
    for (let i = 0; i < 6; i++) {
      messages.push(
        assistantCalls(`a${i}`, [{ id: `c${i}`, name: "admt_get_devices" }]),
        toolMsg(`t${i}`, `c${i}`, JSON.stringify({ index: i }))
      );
    }
    messages.push({ id: "u2", role: "user", content: "最后追问" });
    const history = sanitizeAgentHistory(messages, { maxMessages: DEFAULT_AGENT_MAX_MESSAGES });
    expect(history.length).toBeLessThanOrEqual(DEFAULT_AGENT_MAX_MESSAGES);
    expect(history[0].role).not.toBe("tool");
    for (let i = 0; i < history.length; i++) {
      if (history[i].role === "tool") {
        expect(i).toBeGreaterThan(0);
        expect(history[i - 1].role === "assistant" || history[i - 1].role === "tool").toBe(true);
      }
      if (history[i].role === "assistant" && history[i].tool_calls?.length) {
        const ids = history[i].tool_calls!.map((tc: any) => tc.id);
        for (const id of ids) {
          expect(history.some((m) => m.role === "tool" && m.tool_call_id === id)).toBe(true);
        }
      }
    }
    expect(history[history.length - 1].id).toBe("u2");
  });

  it("按总字符预算从旧到新丢弃消息，保留最近完整消息", () => {
    const messages = [
      { id: "u1", role: "user", content: "旧".repeat(500) },
      { id: "a1", role: "assistant", content: "回答".repeat(500) },
      { id: "u2", role: "user", content: "新问题" },
    ];
    const history = sanitizeAgentHistory(messages, { maxTotalChars: 600 });
    expect(history.map((m) => m.id)).toEqual(["u2"]);
  });
});

describe("AI Agent 循环工具：Anthropic / Google 工具消息协议", () => {
  it("Anthropic：assistant.tool_calls → tool_use 块，tool → tool_result 块并合并相邻 user", () => {
    const messages = [
      { role: "system", content: "sys" },
      { role: "user", content: "查设备" },
      assistantCalls("a1", [
        { id: "c1", name: "admt_get_devices" },
        { id: "c2", name: "admt_execute_adb", args: { command: "getprop" } },
      ]),
      toolMsg("t1", "c1", "{\"ok\":1}", "admt_get_devices"),
      toolMsg("t2", "c2", "brand=Redmi", "admt_execute_adb"),
      { role: "assistant", content: "设备是 Redmi" },
    ];
    const formatted = formatAnthropicMessages(messages);
    expect(formatted).toHaveLength(4);
    expect(formatted[0]).toEqual({ role: "user", content: [{ type: "text", text: "查设备" }] });
    expect(formatted[1].role).toBe("assistant");
    expect(formatted[1].content[0]).toEqual({ type: "tool_use", id: "c1", name: "admt_get_devices", input: {} });
    expect(formatted[1].content[1]).toEqual({
      type: "tool_use",
      id: "c2",
      name: "admt_execute_adb",
      input: { command: "getprop" },
    });
    expect(formatted[2].role).toBe("user");
    expect(formatted[2].content).toHaveLength(2);
    expect(formatted[2].content[0]).toMatchObject({ type: "tool_result", tool_use_id: "c1" });
    expect(formatted[2].content[1]).toMatchObject({ type: "tool_result", tool_use_id: "c2", content: "brand=Redmi" });
    expect(formatted[3]).toEqual({ role: "assistant", content: [{ type: "text", text: "设备是 Redmi" }] });
  });

  it("Google：assistant.tool_calls → functionCall，tool → 带正确名称与对象的 functionResponse", () => {
    const messages = [
      { role: "system", content: "sys" },
      { role: "user", content: "查设备" },
      assistantCalls("a1", [{ id: "c1", name: "admt_execute_adb", args: { command: "getprop" } }]),
      toolMsg("t1", "c1", "{\"output\":\"Redmi\"}", "admt_execute_adb"),
      { role: "assistant", content: "完成" },
    ];
    const contents = formatGoogleContents(messages);
    expect(contents[0]).toEqual({ role: "user", parts: [{ text: "查设备" }] });
    expect(contents[1].role).toBe("model");
    expect(contents[1].parts[0]).toEqual({ functionCall: { name: "admt_execute_adb", args: { command: "getprop" } } });
    expect(contents[2].role).toBe("user");
    expect(contents[2].parts[0]).toEqual({
      functionResponse: { name: "admt_execute_adb", response: { output: "Redmi" } },
    });
    expect(contents[3]).toEqual({ role: "model", parts: [{ text: "完成" }] });
  });
});
