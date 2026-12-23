import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { emitTo } from "@tauri-apps/api/event";
import logService from "./logService";

/** 设置窗口启动时读取的初始页签 key（创建窗口前写入，SettingsWindow 消费后清除） */
export const SETTINGS_INITIAL_TAB_KEY = "admt-settings-initial-tab";
/** 新建命令行窗口时暂存待执行命令，CommandExecutePanel 挂载后消费 */
export const PENDING_COMMAND_KEY = "admt-pending-command-line-command";

export type ManagedWindowLabel = "ai-chat" | "command-line" | "settings" | "logs";

interface WindowDefinition {
  title: string;
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
}

const WINDOW_DEFS: Record<ManagedWindowLabel, WindowDefinition> = {
  "ai-chat": { title: "AI 智能助手", width: 920, height: 720, minWidth: 640, minHeight: 520 },
  "command-line": { title: "命令行工具", width: 960, height: 700, minWidth: 640, minHeight: 460 },
  settings: { title: "软件设置", width: 1100, height: 760, minWidth: 820, minHeight: 560 },
  logs: { title: "软件日志管理", width: 1000, height: 700, minWidth: 680, minHeight: 480 },
};

async function focusExisting(win: WebviewWindow): Promise<void> {
  try {
    await win.unminimize();
  } catch {
    // 窗口可能已最小化或平台不支持，继续尝试显示
  }
  try {
    await win.show();
  } catch (error) {
    logService.debug("显示窗口失败", "windowManagerService", error);
  }
  try {
    await win.setFocus();
  } catch (error) {
    logService.debug("聚焦窗口失败", "windowManagerService", error);
  }
}

async function openSecondaryWindow(
  label: ManagedWindowLabel,
  beforeCreate?: () => void,
): Promise<{ win: WebviewWindow; created: boolean } | null> {
  try {
    const existing = await WebviewWindow.getByLabel(label);
    if (existing) {
      await focusExisting(existing);
      return { win: existing, created: false };
    }

    beforeCreate?.();
    const def = WINDOW_DEFS[label];
    const win = new WebviewWindow(label, {
      url: "index.html",
      title: def.title,
      width: def.width,
      height: def.height,
      minWidth: def.minWidth,
      minHeight: def.minHeight,
      center: true,
      resizable: true,
      decorations: false,
      transparent: true,
      focus: true,
    });
    win.once("tauri://error", (event) => {
      logService.error(`创建窗口失败: ${label}`, "windowManagerService", event.payload);
    });
    return { win, created: true };
  } catch (error) {
    logService.error(`打开窗口失败: ${label}`, "windowManagerService", error);
    return null;
  }
}

/** 打开或聚焦 AI 智能助手独立窗口 */
export async function openAIChatWindow(): Promise<WebviewWindow | null> {
  const result = await openSecondaryWindow("ai-chat");
  return result?.win ?? null;
}

/** 打开或聚焦日志独立窗口 */
export async function openLogsWindow(): Promise<WebviewWindow | null> {
  const result = await openSecondaryWindow("logs");
  return result?.win ?? null;
}

/**
 * 打开或聚焦命令行独立窗口。
 * 传入 command 时：窗口已存在则发送事件执行；新窗口则写入待执行队列，由面板挂载后消费。
 */
export async function openCommandLineWindow(command?: string): Promise<WebviewWindow | null> {
  let created = false;
  const result = await openSecondaryWindow("command-line", () => {
    if (!command) return;
    try {
      localStorage.setItem(PENDING_COMMAND_KEY, command);
    } catch (error) {
      logService.debug("写入待执行命令失败", "windowManagerService", error);
    }
  });
  if (!result) return null;
  created = result.created;

  if (command && !created) {
    try {
      await emitTo("command-line", "execute-command-from-ai", { command });
    } catch (error) {
      logService.debug("发送命令到命令行窗口失败", "windowManagerService", error);
    }
  } else if (command && created) {
    result.win.once("tauri://error", () => {
      try {
        localStorage.removeItem(PENDING_COMMAND_KEY);
      } catch {
        // ignore
      }
    });
  }
  return result.win;
}

/** 打开或聚焦软件设置独立窗口，可选定位到指定设置页签 */
export async function openSettingsWindow(tab?: string): Promise<WebviewWindow | null> {
  let created = false;
  const result = await openSecondaryWindow("settings", () => {
    if (!tab) return;
    try {
      localStorage.setItem(SETTINGS_INITIAL_TAB_KEY, tab);
    } catch (error) {
      logService.debug("写入设置初始页签失败", "windowManagerService", error);
    }
  });
  if (!result) return null;
  created = result.created;

  if (tab && !created) {
    try {
      await emitTo("settings", "settings-navigate", { tab });
    } catch (error) {
      logService.debug("发送设置页签切换事件失败", "windowManagerService", error);
    }
  } else if (tab && created) {
    result.win.once("tauri://error", () => {
      try {
        localStorage.removeItem(SETTINGS_INITIAL_TAB_KEY);
      } catch {
        // ignore
      }
    });
  }
  return result.win;
}
