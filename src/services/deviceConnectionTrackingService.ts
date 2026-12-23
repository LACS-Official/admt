/**
 * 设备连接追踪服务
 * 根据API使用指南实现设备连接统计功能
 * 无需API Key认证，实现IP级别频率限制
 */

import { invoke } from '@tauri-apps/api/core';
import { usePrivacyConsentStore } from '../stores/privacyConsentStore';
import { SecurityConfigManager } from '../config/securityConfig';
import { tauriHttpService } from './tauriHttpService';
import { logService } from './logService';


// 设备连接数据接口
interface DeviceConnectionData {
  deviceSerial: string;
  softwareId: number;
  userDeviceFingerprint: string;
  deviceBrand?: string;
  deviceModel?: string;
  osVersion?: string;
  osPlatform?: string; // 发起连接的桌面端运行系统：windows/macos/linux/android
}

// API响应接口
interface ApiResponse {
  success: boolean;
  data?: any;
  message?: string;
  error?: string;
}

// 设备指纹接口
interface DetailedDeviceFingerprint {
  fingerprint: string;
  os: string;
  arch: string;
  hostname: string;
  timestamp: number;
}

/**
 * 设备连接追踪服务类
 */
export class DeviceConnectionTrackingService {
  private static instance: DeviceConnectionTrackingService | null = null;
  private isInitialized = false;
  private deviceFingerprint: string | null = null;
  private osPlatform: string | null = null; // 运行系统（来自设备指纹）
  private lastRequestTime = 0;
  private reportedSerials = new Set<string>(); // 记录已上报的序列号，防止重复访问API
  private readonly RATE_LIMIT_INTERVAL = 10000; // 10秒频率限制

  private constructor() {}

  /**
   * 获取服务实例（单例模式）
   */
  public static getInstance(): DeviceConnectionTrackingService {
    if (!DeviceConnectionTrackingService.instance) {
      DeviceConnectionTrackingService.instance = new DeviceConnectionTrackingService();
    }
    return DeviceConnectionTrackingService.instance;
  }

  /**
   * 初始化服务
   */
  public async initialize(): Promise<void> {
    if (this.isInitialized) {
      return;
    }

    try {
      logService.debug(' 初始化设备连接追踪服务...', 'deviceConnectionTrackingService');
      
      // 生成设备指纹
      await this.generateDeviceFingerprint();
      
      this.isInitialized = true;
      logService.debug(' 设备连接追踪服务初始化完成', 'deviceConnectionTrackingService');
    } catch (error) {
      logService.error(' 设备连接追踪服务初始化失败:', 'deviceConnectionTrackingService', error);
      throw error;
    }
  }

  /**
   * 同步当前在线设备序列号：把已断开的设备从「已上报」集合移除。
   * 既避免集合无限增长，也让同一设备断开重连后能重新上报。
   */
  public syncActiveSerials(activeSerials: string[]): void {
    if (this.reportedSerials.size === 0) return;
    const active = new Set(activeSerials);
    for (const serial of Array.from(this.reportedSerials)) {
      if (!active.has(serial)) {
        this.reportedSerials.delete(serial);
      }
    }
  }

  /**
   * 记录设备连接
   */
  public async recordDeviceConnection(connectionData: Omit<DeviceConnectionData, 'userDeviceFingerprint' | 'softwareId'>): Promise<void> {
    try {
      // 检查是否已初始化
      if (!this.isInitialized) {
        await this.initialize();
      }

      // 检查用户是否同意隐私政策
      if (!this.canCollectData()) {
        logService.debug(' 用户未同意数据收集，跳过设备连接记录', 'deviceConnectionTrackingService');
        return;
      }

      // 检查该设备是否已在此会话中成功上报
      if (this.reportedSerials.has(connectionData.deviceSerial)) {
        logService.debug(` 设备 ${connectionData.deviceSerial} 已在此会话中成功上报，跳过重复访问`, 'deviceConnectionTrackingService');
        return;
      }

      // 检查频率限制 (IP级别/整体频率)
      if (!this.checkRateLimit()) {
        logService.debug('⏰ 频率限制：距离上次请求不足10秒，跳过本次设备统计', 'deviceConnectionTrackingService');
        return;
      }

      logService.debug(' 开始记录设备连接...', 'deviceConnectionTrackingService', connectionData.deviceSerial);

      // 获取安全配置
      const securityConfig = SecurityConfigManager.getInstance();
      const config = securityConfig.getConfig();

      // 准备连接数据
      const fullConnectionData: DeviceConnectionData = {
        ...connectionData,
        softwareId: config.software_id,
        userDeviceFingerprint: this.deviceFingerprint!,
        osPlatform: this.osPlatform || undefined,
      };

      // 发送数据到API
      const success = await this.sendConnectionData(fullConnectionData);

      if (success) {
        this.lastRequestTime = Date.now();
        this.reportedSerials.add(connectionData.deviceSerial); // 标记为已成功上报
        logService.debug(' 设备连接记录发送成功', 'deviceConnectionTrackingService');
      } else {
        logService.warn(' 设备连接记录发送失败，但不影响应用正常使用', 'deviceConnectionTrackingService');
      }

    } catch (error) {
      logService.error(' 记录设备连接失败:', 'deviceConnectionTrackingService', error);
      // 不抛出错误，避免影响应用正常功能
    }
  }

  /**
   * 检查是否可以收集数据
   */
  private canCollectData(): boolean {
    const privacyStore = usePrivacyConsentStore.getState();
    
    // 检查用户是否已完成隐私设置并同意数据收集
    const hasConsent = privacyStore.hasCompletedPrivacySetup &&
                      privacyStore.hasAcceptedPrivacyPolicy &&
                      privacyStore.hasAcceptedUserAgreement &&
                      privacyStore.hasAcceptedDataCollection;

    // 检查是否允许收集设备数据
    const canCollectDevice = privacyStore.canCollectDeviceData();

    logService.debug(' 设备连接数据收集权限检查:', 'deviceConnectionTrackingService', {
      hasConsent,
      canCollectDevice,
      canCollect: hasConsent && canCollectDevice
    });

    return hasConsent && canCollectDevice;
  }

  /**
   * 检查频率限制
   */
  private checkRateLimit(): boolean {
    const now = Date.now();
    const timeSinceLastRequest = now - this.lastRequestTime;
    
    logService.debug('⏰ 频率限制检查:', 'deviceConnectionTrackingService', {
      timeSinceLastRequest,
      rateLimit: this.RATE_LIMIT_INTERVAL,
      canSend: timeSinceLastRequest >= this.RATE_LIMIT_INTERVAL
    });

    return timeSinceLastRequest >= this.RATE_LIMIT_INTERVAL;
  }

  /**
   * 发送连接数据到API
   */
  private async sendConnectionData(data: DeviceConnectionData): Promise<boolean> {
    try {
      const endpoint = '/api/user-behavior/device-connections';
      
      // 环境检测和调试信息
      const isDev = import.meta.env.DEV;
      const environment = isDev ? 'development' : 'production';
      
      logService.debug(` [设备连接统计] 环境: ${environment}, 请求: POST ${endpoint}`, 'deviceConnectionTrackingService');

      // 根据API文档，只发送必需的字段（含运行系统维度）
      const apiData = {
        deviceSerial: data.deviceSerial,
        softwareId: data.softwareId,
        userDeviceFingerprint: data.userDeviceFingerprint,
        osPlatform: data.osPlatform
      };

      logService.debug(' 发送设备连接数据到端点:', 'deviceConnectionTrackingService', endpoint);
      logService.debug(' 连接数据:', 'deviceConnectionTrackingService', {
        deviceSerial: apiData.deviceSerial,
        softwareId: apiData.softwareId,
        userDeviceFingerprint: apiData.userDeviceFingerprint.substring(0, 8) + '...'
      });

      // 准备请求头
      const extraHeaders: Record<string, string> = {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'X-App-Environment': environment,
      };
      
      // 在生产环境中添加额外的头部
      if (!isDev) {
        extraHeaders['X-Build-Type'] = 'production';
      }
      
      // 使用tauriHttpService发送POST请求到设备连接统计API
      const response = await tauriHttpService.post<ApiResponse>(endpoint, apiData, {
        timeout: 10000,
        headers: extraHeaders
      });

      if (!response.success) {
        if (response.error?.includes('429')) {
          // 处理频率限制错误
          logService.warn(`⏰ 服务器频率限制，建议等待10秒后重试`, 'deviceConnectionTrackingService');
        }
        throw new Error(response.error || '服务器返回错误');
      }

      logService.debug(` [设备连接统计] 请求成功`, 'deviceConnectionTrackingService');
      logService.debug(' 设备连接数据发送成功:', 'deviceConnectionTrackingService', response.data?.message || '成功');
      return true;

    } catch (error) {
      logService.error(' 发送设备连接数据失败:', 'deviceConnectionTrackingService', error);
      return false;
    }
  }

  /**
   * 生成设备指纹
   */
  private async generateDeviceFingerprint(): Promise<void> {
    try {
      // 调用Tauri命令获取设备指纹
      const fingerprint: DetailedDeviceFingerprint = await invoke('get_detailed_device_fingerprint');
      this.deviceFingerprint = fingerprint.fingerprint;
      this.osPlatform = fingerprint.os || null;

      logService.debug(' 设备指纹生成成功:', 'deviceConnectionTrackingService', this.deviceFingerprint.substring(0, 8) + '...');
    } catch (error) {
      logService.error(' 生成设备指纹失败:', 'deviceConnectionTrackingService', error);
      // 使用备用方案生成简单指纹
      this.deviceFingerprint = this.generateFallbackFingerprint();
      this.osPlatform = (navigator as any).userAgentData?.platform || navigator.platform || null;
      logService.debug(' 使用备用设备指纹:', 'deviceConnectionTrackingService', this.deviceFingerprint.substring(0, 8) + '...');
    }
  }

  /**
   * 生成备用设备指纹
   */
  private generateFallbackFingerprint(): string {
    const userAgent = navigator.userAgent;
    const platform = (navigator as any).userAgentData?.platform || 'unknown';
    const language = navigator.language;
    const timestamp = Date.now();
    
    const data = `${userAgent}-${platform}-${language}-${timestamp}`;
    return this.simpleHash(data);
  }

  /**
   * 简单哈希函数
   */
  private simpleHash(str: string): string {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // 转换为32位整数
    }
    return Math.abs(hash).toString(36);
  }

  /**
   * 获取服务状态
   */
  public getServiceInfo() {
    return {
      isInitialized: this.isInitialized,
      hasDeviceFingerprint: !!this.deviceFingerprint,
      lastRequestTime: this.lastRequestTime,
      canCollectData: this.canCollectData(),
      rateLimitRemaining: Math.max(0, this.RATE_LIMIT_INTERVAL - (Date.now() - this.lastRequestTime))
    };
  }

  /**
   * 重置频率限制（用于测试）
   */
  public resetRateLimit(): void {
    this.lastRequestTime = 0;
    logService.debug(' 频率限制已重置', 'deviceConnectionTrackingService');
  }
}

// 导出服务实例
export const deviceConnectionTrackingService = DeviceConnectionTrackingService.getInstance();
