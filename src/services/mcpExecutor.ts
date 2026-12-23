import { invoke } from "@tauri-apps/api/core";
import { confirm } from "./confirmService";
import { logService } from "./logService";

export interface McpExecutionResult {
  success: boolean;
  toolName: string;
  result: any;
  error?: string;
}

interface RawMcpResult {
  success: boolean;
  toolName?: string;
  result?: unknown;
  error?: string;
}

/**
 * MCP 工具统一入口。
 *
 * 所有执行逻辑只存在于 Rust `dispatch_tool_call`（本地 MCP Server 与外部 AI 客户端共用），
 * 本文件仅负责调用与前端展示结构适配，不再保留第二套 switch 分发。
 */
function normalizeResult(toolName: string, raw: unknown): any {
  if (toolName === "admt_execute_host_command"
    || toolName === "admt_execute_adb"
    || toolName === "admt_execute_fastboot") {
    const output = typeof raw === "string" ? raw : (raw as any)?.output ?? "";
    return {
      command: toolName,
      output,
      stdout: output,
      stderr: "",
      exitCode: 0,
    };
  }
  return raw;
}

/** 与 Rust dispatch_tool_call 的 HIGH_RISK_TOOLS 保持一致 */
export const HIGH_RISK_TOOLS = [
  "admt_execute_host_command", "admt_uninstall_app", "admt_clear_app_data",
  "admt_flash_image", "admt_flash_recovery_flow", "admt_execute_quick_command",
  "admt_root_flash_patched_image", "admt_root_restore_backup",
  "admt_write_flash_script", "admt_patch_flash_script_arb", "admt_patch_flash_package_arb",
];

export async function executeMcpTool(
  toolName: string,
  args: Record<string, any> = {},
  options?: { autoConfirmed?: boolean }
): Promise<McpExecutionResult> {
  // 分级确认在统一入口完成：外部 MCP 客户端必须显式传 confirm=true，
  // 应用内调用则由全局确认弹窗替代，避免各 UI 重复实现。
  // 自动执行（autoConfirmed）只跳过普通工具；高危工具无论是否自动执行，都必须由用户二次确认。
  const isHighRisk = HIGH_RISK_TOOLS.includes(toolName);
  let finalArgs = args;
  if (isHighRisk && args.confirm !== true) {
    const approved = await confirm({
      title: "确认执行高危操作",
      message: `即将执行「${toolName}」，该操作会修改设备或系统状态，即使已开启自动执行也需要确认。确认继续？`,
      confirmLabel: "确认执行",
      cancelLabel: "取消",
      danger: true,
    });
    if (!approved) {
      return { success: false, toolName, result: null, error: "user_cancelled" };
    }
    finalArgs = { ...args, confirm: true };
  } else if (options?.autoConfirmed) {
    finalArgs = { ...args, confirm: true };
  }

  try {
    const res = await invoke<RawMcpResult>("mcp_execute_tool", {
      toolName,
      args: finalArgs,
    });
    if (!res.success) {
      // 失败时绝不套用成功结果模板（否则 adb 等工具会被伪装成 exitCode=0 的空成功）
      return {
        success: false,
        toolName: res.toolName || toolName,
        result: null,
        error: res.error || "工具执行失败",
      };
    }
    return {
      success: true,
      toolName: res.toolName || toolName,
      result: normalizeResult(toolName, res.result),
      error: undefined,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : JSON.stringify(error);
    logService.error("MCP 工具执行失败", "mcpExecutor", `${toolName}: ${message}`);
    return {
      success: false,
      toolName,
      result: null,
      error: message,
    };
  }
}
