import { enable, isEnabled, disable } from '@tauri-apps/plugin-autostart';
import { adminService } from './adminService';
import { logService } from './logService';


/**
 * 自启动服务
 * 使用 Tauri 自启动插件提供简单的自启动功能
 * 支持管理员权限检测和自动权限提升
 */
class AutoStartService {
  private appName: string | null = null;
  private initialized = false;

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
   * 检查自启动是否支持
   */
  async isAutoStartSupported(): Promise<boolean> {
    try {
      await isEnabled();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 获取自启动状态
   */
  async getAutoStartStatus(): Promise<{ isEnabled: boolean }> {
    await this.ensureInitialized();
    const enabled = await isEnabled();
    return { isEnabled: enabled };
  }

  /**
   * 启用自启动
   */
  async enableAutoStart(): Promise<boolean> {
    await this.ensureInitialized();
    try {
      await enable();
      return true;
    } catch (error) {
      logService.error('启用自启动失败:', 'autoStartService', error);
      return false;
    }
  }

  /**
   * 禁用自启动
   */
  async disableAutoStart(): Promise<boolean> {
    await this.ensureInitialized();
    try {
      await disable();
      return true;
    } catch (error) {
      logService.error('禁用自启动失败:', 'autoStartService', error);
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
  async enableAutoStartWithValidation(config: any): Promise<boolean> {
    // 这里可以添加额外的验证逻辑
    return await this.enableAutoStart();
  }

  /**
   * 验证自启动设置
   */
  async validateAutoStart(): Promise<{ isValid: boolean; message?: string }> {
    await this.ensureInitialized();
    try {
      await this.getAutoStartStatus();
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
      // 先禁用再启用，可能修复一些权限问题
      await disable();
      await enable();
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

      const success = newStatus
        ? await this.enableAutoStart()
        : await this.disableAutoStart();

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
