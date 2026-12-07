/**
 * React 错误检查与修复工具
 * 提供真实可用的启动期检查：React 版本一致性、安全配置初始化。
 */

import { SecurityConfigManager } from '../config/securityConfig';
import { logService } from '../services/logService';


/**
 * React依赖版本检查器
 */
export class ReactDependencyChecker {
  /**
   * 检查React版本一致性
   */
  static async checkReactVersions(): Promise<{
    isConsistent: boolean;
    versions: Record<string, string>;
    issues: string[];
  }> {
    const issues: string[] = [];
    const versions: Record<string, string> = {};

    try {
      // 检查React版本
      const React = await import('react');
      versions.react = React.version || 'unknown';

      // 检查ReactDOM版本
      const ReactDOM = await import('react-dom');
      versions.reactDOM = ReactDOM.version || 'unknown';

      // 检查版本一致性
      if (versions.react !== versions.reactDOM) {
        issues.push(`React版本不一致: React ${versions.react} vs ReactDOM ${versions.reactDOM}`);
      }

      // 检查是否有多个React实例
      if (typeof window !== 'undefined') {
        const reactInstances = (window as any).__REACT_DEVTOOLS_GLOBAL_HOOK__?.renderers;
        if (reactInstances && Object.keys(reactInstances).length > 1) {
          issues.push('检测到多个React实例，可能导致Hook错误');
        }
      }

      return {
        isConsistent: issues.length === 0,
        versions,
        issues
      };
    } catch (_error) {
      issues.push(`版本检查失败: `);
      return {
        isConsistent: false,
        versions,
        issues
      };
    }
  }
}

/**
 * 安全配置初始化管理器
 */
export class SecurityInitializationManager {
  private static isInitializing = false;
  private static initializationPromise: Promise<void> | null = null;

  /**
   * 安全地初始化SecurityConfigManager
   */
  static async safeInitialize(): Promise<void> {
    // 防止重复初始化
    if (this.isInitializing) {
      return this.initializationPromise || Promise.resolve();
    }

    if (SecurityConfigManager.getInstance().isConfigInitialized()) {
      logService.debug(' SecurityConfigManager 已经初始化', 'reactErrorFix');
      return Promise.resolve();
    }

    this.isInitializing = true;

    this.initializationPromise = this.performInitialization();

    try {
      await this.initializationPromise;
    } finally {
      this.isInitializing = false;
      this.initializationPromise = null;
    }
  }

  private static async performInitialization(): Promise<void> {
    try {
      logService.debug(' 开始安全配置初始化...', 'reactErrorFix');

      const securityConfig = SecurityConfigManager.getInstance();
      await securityConfig.initialize();

      logService.debug(' 安全配置初始化完成', 'reactErrorFix');
    } catch (error) {
      logService.error(' 安全配置初始化失败:', 'reactErrorFix', error);
      // 如实抛出，由调用方决定如何处理，不做无消费者的假降级
      throw error;
    }
  }

  /**
   * 检查初始化状态
   */
  static isInitialized(): boolean {
    return SecurityConfigManager.getInstance().isConfigInitialized();
  }

  /**
   * 等待初始化完成
   */
  static async waitForInitialization(timeout: number = 10000): Promise<boolean> {
    const startTime = Date.now();

    while (!SecurityConfigManager.getInstance().isConfigInitialized() && (Date.now() - startTime) < timeout) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    return SecurityConfigManager.getInstance().isConfigInitialized();
  }
}

/**
 * 综合错误修复器
 */
export class ReactErrorFixer {
  /**
   * 执行所有检查
   */
  static async performAllChecks(): Promise<{
    success: boolean;
    results: {
      versionCheck: boolean;
      securityInit: boolean;
    };
    issues: string[];
  }> {
    const issues: string[] = [];
    const results = {
      versionCheck: true,
      securityInit: true
    };

    try {
      // 1. 检查React版本一致性
      logService.debug(' 检查React版本一致性...', 'reactErrorFix');
      const versionCheck = await ReactDependencyChecker.checkReactVersions();
      if (!versionCheck.isConsistent) {
        results.versionCheck = false;
        issues.push(...versionCheck.issues);
      }

      // 2. 初始化安全配置
      logService.debug(' 初始化安全配置...', 'reactErrorFix');
      try {
        await SecurityInitializationManager.safeInitialize();
      } catch (error) {
        results.securityInit = false;
        issues.push(`安全配置初始化失败: ${error}`);
      }

      const success = results.versionCheck && results.securityInit;

      if (success) {
        logService.debug(' 所有React错误检查通过', 'reactErrorFix');
      } else {
        logService.warn(' 发现React错误问题:', 'reactErrorFix', issues);
      }

      return { success, results, issues };
    } catch (error) {
      issues.push(`错误检查过程失败: ${error}`);
      return {
        success: false,
        results: {
          versionCheck: false,
          securityInit: false
        },
        issues
      };
    }
  }

  /**
   * 自动修复已知问题
   */
  static async autoFix(): Promise<void> {
    logService.debug(' 开始自动修复React错误...', 'reactErrorFix');

    try {
      // 确保安全配置初始化
      await SecurityInitializationManager.safeInitialize();

      logService.debug(' 自动修复完成', 'reactErrorFix');
    } catch (error) {
      logService.error(' 自动修复失败:', 'reactErrorFix', error);
      throw error;
    }
  }
}

export default ReactErrorFixer;
