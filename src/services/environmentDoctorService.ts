import { invoke } from "@tauri-apps/api/core";
import { logService } from "./logService";

export type DoctorStatus = "pass" | "warn" | "fail" | "info";

export type DoctorFixAction = "restart_adb" | "open_device_manager" | "fix_usb3" | null;

export interface DoctorFinding {
  id: string;
  category: "tool" | "service" | "runtime" | "privilege";
  status: DoctorStatus;
  /** 中文兜底标题，前端优先用 i18n(titleKey) 渲染 */
  title: string;
  detail: string;
  fixAction: DoctorFixAction;
}

export interface DoctorReport {
  generatedAt: number;
  findings: DoctorFinding[];
  passCount: number;
  warnCount: number;
  failCount: number;
  /** 是否全部通过（info 不计入失败） */
  healthy: boolean;
}

interface ToolPathsStatus {
  adb: { path: string; exists: boolean; valid: boolean };
  fastboot: { path: string; exists: boolean; valid: boolean };
  overall_valid?: boolean;
}

interface AdbIntegrity {
  success: boolean;
  missing: string[];
}

interface ScrcpyDiagnosis {
  scrcpy_found?: boolean;
  scrcpy_path?: string;
  error?: string;
}

interface AdbConflictReport {
  platform: string;
  port: number;
  portInUse: boolean;
  listeners: { pid: number; name: string; isAdb: boolean }[];
  adbProcessCount: number;
  conflictingNames: string[];
  conflict: boolean;
  detail: string;
}

/**
 * 环境体检医生：聚合既有诊断命令，输出结构化检查结果。
 * 仅做只读检测，修复动作全部复用现有后端命令。
 */
export async function runEnvironmentDoctor(): Promise<DoctorReport> {
  const findings: DoctorFinding[] = [];

  // 1) ADB / Fastboot 路径与可用性
  try {
    const tools = await invoke<ToolPathsStatus>("get_tool_paths_status");
    if (tools.adb?.valid) {
      findings.push({
        id: "tool.adb",
        category: "tool",
        status: "pass",
        title: "ADB 工具链",
        detail: `${tools.adb.path}`,
        fixAction: null,
      });
    } else {
      findings.push({
        id: "tool.adb",
        category: "tool",
        status: "fail",
        title: "ADB 工具链",
        detail: "未检测到可用的 adb，请重新安装 ADMT 或释放内置工具",
        fixAction: null,
      });
    }
    if (tools.fastboot?.valid) {
      findings.push({
        id: "tool.fastboot",
        category: "tool",
        status: "pass",
        title: "Fastboot 工具链",
        detail: `${tools.fastboot.path}`,
        fixAction: null,
      });
    } else {
      findings.push({
        id: "tool.fastboot",
        category: "tool",
        status: "warn",
        title: "Fastboot 工具链",
        detail: "未检测到 fastboot，刷机/解锁相关功能将不可用",
        fixAction: null,
      });
    }
  } catch (e: any) {
    findings.push({
      id: "tool.paths",
      category: "tool",
      status: "warn",
      title: "工具路径检测",
      detail: `读取工具路径状态失败：${e?.message || e}`,
      fixAction: null,
    });
    logService.error("环境体检：工具路径状态读取失败", "EnvironmentDoctor", { error: e?.message });
  }

  // 2) ADB 依赖 DLL 完整性（Windows）
  try {
    const integrity = await invoke<AdbIntegrity>("verify_adb_tools_integrity");
    if (integrity.success) {
      findings.push({
        id: "tool.adbDeps",
        category: "tool",
        status: "pass",
        title: "ADB 依赖完整性",
        detail: "adb / fastboot 及依赖 DLL 齐全",
        fixAction: null,
      });
    } else {
      findings.push({
        id: "tool.adbDeps",
        category: "tool",
        status: "fail",
        title: "ADB 依赖完整性",
        detail: `缺失文件：${(integrity.missing || []).join("，") || "未知"}`,
        fixAction: null,
      });
    }
  } catch (e: any) {
    logService.warn("环境体检：ADB 完整性读取失败", "EnvironmentDoctor", { error: e?.message });
  }

  // 3) Scrcpy 投屏引擎
  try {
    const scrcpy = await invoke<ScrcpyDiagnosis>("diagnose_scrcpy");
    if (scrcpy.scrcpy_found) {
      findings.push({
        id: "tool.scrcpy",
        category: "tool",
        status: "pass",
        title: "Scrcpy 投屏引擎",
        detail: `${scrcpy.scrcpy_path || "已就绪"}`,
        fixAction: null,
      });
    } else {
      findings.push({
        id: "tool.scrcpy",
        category: "tool",
        status: "warn",
        title: "Scrcpy 投屏引擎",
        detail: "未检测到 scrcpy，屏幕镜像功能可能不可用",
        fixAction: null,
      });
    }
  } catch (e: any) {
    logService.warn("环境体检：scrcpy 诊断失败", "EnvironmentDoctor", { error: e?.message });
  }

  // 4) ADB 端口占用 / 冲突进程 / 多实例
  try {
    const conf = await invoke<AdbConflictReport>("check_adb_conflicts");
    if (conf.conflictingNames && conf.conflictingNames.length > 0) {
      findings.push({
        id: "service.adbConflict",
        category: "service",
        status: "fail",
        title: "ADB 端口冲突",
        detail: conf.detail,
        fixAction: "restart_adb",
      });
    } else if (conf.adbProcessCount > 1) {
      findings.push({
        id: "service.adbConflict",
        category: "service",
        status: "warn",
        title: "ADB 多实例",
        detail: conf.detail,
        fixAction: "restart_adb",
      });
    } else {
      findings.push({
        id: "service.adbConflict",
        category: "service",
        status: "pass",
        title: "ADB 服务端口",
        detail: conf.detail,
        fixAction: null,
      });
    }
  } catch (e: any) {
    findings.push({
      id: "service.adbConflict",
      category: "service",
      status: "info",
      title: "ADB 端口检测",
      detail: `当前平台不支持端口冲突检测：${e?.message || e}`,
      fixAction: null,
    });
    logService.warn("环境体检：adb 冲突检测失败", "EnvironmentDoctor", { error: e?.message });
  }

  // 5) 管理员权限
  try {
    const admin = await invoke<boolean>("is_admin");
    findings.push({
      id: "privilege.admin",
      category: "privilege",
      status: admin ? "pass" : "info",
      title: "管理员权限",
      detail: admin
        ? "以管理员身份运行，驱动安装 / 底层刷写不受限"
        : "当前非管理员，安装 USB 驱动或部分底层操作可能受限",
      fixAction: null,
    });
  } catch (e: any) {
    logService.warn("环境体检：管理员权限检测失败", "EnvironmentDoctor", { error: e?.message });
  }

  // 6) 深刷驱动（高通 9008 / MTK VCOM / UsbDk）——信息项，引导在线资源
  try {
    const flashEnv = await invoke<{ drivers: { id: string; label: string; installed: boolean }[] }>("check_flash_env");
    const missing = (flashEnv.drivers || []).filter((d) => !d.installed);
    if (flashEnv.drivers && flashEnv.drivers.length > 0) {
      findings.push({
        id: "runtime.flashDrivers",
        category: "runtime",
        status: missing.length === 0 ? "pass" : "info",
        title: "深刷驱动",
        detail:
          missing.length === 0
            ? "常用深刷驱动均已安装"
            : `未检测到：${missing.map((d) => d.label).join("，")}（如需 9008/MTK 深刷请在在线资源下载）`,
        fixAction: "open_device_manager",
      });
    }
  } catch (e: any) {
    logService.warn("环境体检：深刷驱动检测失败", "EnvironmentDoctor", { error: e?.message });
  }

  const passCount = findings.filter((f) => f.status === "pass").length;
  const warnCount = findings.filter((f) => f.status === "warn").length;
  const failCount = findings.filter((f) => f.status === "fail").length;
  return {
    generatedAt: Date.now(),
    findings,
    passCount,
    warnCount,
    failCount,
    healthy: failCount === 0 && warnCount === 0,
  };
}

/** 执行一键修复，复用既有后端命令。返回给用户的提示文案。 */
export async function runDoctorFix(action: DoctorFixAction): Promise<string> {
  switch (action) {
    case "restart_adb": {
      await invoke("restart_adb_service");
      return "已重启 ADB 服务并归一为单实例";
    }
    case "open_device_manager": {
      await invoke("open_device_manager");
      return "已打开设备管理器，请检查带感叹号的未知设备并安装驱动";
    }
    case "fix_usb3": {
      await invoke("fix_usb3_connection");
      return "已应用 USB 3.0 兼容性修复";
    }
    default:
      return "无可执行的修复项";
  }
}
