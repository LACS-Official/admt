export interface AIConfig {
  enabled: boolean;
  provider: "openai" | "anthropic" | "google" | "local" | "zhipu" | "deepseek" | "groq" | "qwen" | "siliconflow" | "nvidia";
  model: string;
  apiKey: string;
  endpoint: string;
  temperature: number;
  yuanbaoSearch?: {
    enabled: boolean;
    apiKey: string;
    endpoint?: string;
    searchMode?: number;
    freshness?: "noLimit" | "oneDay" | "oneWeek" | "oneMonth" | "oneYear";
    resultCount?: number;
  };
}

export type LogRecordingLevel = "error" | "warning" | "info" | "debug";

/** 开机自启动方式：Windows 提供三种；macOS / Linux 使用系统默认（system） */
export type AutoStartMethod = "registry" | "taskScheduler" | "startupFolder" | "system";

export interface AppConfig {
  theme: "light" | "dark" | "auto";
  language: "zh-CN" | "zh-TW" | "en-US";
  autoDetectDevices: boolean;
  scanInterval: number;
  deviceDetectionInterval: number;
  logLevel: "debug" | "info" | "warn" | "error";
  logRecordingLevels?: LogRecordingLevel[];
  /** 历史日志保留天数；0 表示永久保留，默认 7（一周） */
  logRetentionDays?: number;
  adbPath?: string;
  fastbootPath?: string;
  systemTrayEnabled: boolean;
  autoStartEnabled: boolean;
  /** 开机自启动方式（仅 Windows 可选，缺省为任务计划） */
  autoStartMethod?: AutoStartMethod;
  minimizeToTrayOnClose: boolean;
  /** 关闭应用时是否弹窗询问（直接关闭 / 最小化到托盘） */
  closeConfirmEnabled?: boolean;
  startMinimizedToTray: boolean;
  soundEnabled: boolean;
  /** 更新检查频率：startup=每次启动 / daily=每日一次 / manual=仅手动 */
  updateCheckInterval: "startup" | "daily";
  carouselInterval: number;
  globalSearchHotkey?: string;
  monitorAutoStart: boolean;
  monitorAutoCsvExport: boolean;
  cpuMonitorInterval: number;
  autoScreenMirror: boolean;
  overviewAutoRefresh?: boolean;
  overviewRefreshInterval?: number;
  /** 未连接设备时是否用演示数据填充主页卡片；默认关闭，显示空态引导 */
  demoModeEnabled?: boolean;
  ai: AIConfig;
  mcpServer?: {
    enabled: boolean;
    port: number;
    host: string;
    authToken?: string;
    autoStart: boolean;
    allowDeviceCommands: boolean;
  };
}

export interface AppState {
  isInitialized: boolean;
  config: AppConfig;
  currentView: AppView;
  isLoading: boolean;
  error?: string;
}

export type AppView =
  | "home"
  | "adb-zone"
  | "flash-zone"
  | "device-management"
  | "online-resources"
  | "settings"
  | "demo"
  | "root"
  | "command-line"
  | "logs"
  | "ai-chat";

export type SettingsView =
  | "about"
  | "devices-settings"
  | "tool-settings"
  | "display-settings"
  | "other-settings"
  | "ai-settings"
  | "data-security"
  | "usage-tracking"
  | "logs";

export interface NotificationMessage {
  id: string;
  type: "success" | "warning" | "error" | "info";
  title: string;
  message: string;
  timestamp: Date;
  autoClose?: boolean;
  duration?: number;
}

export interface FileOperation {
  id: string;
  type: "upload" | "download" | "install" | "extract";
  fileName: string;
  progress: number;
  status: "pending" | "running" | "completed" | "failed" | "cancelled";
  error?: string;
  startTime: Date;
  endTime?: Date;
}

export interface ToolInfo {
  id: string;
  name: string;
  description: string;
  category: string;
  executable: string;
  args?: string[];
  icon?: string;
  version?: string;
  isInstalled: boolean;
  downloadUrl?: string;
}

// 版本管理相关类型定义
export interface VersionInfo {
  id: number;
  version: string;
  releaseNotes: string;
  releaseNotesEn?: string;
  releaseDate: string;
  downloadLinks?: {
    official?: string;
    quark?: string;
    baidu?: string;
    github?: string;
  };
  fileSize?: string;
  isStable: boolean;
  versionType: "release" | "beta" | "alpha";
  metadata?: {
    buildNumber?: string;
    commitHash?: string;
    changelog?: string[];
  };
}

export interface SoftwareInfo {
  id: number;
  name: string;
  nameEn?: string;
  description: string;
  descriptionEn?: string;
  currentVersion: string;
  category?: string;
  tags?: string[];
  officialWebsite?: string;
  metadata?: {
    developer?: string;
    license?: string;
    platform?: string[];
  };
  createdAt: string;
  updatedAt: string;
}

export interface VersionCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  localVersion: string;
  updateInfo?: {
    updateLog?: string;
    downloadUrl: string;
  };
}

export interface VersionCheckResponse {
  success: boolean;
  data?: {
    software: SoftwareInfo;
    versions: VersionInfo[];
  };
  error?: string;
}

// 公告相关类型
export interface Announcement {
  id: number;
  title: string;
  titleEn?: string;
  content: string;
  contentEn?: string;
  type: "general" | "update" | "security" | "maintenance";
  priority: "low" | "normal" | "high" | "urgent";
  version?: string;
  isPublished: boolean;
  publishedAt: string;
  expiresAt?: string;
  metadata?: {
    author?: string;
    tags?: string[];
    [key: string]: any;
  };
}

export interface AnnouncementResponse {
  success: boolean;
  data: {
    software: {
      id: number;
      name: string;
    };
    announcements: Announcement[];
    pagination?: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
    };
  };
  error?: string;
}

// 在线资源相关类型
export interface OnlineSoftware {
  fileSize?: number;
  id: number;
  name: string;
  nameEn?: string;
  description: string;
  descriptionEn?: string;
  currentVersion: string;
  currentVersionId?: number;
  latestDownloadUrl?: string;
  category?: string;
  tags?: string[];
  officialWebsite?: string;
  iconUrl?: string;
  openname?: string;
  filetype?: string;
  systemRequirements?: {
    os?: string[];
    memory?: string;
    storage?: string;
  };
  metadata?: {
    developer?: string;
    license?: string;
    platform?: string[];
  };
  createdAt: string;
  updatedAt: string;
}

export interface OnlineSoftwareResponse {
  success: boolean;
  data: OnlineSoftware[];
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  error?: string;
}

export interface DownloadTask {
  id: string;
  softwareId: number;
  softwareName: string;
  fileName: string;
  downloadUrl: string;
  progress: number;
  status:
    | "pending"
    | "downloading"
    | "paused"
    | "downloaded"
    | "extracting"
    | "completed"
    | "failed"
    | "cancelled";
  error?: string;
  startTime: Date;
  endTime?: Date;
  fileSize?: number;
  downloadedSize?: number;
  downloadSpeed?: number; // 下载速度 (bytes/second)
  remainingTime?: number; // 剩余时间 (seconds)
  filePath?: string; // 下载完成后的文件路径
  extractedPath?: string; // 解压后的目录路径
  openname?: string; // 启动文件名或命令
  iconUrl?: string; // 软件图标 URL
}

// 下载管理状态
export interface DownloadManagerState {
  tasks: DownloadTask[];
  activeDownloads: number;
  totalDownloaded: number;
  downloadHistory: DownloadTask[];
}

// 在线资源页面状态
export type OnlineResourcesView =
  | "list"
  | "detail"
  | "downloads"
  | "rom-download";

export interface OnlineResourcesState {
  currentView: OnlineResourcesView;
  selectedSoftwareId?: number;
  selectedSoftware?: OnlineSoftware;
  showResourceDetailModal?: boolean;
  selectedResourceForModal?: OnlineSoftware;
}

// 轮播图相关类型
export interface Banner {
  id: number;
  title: string;
  titleEn?: string;
  description: string;
  descriptionEn?: string;
  imgUrl: string;
  linkUrl?: string;
  backgroundColor?: string;
  displayOrder: number;
  isActive: boolean;
  metadata?: Record<string, any>;
}

export interface BannerResponse {
  success: boolean;
  data: Banner[];
  error?: string;
}
