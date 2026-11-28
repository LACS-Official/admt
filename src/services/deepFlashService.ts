import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { logService } from './logService';

/** 深刷设备识别结果。kind: qcom-edl | qcom-900e | mtk-brom | mtk-preloader */
export interface FlashDeviceInfo {
  kind: string;
  vid: string;
  pid: string;
  instanceId?: string | null;
  name?: string | null;
  /** 是否当前在线；false 表示注册表历史接入记录，当前不在线 */
  present?: boolean;
}

export interface FlashDetectResult {
  devices: FlashDeviceInfo[];
  checkedAt: number;
}

export interface FlashDriverStatus {
  id: string;
  label: string;
  installed: boolean;
}

export interface FlashToolStatus {
  id: string;
  label: string;
  installed: boolean;
  path?: string | null;
  /** qcom | mtk | both */
  target: string;
}

export interface FlashEnvReport {
  platform: string;
  drivers: FlashDriverStatus[];
  tools: FlashToolStatus[];
}

/** 枚举当前连接的深刷设备（只读，不与设备通信） */
export async function detectFlashDevice(): Promise<FlashDetectResult> {
  try {
    const result = await invoke<FlashDetectResult>('detect_flash_device');
    logService.info(
      
      `深刷设备扫描完成：命中 ${result.devices.length} 台`,
    );
    return result;
  } catch (e) {
    logService.error(`深刷设备扫描失败: ${e}`, 'deepFlash');
    throw e;
  }
}

/** 体检驱动与外部工具安装状态 */
export async function checkFlashEnv(): Promise<FlashEnvReport> {
  try {
    const report = await invoke<FlashEnvReport>('check_flash_env');
    const okCount = report.tools.filter((t) => t.installed).length;
    logService.info(`深刷环境体检完成：工具 ${okCount}/${report.tools.length} 已安装`, 'deepFlash');
    return report;
  } catch (e) {
    logService.error(`深刷环境体检失败: ${e}`, 'deepFlash');
    throw e;
  }
}

/** 启动用户自装的外部工具（QFIL / SP Flash Tool / edl / mtkclient） */
export async function launchFlashTool(
  toolId: string,
  customPath?: string,
): Promise<string> {
  try {
    const msg = await invoke<string>('launch_flash_tool', {
      toolId,
      customPath: customPath || null,
    });
    logService.info(`${toolId} 启动成功：${msg}`, 'deepFlash');
    return msg;
  } catch (e) {
    logService.error(`${toolId} 启动失败: ${e}`, 'deepFlash');
    throw e;
  }
}

/** edl 子进程执行结果 */
export interface FlashCliResult {
  success: boolean;
  exitCode?: number | null;
  output: string;
  error?: string | null;
  durationMs?: number;
}

/**
 * 运行一次深刷 CLI 命令（受控子进程：bkerler/edl 或 mtkclient），输出经 `flash-cli-log` 事件实时推送。
 * edl 典型参数：["--loader", prog, "rawxml", dir]；mtkclient 典型参数：["wl", dir] / ["w", part, img] / ["reset"]
 */
export async function runFlashCli(
  toolId: 'edl' | 'mtk',
  args: string[],
  toolPath?: string | null,
  timeoutSecs?: number,
): Promise<FlashCliResult> {
  try {
    const result = await invoke<FlashCliResult>('flash_cli_run', {
      toolId,
      args,
      toolPath: toolPath || null,
      timeoutSecs: timeoutSecs ?? null,
    });
    if (result.success) {
      logService.info(
        `edl 执行完成 (exit=${result.exitCode ?? 0}, ${result.durationMs ?? 0}ms)`,
        'deepFlash',
      );
    } else {
      logService.error(
        `edl 执行失败: ${result.error ?? `exit ${result.exitCode ?? '?'}`}`,
        'deepFlash',
      );
    }
    return result;
  } catch (e) {
    logService.error(`edl 调用失败: ${e}`, 'deepFlash');
    throw e;
  }
}

/** 终止当前深刷 CLI 子进程（整棵进程树） */
export async function stopFlashCli(): Promise<string> {
  try {
    const msg = await invoke<string>('flash_cli_stop');
    logService.warning(`edl 已终止: ${msg}`, 'deepFlash');
    return msg;
  } catch (e) {
    logService.error(`终止 edl 失败: ${e}`, 'deepFlash');
    throw e;
  }
}

/** 订阅 edl 实时输出，返回取消订阅函数 */
export function onFlashCliLog(
  callback: (line: string, stream: string) => void,
): Promise<() => void> {
  return listen<{ line: string; stream: string }>('flash-cli-log', (event) => {
    callback(event.payload.line, event.payload.stream);
  });
}
