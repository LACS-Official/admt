import { invoke } from "@tauri-apps/api/core";
import { adminService } from './adminService';
import { logService } from './logService';
import type { AutoStartMethod } from '../types/app';

export interface AutoStartState {
  enabled: boolean;
  method: AutoStartMethod;
  supportedMethods: AutoStartMethod[];
  path?: string | null;
}

const DEFAULT_METHOD: AutoStartMethod = "taskScheduler";

/**
 * 自启动服务
 * 统一通过后端命令读写开机自启动：
 * Windows 支持任务计划 / 注册表 Run 项 / 启动文件夹三种方式；
 * macOS / Linux 沿用 autostart 插件的系统默认方式。
 */
class AutoStartService {
  private appName: string | null = null;
  private initialized = false;
  private preferredMethod: AutoStartMethod = DEFAULT_METHOD;

  /**
   * 初始化自启动服务
   * @param appName 应用名称
   */
  async initialize(appName?: string): Promise<void> {
    this.appName = appName ?? 'ADMT';
    this.initialized = true;
  }

  /**
   * 检查自启动是否已就绪
   */
  isReady(): boolean {
    return this.initialized && this.appName !== null;
  }

  /**
   * 懒初始化：外部未显式初始化时自动初始化，避免调用顺序问题
   */
  private async ensureInitialized(): Promise<void> {
    if (!this.isReady()) {
      await this.initialize(this.appName ?? 'ADMT');
    }
  }

  /**
   * 读取后端自启动状态
   */
  async getAutoStartState(): Promise<AutoStartState> {
    await this.ensureInitialized();
    const state = await invoke<AutoStartState>("get_autostart_state");
    if (state.enabled) {
      this.preferredMethod = state.method;
    }
    return state;
  }

  /**
   * 设置自启动开关或切换方式；可选 method 指定方式
   */
  async applyAutoStart(enabled: boolean, method?: AutoStartMethod): Promise<AutoStartState> {
    await this.ensureInitialized();
    const target = method ?? this.preferredMethod;
    try {
      const state = await invoke<AutoStartState>("apply_autostart", { enabled, method: target });
      if (state.method) {
        this.preferredMethod = state.method;
      }
      return state;
    } catch (error) {
      logService.error(`设置自启动失败(method=${target}):`, 'autoStartService', error);
      throw error;
    }
  }

  /**
   * 检查自启动是否支持
   */
  async isAutoStartSupported(): Promise<boolean> {
    try {
      const state = await this.getAutoStartState();
      return state.supportedMethods.length > 0;
    } catch (error) {
      logService.error('检查自启动支持失败:', 'autoStartService', error);
      return false;
    }
  }

  /**
   * 获取自启动状态
   */
  async getAutoStartStatus(): Promise<{ isEnabled: boolean }> {
    await this.ensureInitialized();
    try {
      const state = await this.getAutoStartState();
      return { isEnabled: state.enabled };
    } catch (error) {
      logService.error('读取自启动状态失败:', 'autoStartService', error);
      return { isEnabled: false };
    }
  }

  /**
   * 启用自启动
   */
  async enableAutoStart(method?: AutoStartMethod): Promise<boolean> {
    try {
      await this.applyAutoStart(true, method ?? this.preferredMethod);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 禁用自启动
   */
  async disableAutoStart(): Promise<boolean> {
    try {
      await this.applyAutoStart(false, this.preferredMethod);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 切换自启动状态
   */
  async toggleAutoStart(): Promise<boolean> {
    await this.ensureInitialized();
    const currentStatus = await this.getAutoStartStatus();
    if (currentStatus.isEnabled) {
      return await this.disableAutoStart();
    } else {
      return await this.enableAutoStart();
    }
  }

  /**
   * 启用自启动（带验证）
   */
  async enableAutoStartWithValidation(_config?: any, method?: AutoStartMethod): Promise<boolean> {
    return await this.enableAutoStart(method);
  }

  /**
   * 验证自启动设置
   */
  async validateAutoStart(): Promise<{ isValid: boolean; message?: string }> {
    await this.ensureInitialized();
    try {
      await this.getAutoStartState();
      return { isValid: true };
    } catch (error) {
      return { isValid: false, message: `自启动验证失败: ${error}` };
    }
  }

  /**
   * 修复自启动
   */
  async repairAutoStart(): Promise<boolean> {
    await this.ensureInitialized();
    try {
      await this.applyAutoStart(false);
      await this.applyAutoStart(true);
      return true;
    } catch (error) {
      logService.error('修复自启动失败:', 'autoStartService', error);
      return false;
    }
  }

  /**
   * 获取自启动配置
   */
  async getAutoStartConfig(): Promise<any> {
    await this.ensureInitialized();
    return {
      appName: this.appName,
      status: await this.getAutoStartStatus(),
    };
  }

  /**
   * 智能自启动管理（自动处理管理员权限）
   */
  async smartToggleAutoStart(): Promise<{
    success: boolean;
    needsAdmin: boolean;
    message: string;
  }> {
    try {
      const isAdmin = await adminService.isAdmin();

      if (!isAdmin) {
        return {
          success: false,
          needsAdmin: true,
          message: '切换自启动需要管理员权限，请以管理员身份运行应用'
        };
      }

      const currentStatus = await this.getAutoStartStatus();
      const newStatus = !currentStatus.isEnabled;

      let success = false;
      try {
        await this.applyAutoStart(newStatus, this.preferredMethod);
        success = true;
      } catch {
        success = false;
      }

      return {
        success,
        needsAdmin: false,
        message: success
          ? `自启动已${newStatus ? '启用' : '禁用'}`
          : `自启动${newStatus ? '启用' : '禁用'}失败，请检查权限设置`
      };
    } catch (error) {
      logService.error('智能切换自启动失败:', 'autoStartService', error);
      return {
        success: false,
        needsAdmin: false,
        message: `自启动切换失败: ${error}`
      };
    }
  }
}

// 导出单例实例
export const autoStartService = new AutoStartService();
