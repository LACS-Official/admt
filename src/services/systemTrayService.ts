/**
 * 系统托盘服务
 * 提供最小化到系统托盘的功能，包括托盘图标、右键菜单等
 */

import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { exit } from '@tauri-apps/plugin-process';
import { useDeviceStore } from '../stores/deviceStore';
import { useAppStore } from '../stores/appStore';
import { logService } from './logService';


// 扩展 Window 接口以包含 Tauri 全局对象
declare global {
  interface Window {
    __TAURI__?: any;
  }
}

export interface TrayMenuItem {
  id: string;
  label: string;
  enabled?: boolean;
  checked?: boolean;
}

export interface TrayConfig {
  tooltip?: string;
  icon?: string;
  menuItems?: TrayMenuItem[];
}

/**
 * 系统托盘管理类
 */
export class SystemTrayService {
  private static instance: SystemTrayService;
  private isInitialized = false;
  private currentWindow: any = null;
  private closeToTrayEnabled = false;
  private mainCloseUnlisten?: () => void;
  private interceptorSetupPromise: Promise<void> | null = null;
  private trayEventUnlistens: Array<() => void> = [];
  private windowInitialized = false;
  private isExiting = false;

  private constructor() {
    // 不在构造函数中初始化窗口，延迟到需要时再初始化
  }

  private async ensureWindowInitialized() {
    if (!this.windowInitialized) {
      try {
        this.currentWindow = getCurrentWindow();
        this.windowInitialized = true;
      } catch (error) {
        logService.warn('无法获取当前窗口:', 'systemTrayService', error);
        this.windowInitialized = true; // 即使失败也标记为已尝试，避免重复尝试
      }
    }
  }

  /**
   * 清理可能存在的子进程/后台任务（容错动态导入）
   */
  private async cleanupChildProcesses(): Promise<void> {
    // 尽量在退出前停止可能的外部工具与后台任务，所有错误均吞掉
    try {
      // 尝试停止屏幕镜像
      try {
        const mod = await import('../services/screenMirrorService');
        const svc = (mod as any).screenMirrorService || (mod as any).default || mod;
        if (svc?.stop && typeof svc.stop === 'function') {
          await svc.stop();
          logService.debug(' 已停止屏幕镜像服务', 'systemTrayService');
        }
      } catch (_) {
        // ignore screen mirror stop errors
      }

      // 尝试停止 ADB/工具管理器
      try {
        const mod = await import('../services/adbToolsManager');
        const mgr = (mod as any).adbToolsManager || (mod as any).default || mod;
        // 尝试常见的停止方法名
        const stopFns = ['stopAll', 'dispose', 'shutdown', 'stop'];
        for (const fn of stopFns) {
          if (mgr && typeof mgr[fn] === 'function') {
            await mgr[fn]();
            logService.debug(` 已执行 adbToolsManager.${fn}()`, 'systemTrayService');
            break;
          }
        }
      } catch (_) {
        // ignore adb tools stop errors
      }

      // 可在此处按需加入更多需要停止的服务（如日志流、设备监控等）
      // try { const mod = await import('../services/deviceService'); await mod.deviceService?.shutdown?.(); } catch (_) {}

    } catch (err) {
      logService.warn(' 清理子进程时出现问题（已忽略）：', 'systemTrayService', err);
    }
  }

  /**
   * 统一的优雅退出流程：销毁托盘 → 清理子进程 → 退出（插件优先，后端兜底）
   */
  private async performGracefulExit(exitCode: number = 0): Promise<void> {
    if (this.isExiting) {
      return;
    }
    this.isExiting = true;
    logService.info('开始执行应用退出流程', 'systemTrayService');
    if (this.mainCloseUnlisten) {
      try {
        this.mainCloseUnlisten();
      } catch (_) {
        // ignore unlisten error on exit
      }
      this.mainCloseUnlisten = undefined;
    }
    // 1) 销毁托盘与事件
    try {
      await this.cleanup();
    } catch (e) {
      logService.warn(' 清理托盘时出现问题（已忽略）：', 'systemTrayService', e);
    }

    // 2) 清理子进程/后台任务
    await this.cleanupChildProcesses();

    // 3) 优先使用插件退出
    try {
      await exit(exitCode);
      return;
    } catch (pluginErr) {
      logService.warn(' 插件退出失败，尝试后端兜底：', 'systemTrayService', pluginErr);
    }

    // 4) 后端兜底：exit_app；不可用则最终 window.close()
    try {
      await invoke('exit_app', { exitCode });
      return;
    } catch (backendErr) {
      logService.error(' 后端兜底退出失败：', 'systemTrayService', backendErr);
      if (typeof window !== 'undefined') {
        window.close();
      }
    }
  }

  /**
   * 获取单例实例
   */
  static getInstance(): SystemTrayService {
    if (!SystemTrayService.instance) {
      SystemTrayService.instance = new SystemTrayService();
    }
    return SystemTrayService.instance;
  }

  /**
   * 初始化系统托盘
   */
  async initialize(config: TrayConfig = {}): Promise<void> {
    try {
      // 如果已经初始化，先清理旧的托盘
      if (this.isInitialized) {
        logService.debug(' 检测到托盘已存在，先清理旧托盘...', 'systemTrayService');
        await this.cleanup();
        
        // 添加延迟确保清理完成
        await new Promise(resolve => setTimeout(resolve, 100));
      }

      const defaultConfig: TrayConfig = {
        tooltip: '玩机管家 (ADMT)',
        icon: 'icons/tray-icon.png',
        menuItems: [
          { id: 'show', label: '显示主页面', enabled: true },
          { id: 'separator1', label: '-' },
          { id: 'exit', label: '退出程序', enabled: true }
        ]
      };

      const finalConfig = { ...defaultConfig, ...config };

      // 调用 Tauri 后端创建系统托盘
      await invoke('create_system_tray', {
        tooltip: finalConfig.tooltip,
        icon: finalConfig.icon,
        menuItems: finalConfig.menuItems
      });

      // 监听托盘菜单点击事件
      await this.setupTrayEventListeners();

      this.isInitialized = true;
      logService.debug(' 系统托盘初始化成功', 'systemTrayService');
    } catch (error) {
      logService.error(' 系统托盘初始化失败:', 'systemTrayService', error);
      throw new Error(`Failed to initialize system tray: ${error}`);
    }
  }

  /**
   * 设置托盘事件监听器
   */
  private async setupTrayEventListeners(): Promise<void> {
    try {
      // 监听托盘菜单点击事件
      await invoke('setup_tray_event_listener');
      
      // 注册事件处理器（保存 unlisten，避免反复开关托盘后累积重复监听）
      const { listen } = await import('@tauri-apps/api/event');

      this.clearTrayEventListeners();
      // 每注册成功一个就立即保存 unlisten：第二个注册失败时第一个也能被回收
      const unlistenMenu = await listen('tray-menu-click', (event) => {
        this.handleTrayMenuClick(event.payload as string);
      });
      this.trayEventUnlistens.push(unlistenMenu);
      const unlistenIcon = await listen('tray-icon-click', () => {
        this.handleTrayIconClick();
      });
      this.trayEventUnlistens.push(unlistenIcon);

    } catch (error) {
      this.clearTrayEventListeners();
      logService.error(' 设置托盘事件监听器失败:', 'systemTrayService', error);
      throw error;
    }
  }

  /** 移除托盘事件监听（幂等） */
  private clearTrayEventListeners(): void {
    for (const unlisten of this.trayEventUnlistens.splice(0)) {
      try {
        unlisten();
      } catch (err) {
        logService.warn('移除托盘事件监听失败:', 'systemTrayService', err);
      }
    }
  }

  /**
   * 重启当前选中设备
   * 后端 reboot_device 的签名是 (serial: String, mode: String)，
   * 托盘菜单只携带目标模式，序列号需从设备状态中取，否则反序列化会失败。
   */
  private async rebootActiveDevice(mode: 'system' | 'bootloader' | 'recovery'): Promise<void> {
    const serial = useDeviceStore.getState().selectedDevice?.serial;
    if (!serial) {
      logService.warn(`托盘重启失败：当前没有选中设备 (mode=${mode})`, 'systemTrayService');
      return;
    }
    try {
      await invoke('reboot_device', { serial, mode });
    } catch (e) {
      logService.error(`托盘重启设备失败 (mode=${mode}):`, 'systemTrayService', e);
    }
  }

  /**
   * 处理托盘菜单点击
   */
  private async handleTrayMenuClick(menuId: string): Promise<void> {
    try {
      logService.debug(` 托盘菜单点击事件: ${menuId}`, 'systemTrayService');
      
      switch (menuId) {
        case 'show':
        case 'custom-show':
        case '显示主页面':
        case '显示主界面':
        case '显示窗口':
          await this.showWindow();
          break;
        case 'hide':
        case 'custom-hide':
          await this.hideWindow();
          break;
        case 'reboot_sys':
        case 'custom-reboot_sys':
          await this.rebootActiveDevice('system');
          break;
        case 'reboot_bootloader':
        case 'custom-reboot_bootloader':
          await this.rebootActiveDevice('bootloader');
          break;
        case 'reboot_recovery':
        case 'custom-reboot_recovery':
          await this.rebootActiveDevice('recovery');
          break;
        case 'exit':
        case 'custom-exit':
        case '退出程序':
        case '退出应用':
        case '退出玩机管家':
          await this.performGracefulExit(0);
          break;
        default: {
          const id = String(menuId || '');
          if (id.includes('退出') || id.includes('exit')) {
            await this.performGracefulExit(0);
          } else if (id.includes('显示') || id.includes('show')) {
            await this.showWindow();
          } else {
            logService.warn(`未识别的托盘菜单ID: ${menuId}`, 'systemTrayService');
          }
          break;
        }
      }
    } catch (error) {
      logService.error(' 处理托盘菜单点击失败:', 'systemTrayService', error);
    }
  }

  /**
   * 处理托盘图标点击
   */
  private async handleTrayIconClick(): Promise<void> {
    try {
      await this.ensureWindowInitialized();
      if (!this.currentWindow) {
        logService.warn('无法获取窗口对象，跳过托盘图标点击处理', 'systemTrayService');
        return;
      }
      
      // Windows 上最小化的窗口 isVisible() 仍为 true，
      // 必须把 isMinimized/isFocused 一并纳入判断，否则点托盘会把最小化窗口直接藏掉。
      const isVisible = await this.currentWindow.isVisible();
      const isMinimized = await this.currentWindow.isMinimized();
      const isFocused = await this.currentWindow.isFocused();
      if (isVisible && !isMinimized && isFocused) {
        await this.hideWindow();
      } else {
        await this.showWindow();
      }
    } catch (error) {
      logService.error(' 处理托盘图标点击失败:', 'systemTrayService', error);
    }
  }

  /**
   * 显示窗口
   */
  async showWindow(): Promise<void> {
    try {
      await this.ensureWindowInitialized();
      if (!this.currentWindow) {
        throw new Error('无法获取窗口对象');
      }
      
      // 顺序：先解除最小化再显示，否则最小化窗口回不到前台
      await this.currentWindow.unminimize();
      await this.currentWindow.show();
      await this.currentWindow.setFocus();
      logService.debug(' 窗口已显示', 'systemTrayService');
    } catch (error) {
      logService.error(' 显示窗口失败:', 'systemTrayService', error);
      throw error;
    }
  }

  /**
   * 隐藏窗口
   */
  async hideWindow(): Promise<void> {
    try {
      await this.ensureWindowInitialized();
      if (!this.currentWindow) {
        throw new Error('无法获取窗口对象');
      }
      
      await this.currentWindow.hide();
      logService.debug(' 窗口已隐藏到托盘', 'systemTrayService');
    } catch (error) {
      logService.error(' 隐藏窗口失败:', 'systemTrayService', error);
      throw error;
    }
  }

  /**
   * 最小化到托盘
   */
  async minimizeToTray(): Promise<void> {
    try {
      if (!this.isInitialized) {
        await this.initialize();
      }
      await this.ensureMainWindowCloseInterceptor();
      await this.hideWindow();
    } catch (error) {
      logService.error(' 最小化到托盘失败:', 'systemTrayService', error);
      throw error;
    }
  }

  /**
   * 统一处理主窗口关闭请求（TitleBar 关闭按钮与系统 Alt+F4 共用唯一入口）：
   * - 开启关闭确认提示时：先前置弹窗询问「最小化到托盘」或「直接退出」
   * - 已关闭确认提示时：严格按软件设置执行最小化到托盘或直接退出进程
   */
  async requestMainWindowClose(): Promise<void> {
    if (this.isExiting) {
      return;
    }

    const { config, setCloseConfirmDialogOpen } = useAppStore.getState();
    const shouldPrompt = config.closeConfirmEnabled ?? true;

    logService.info(
      `收到关闭主窗口请求 (prompt=${shouldPrompt}, tray=${config.systemTrayEnabled}, minimizeToTray=${config.minimizeToTrayOnClose})`,
      'systemTrayService',
    );

    if (shouldPrompt) {
      try {
        await this.showWindow();
      } catch (err) {
        logService.warn('弹窗前前置主窗口失败:', 'systemTrayService', err);
      }
      setCloseConfirmDialogOpen(true);
      return;
    }

    if (config.systemTrayEnabled && config.minimizeToTrayOnClose) {
      await this.minimizeToTray();
    } else {
      await this.exitApplication();
    }
  }

  /**
   * 为主窗口注册全局关闭拦截器（无论托盘是否开启都保持生效，避免 Alt+F4 绕过关闭逻辑）
   */
  async ensureMainWindowCloseInterceptor(): Promise<void> {
    if (this.mainCloseUnlisten) {
      return;
    }
    if (this.interceptorSetupPromise) {
      return this.interceptorSetupPromise;
    }

    this.interceptorSetupPromise = (async () => {
      try {
        if (typeof window === 'undefined' || !isTauri()) {
          return;
        }
        await this.ensureWindowInitialized();
        if (!this.currentWindow || this.currentWindow.label !== 'main') {
          return;
        }
        this.mainCloseUnlisten = await this.currentWindow.onCloseRequested(
          async (event: { preventDefault: () => void }) => {
            if (this.isExiting) {
              return;
            }
            event.preventDefault();
            await this.requestMainWindowClose();
          },
        );
        logService.debug('已注册主窗口全局关闭拦截器', 'systemTrayService');
      } catch (error) {
        logService.error('注册主窗口关闭拦截器失败:', 'systemTrayService', error);
      } finally {
        this.interceptorSetupPromise = null;
      }
    })();

    return this.interceptorSetupPromise;
  }

  /**
   * 退出应用
   */
  async exitApplication(): Promise<void> {
    await this.performGracefulExit(0);
  }

  /**
   * 清理资源
   */
  async cleanup(): Promise<void> {
    try {
      if (this.isInitialized) {
        logService.debug(' 开始清理系统托盘资源...', 'systemTrayService');
        
        // 仅移除托盘相关监听，保留主窗口关闭拦截器
        this.clearTrayEventListeners();
        
        // 销毁托盘
        try {
          await invoke('destroy_system_tray');
        } catch (destroyError) {
          logService.warn(' 销毁托盘时出现警告:', 'systemTrayService', destroyError);
        }
        
        this.isInitialized = false;
        this.closeToTrayEnabled = false;
        logService.debug(' 系统托盘已清理', 'systemTrayService');
      }
    } catch (error) {
      logService.error(' 清理系统托盘失败:', 'systemTrayService', error);
      // 即使清理失败，也要重置状态
      this.isInitialized = false;
      this.closeToTrayEnabled = false;
    }
  }

  /**
   * 检查是否已初始化
   */
  isReady(): boolean {
    return this.isInitialized;
  }

  /**
   * 检查系统是否支持托盘功能
   *
   * 注意：Tauri 2 默认不会注入 `window.__TAURI__`（那是 Tauri 1 开启
   * withGlobalTauri 后才有的全局对象），这里必须用官方的 isTauri() 判定，
   * 再向后端确认平台能力，避免把正常的桌面环境误判为「不支持托盘」。
   */
  async isSystemTraySupported(): Promise<boolean> {
    try {
      if (typeof window === 'undefined' || !isTauri()) {
        return false;
      }

      try {
        return await invoke<boolean>('is_system_tray_supported');
      } catch (err) {
        // 旧版本后端没有该命令时，退化为「在 Tauri 桌面环境内即视为支持」
        logService.warn('后端托盘能力探测失败，回退到环境判定:', 'systemTrayService', err);
        return true;
      }
    } catch (error) {
      logService.error('检查系统托盘支持时出错:', 'systemTrayService', error);
      return false;
    }
  }

  /**
   * 设置窗口关闭时的处理行为
   */
  async setupWindowCloseHandler(enabled: boolean): Promise<void> {
    try {
      if (!this.isInitialized) {
        throw new Error('系统托盘服务未初始化');
      }

      this.closeToTrayEnabled = enabled;
      await this.ensureMainWindowCloseInterceptor();

      // 通知后端更新关闭行为
      await invoke('set_window_close_behavior', { 
        minimizeToTray: enabled 
      });

      logService.debug(` 窗口关闭处理器已设置: ${enabled ? '最小化到托盘' : '直接退出'}`, 'systemTrayService');
    } catch (error) {
      logService.error(' 设置窗口关闭处理器失败:', 'systemTrayService', error);
      throw error;
    }
  }

  /**
   * 更新托盘菜单
   */
  async updateTrayMenu(menuItems: TrayMenuItem[]): Promise<void> {
    try {
      if (!this.isInitialized) {
        throw new Error('系统托盘服务未初始化');
      }

      await invoke('update_tray_menu', { menuItems });
      logService.debug(' 托盘菜单已更新', 'systemTrayService');
    } catch (error) {
      logService.error(' 更新托盘菜单失败:', 'systemTrayService', error);
      throw error;
    }
  }

  /**
   * 更新托盘提示文本
   */
  async updateTrayTooltip(tooltip: string): Promise<void> {
    try {
      if (!this.isInitialized) {
        throw new Error('系统托盘服务未初始化');
      }

      await invoke('update_tray_tooltip', { tooltip });
      logService.debug(' 托盘提示已更新', 'systemTrayService');
    } catch (error) {
      logService.error(' 更新托盘提示失败:', 'systemTrayService', error);
      throw error;
    }
  }
}

// 导出单例实例
let systemTrayServiceInstance: SystemTrayService | null = null;

export const systemTrayService = (): SystemTrayService => {
  if (!systemTrayServiceInstance) {
    systemTrayServiceInstance = SystemTrayService.getInstance();
  }
  return systemTrayServiceInstance;
};