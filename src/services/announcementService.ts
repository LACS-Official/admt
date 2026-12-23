/**
 * 公告服务
 * 负责获取和管理应用公告
 */

import { SecurityConfigManager } from '../config/securityConfig';
import { Announcement, AnnouncementResponse } from '../types/app';
import { tauriHttpService } from './tauriHttpService';
import { getSoftwareId } from '../config/api';
import { logService } from './logService';

export interface AnnouncementQueryParams {
  page?: number;
  limit?: number;
  type?: 'all' | 'general' | 'update' | 'security' | 'maintenance';
  priority?: 'all' | 'low' | 'normal' | 'high' | 'urgent';
  isPublished?: boolean;
  sortBy?: 'publishedAt' | 'priority' | 'title';
  sortOrder?: 'asc' | 'desc';
}

export class AnnouncementService {
  private static instance: AnnouncementService;
  private configManager: SecurityConfigManager;
  private cache: Map<string, { data: AnnouncementResponse; timestamp: number }> = new Map();
  private pendingRequests: Map<string, Promise<AnnouncementResponse>> = new Map();
  private readonly CACHE_TTL = 5 * 60 * 1000; // 5分钟缓存

  // ===== 本地未读检测（公告 API 保持不变，仅本地记录已读状态） =====
  private static readonly READ_IDS_STORAGE_KEY = 'admt_announcement_read_ids';
  private static readonly READ_IDS_MAX = 200;
  /** 仅对最近发布的公告做未读提醒，避免首次启动弹出大量历史公告 */
  private static readonly UNREAD_PROMPT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

  private constructor() {
    this.configManager = SecurityConfigManager.getInstance();
  }

  public static getInstance(): AnnouncementService {
    if (!AnnouncementService.instance) {
      AnnouncementService.instance = new AnnouncementService();
    }
    return AnnouncementService.instance;
  }

  /**
   * 获取公告列表
   */
  public async getAnnouncements(params: AnnouncementQueryParams = {}): Promise<AnnouncementResponse> {
    const cacheKey = JSON.stringify(params);

    // 1. 检查是否有正在进行的相同请求
    if (this.pendingRequests.has(cacheKey)) {
      logService.debug('公告请求已在进行中，合并请求', 'Announcement', { cacheKey });
      return this.pendingRequests.get(cacheKey)!;
    }

    // 2. 检查缓存
    const cached = this.cache.get(cacheKey);
    if (cached) {
      if (Date.now() - cached.timestamp < this.CACHE_TTL) {
        logService.debug('使用缓存的公告数据', 'Announcement');
        return cached.data;
      }
      // 过期条目及时驱逐，避免缓存键空间只增不减
      this.cache.delete(cacheKey);
    }

    // 3. 执行新请求
    const requestPromise = (async () => {
      try {
        logService.debug('开始获取公告列表', 'Announcement', { params });

        await this.configManager.initialize();

        const queryParams = new URLSearchParams({
          page: (params.page || 1).toString(),
          limit: (params.limit || 10).toString(),
          type: params.type || 'all',
          priority: params.priority || 'all',
          isPublished: (params.isPublished !== undefined ? params.isPublished : true).toString(),
          sortBy: params.sortBy || 'publishedAt',
          sortOrder: params.sortOrder || 'desc',
        });

        let softwareId;
        try {
          softwareId = getSoftwareId();
        } catch (error) {
          softwareId = this.configManager.getSoftwareId();
        }
        
        const endpoint = `/app/software/id/${softwareId}/announcements?${queryParams.toString()}`;
        logService.debug('请求公告 API', 'Announcement', { endpoint });

        const response = await tauriHttpService.get<AnnouncementResponse>(endpoint, {
          timeout: 10000,
        });

        if (!response.success || !response.data) {
          throw new Error(response.error || '获取公告失败');
        }

        const data = response.data;
        if (!data.success) {
          throw new Error(`公告API返回错误: ${data.error || '未知错误'}`);
        }

        logService.debug('公告获取成功', 'Announcement');
        
        this.cache.set(cacheKey, { data, timestamp: Date.now() });
        // 简单容量控制：超过 20 条时淘汰最早写入的条目
        if (this.cache.size > 20) {
          const oldestKey = this.cache.keys().next().value;
          if (oldestKey !== undefined) {
            this.cache.delete(oldestKey);
          }
        }
        return data;

      } catch (error) {
        logService.logError('获取公告失败', 'Announcement', error instanceof Error ? error.message : String(error));
        // 如实返回失败语义，由调用方决定降级行为，不把网络失败伪装成「无公告」
        return {
          success: false,
          data: {
            software: { id: this.configManager.getSoftwareId(), name: '玩机管家' },
            announcements: [],
            pagination: { page: params.page || 1, limit: params.limit || 10, total: 0, totalPages: 0 }
          },
          error: error instanceof Error ? error.message : '获取公告失败'
        };
      } finally {
        this.pendingRequests.delete(cacheKey);
      }
    })();

    this.pendingRequests.set(cacheKey, requestPromise);
    return requestPromise;
  }

  /**
   * 获取重要公告（高优先级和紧急公告）
   */
  public async getImportantAnnouncements(): Promise<Announcement[]> {
    try {
      const response = await this.getAnnouncements({
        priority: 'high',
        limit: 5,
        sortBy: 'priority',
        sortOrder: 'desc',
      });

      if (response.success) {
        // 过滤出高优先级和紧急公告
        return response.data.announcements.filter(
          announcement => announcement.priority === 'high' || announcement.priority === 'urgent'
        );
      }

      return [];
    } catch (error) {
      logService.error('获取重要公告失败', 'Announcement', error instanceof Error ? error.message : String(error));
      return [];
    }
  }

  /**
   * 获取最新公告
   */
  public async getLatestAnnouncements(limit: number = 3): Promise<Announcement[]> {
    try {
      const response = await this.getAnnouncements({
        limit,
        sortBy: 'publishedAt',
        sortOrder: 'desc',
      });

      if (response.success) {
        return response.data.announcements;
      }

      return [];
    } catch (error) {
      logService.error('获取最新公告失败', 'Announcement', error instanceof Error ? error.message : String(error));
      return [];
    }
  }

  /**
   * 检查是否有未过期的重要公告
   */
  public async hasImportantAnnouncements(): Promise<boolean> {
    try {
      const announcements = await this.getImportantAnnouncements();
      
      // 检查是否有未过期的重要公告
      const now = new Date();
      const validAnnouncements = announcements.filter(announcement => {
        if (!announcement.expiresAt) {
          return true; // 没有过期时间的公告始终有效
        }
        return new Date(announcement.expiresAt) > now;
      });

      return validAnnouncements.length > 0;
    } catch (error) {
      logService.error('检查重要公告失败', 'Announcement', error instanceof Error ? error.message : String(error));
      return false;
    }
  }

  /**
   * 读取本地已读公告 ID 列表
   */
  public getReadAnnouncementIds(): number[] {
    try {
      const raw = localStorage.getItem(AnnouncementService.READ_IDS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((id): id is number => typeof id === 'number' && Number.isFinite(id));
    } catch (error) {
      logService.logError('读取公告已读状态失败', 'Announcement', error instanceof Error ? error.message : String(error));
      return [];
    }
  }

  /**
   * 判断公告是否已读
   */
  public isAnnouncementRead(id: number): boolean {
    return this.getReadAnnouncementIds().includes(id);
  }

  /**
   * 批量标记公告为已读（本地 localStorage 持久化，上限截断防无限增长）
   */
  public markAnnouncementsAsRead(ids: number[]): void {
    const validIds = ids.filter((id) => Number.isFinite(id));
    if (validIds.length === 0) return;
    try {
      const merged = Array.from(new Set([...this.getReadAnnouncementIds(), ...validIds]));
      const trimmed = merged.slice(-AnnouncementService.READ_IDS_MAX);
      localStorage.setItem(AnnouncementService.READ_IDS_STORAGE_KEY, JSON.stringify(trimmed));
      logService.logDebug(`公告已读状态已保存 (共 ${trimmed.length} 条)`, 'Announcement');
    } catch (error) {
      logService.logError('保存公告已读状态失败', 'Announcement', error instanceof Error ? error.message : String(error));
    }
  }

  /**
   * 获取未读公告：过滤本地已读与已过期，仅提醒最近发布的公告
   * 复用现有 getAnnouncements 接口（含缓存与请求合并），不新增网络请求面
   */
  public async getUnreadAnnouncements(limit: number = 10): Promise<Announcement[]> {
    try {
      const response = await this.getAnnouncements({
        limit,
        isPublished: true,
        sortBy: 'publishedAt',
        sortOrder: 'desc',
      });
      if (!response.success) return [];

      const now = Date.now();
      return response.data.announcements.filter((announcement) => {
        if (this.isAnnouncementRead(announcement.id)) return false;
        if (announcement.expiresAt && new Date(announcement.expiresAt).getTime() < now) return false;
        return new Date(announcement.publishedAt).getTime() >= now - AnnouncementService.UNREAD_PROMPT_WINDOW_MS;
      });
    } catch (error) {
      logService.logError('获取未读公告失败', 'Announcement', error instanceof Error ? error.message : String(error));
      return [];
    }
  }

  /**
   * 格式化公告内容（支持多语言）
   */
  public formatAnnouncement(announcement: Announcement, language: string = 'zh-CN'): {
    title: string;
    content: string;
  } {
    const isEnglish = language.startsWith('en');
    
    return {
      title: (isEnglish && announcement.titleEn) ? announcement.titleEn : announcement.title,
      content: (isEnglish && announcement.contentEn) ? announcement.contentEn : announcement.content,
    };
  }

  /**
   * 获取公告优先级的显示文本
   */
  public getPriorityText(priority: string): string {
    const priorityMap: Record<string, string> = {
      low: '低',
      normal: '普通',
      high: '高',
      urgent: '紧急',
    };
    return priorityMap[priority] || priority;
  }

  /**
   * 获取公告类型的显示文本
   */
  public getTypeText(type: string): string {
    const typeMap: Record<string, string> = {
      general: '一般',
      update: '更新',
      security: '安全',
      maintenance: '维护',
      feature: '功能',
      bugfix: '修复',
    };
    return typeMap[type] || type;
  }
}

// 导出单例实例
export const announcementService = AnnouncementService.getInstance();
