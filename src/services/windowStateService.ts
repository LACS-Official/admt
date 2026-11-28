import { getCurrentWindow } from '@tauri-apps/api/window';
import { PhysicalPosition, PhysicalSize } from '@tauri-apps/api/dpi';
import { logService } from './logService';

/**
 * 窗口位置与尺寸记忆
 *
 * 启动时恢复上次窗口状态，移动/缩放时（防抖）持久化到 localStorage。
 * 仅记录未最大化时的真实外接矩形；最大化状态单独记一个布尔。
 */

const STORAGE_KEY = 'admt-window-state';
const SAVE_DEBOUNCE_MS = 500;

interface WindowState {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized: boolean;
}

class WindowStateService {
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private unlisteners: Array<() => void> = [];
  private tracking = false;

  /** 启动时恢复上次窗口位置与尺寸 */
  async restoreWindowState(): Promise<void> {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const state = JSON.parse(raw) as WindowState;
      if (
        typeof state.x !== 'number' ||
        typeof state.y !== 'number' ||
        typeof state.width !== 'number' ||
        typeof state.height !== 'number'
      ) {
        return;
      }

      const win = getCurrentWindow();

      if (state.maximized) {
        await win.maximize();
        logService.info('窗口状态已恢复（最大化）', 'windowState');
        return;
      }

      // 基本合理性校验：尺寸下限 + 位置未漂出可视宇宙
      if (state.width < 400 || state.height < 300) return;
      if (Math.abs(state.x) > 20000 || Math.abs(state.y) > 20000) return;

      await win.setPosition(new PhysicalPosition(Math.round(state.x), Math.round(state.y)));
      await win.setSize(new PhysicalSize(Math.round(state.width), Math.round(state.height)));
      logService.info(
        `窗口状态已恢复 ${Math.round(state.width)}x${Math.round(state.height)}@(${Math.round(state.x)},${Math.round(state.y)})`,
        'windowState',
      );
    } catch (e) {
      logService.warn(`窗口状态恢复失败: ${e}`, 'windowState');
    }
  }

  /** 开始监听移动/缩放并持久化（防抖）。重复调用安全。 */
  startTracking(): void {
    if (this.tracking) return;
    this.tracking = true;

    const win = getCurrentWindow();
    const onSave = () => this.scheduleSave();

    Promise.all([win.onMoved(onSave), win.onResized(onSave)])
      .then((unlisteners) => {
        this.unlisteners = unlisteners;
      })
      .catch((e) => {
        logService.warn(`窗口状态监听启动失败: ${e}`, 'windowState');
        this.tracking = false;
      });
  }

  /** 停止监听（应用退出前可选调用） */
  stopTracking(): void {
    for (const un of this.unlisteners) {
      try {
        un();
      } catch {
        /* noop */
      }
    }
    this.unlisteners = [];
    this.tracking = false;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      void this.saveNow();
    }, SAVE_DEBOUNCE_MS);
  }

  private async saveNow(): Promise<void> {
    try {
      const win = getCurrentWindow();
      const maximized = await win.isMaximized();
      if (maximized) {
        // 最大化时不覆盖真实外接矩形，只记录最大化标记
        const prev = this.readState();
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ ...(prev ?? { x: 100, y: 100, width: 1280, height: 800 }), maximized: true }),
        );
        return;
      }
      const pos = await win.outerPosition();
      const size = await win.outerSize();
      const state: WindowState = {
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
        maximized: false,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      logService.warn(`窗口状态保存失败: ${e}`, 'windowState');
    }
  }

  private readState(): WindowState | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as WindowState) : null;
    } catch {
      return null;
    }
  }
}

export const windowStateService = new WindowStateService();
