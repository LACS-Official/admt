import type { SettingsView } from "../../types/app";

export type SettingsGroupId = "general" | "device" | "ai" | "data" | "about";

export interface SettingsNavGroupDef {
  id: SettingsGroupId;
  labelKey: string;
  fallback: string;
}

export interface SettingsSectionDef {
  id: string;
  labelKey: string;
  fallback: string;
  keywords: string[];
}

export interface SettingsPageDef {
  id: SettingsView;
  labelKey: string;
  fallback: string;
  group: SettingsGroupId;
  keywords: string[];
  sections: SettingsSectionDef[];
}

export interface SettingsSearchEntryDef {
  id: string;
  page: SettingsView;
  sectionId: string;
  labelKey: string;
  fallback: string;
  keywords: string[];
}

/** 设置页一级分组（按使用场景细分） */
export const SETTINGS_NAV_GROUPS: SettingsNavGroupDef[] = [
  { id: "general", labelKey: "settings.nav_groups.general", fallback: "通用" },
  { id: "device", labelKey: "settings.nav_groups.device", fallback: "设备与互联" },
  { id: "ai", labelKey: "settings.nav_groups.ai", fallback: "AI 与扩展" },
  { id: "data", labelKey: "settings.nav_groups.data_security", fallback: "数据与安全" },
  { id: "about", labelKey: "settings.nav_groups.about", fallback: "关于与帮助" },
];

/**
 * 设置页面与页内分区。
 * 每个分区对应页面卡片上的 data-settings-section，侧栏二级导航与搜索高亮都依赖它定位。
 */
export const SETTINGS_PAGES: SettingsPageDef[] = [
  {
    id: "other-settings",
    labelKey: "settings.tabs.basic_settings",
    fallback: "基础设置",
    group: "general",
    keywords: ["基础", "通用", "basic", "general"],
    sections: [
      {
        id: "language",
        labelKey: "settings.language_region",
        fallback: "语言和地区",
        keywords: ["语言", "地区", "语言包", "language", "locale"],
      },
      {
        id: "interaction",
        labelKey: "settings.interaction_notifications_title",
        fallback: "交互与通知",
        keywords: ["交互", "快捷键", "通知", "提示音", "hotkey", "sound", "notification"],
      },
      {
        id: "system",
        labelKey: "settings.general_settings",
        fallback: "常规设置",
        keywords: ["启动", "托盘", "关闭", "更新", "tray", "startup", "update"],
      },
    ],
  },
  {
    id: "display-settings",
    labelKey: "settings.tabs.display_settings",
    fallback: "显示设置",
    group: "general",
    keywords: ["显示", "外观", "display", "appearance"],
    sections: [
      {
        id: "appearance",
        labelKey: "settings.personalization",
        fallback: "外观与主题配色",
        keywords: ["主题", "强调色", "配色", "颜色", "theme", "accent", "color"],
      },
      {
        id: "layout",
        labelKey: "settings.layout_font_title",
        fallback: "界面布局与字体",
        keywords: ["布局", "圆角", "密度", "字号", "缩放", "字体", "font", "layout", "zoom", "radius", "density"],
      },
      {
        id: "titlebar",
        labelKey: "settings.titlebar_statusbar_title",
        fallback: "标题栏与状态栏",
        keywords: ["标题栏", "状态栏", "按钮", "紧凑", "titlebar", "compact"],
      },
      {
        id: "sidebar",
        labelKey: "settings.sidebar_layout_title",
        fallback: "侧栏布局",
        keywords: ["侧栏", "侧边栏", "折叠", "宽度", "sidebar"],
      },
      {
        id: "background",
        labelKey: "settings.background_material_title",
        fallback: "背景与窗口材质",
        keywords: ["壁纸", "背景", "透明度", "材质", "毛玻璃", "亚克力", "wallpaper", "background", "material", "blur", "acrylic"],
      },
      {
        id: "night",
        labelKey: "settings.night_accessibility_title",
        fallback: "夜间模式与辅助显示",
        keywords: ["夜间", "深色", "护眼", "无障碍", "动效", "对比度", "饱和度", "night", "eye", "accessibility", "motion", "contrast"],
      },
      {
        id: "reset",
        labelKey: "settings.reset_appearance",
        fallback: "恢复默认外观",
        keywords: ["恢复默认", "重置", "reset", "restore"],
      },
    ],
  },
  {
    id: "devices-settings",
    labelKey: "settings.tabs.device_settings",
    fallback: "设备设置",
    group: "device",
    keywords: ["设备", "互联", "检测", "调试", "adb", "usb", "device"],
    sections: [
      {
        id: "connection",
        labelKey: "device_settings.device_connection",
        fallback: "设备连接与扫描",
        keywords: ["设备连接", "检测", "扫描", "镜像", "概览", "演示", "connection", "scan", "mirror", "demo"],
      },
      {
        id: "monitor",
        labelKey: "device_settings.hardware_monitor",
        fallback: "硬件监控",
        keywords: ["监控", "硬件", "温度", "cpu", "采样", "csv", "monitor", "hardware"],
      },
      {
        id: "companion",
        labelKey: "settings.companion_section_title",
        fallback: "设备互联中心",
        keywords: ["互联", "悬浮窗", "局域网", "快捷键", "companion", "hotkey"],
      },
    ],
  },
  {
    id: "ai-settings",
    labelKey: "settings.tabs.ai_settings",
    fallback: "AI 设置",
    group: "ai",
    keywords: ["ai", "模型", "助手", "对话", "智能", "提示词", "接口", "api", "mcp", "model", "assistant"],
    sections: [
      {
        id: "core",
        labelKey: "settings.ai_core_title",
        fallback: "基础服务配置",
        keywords: ["提供商", "接口", "模型", "密钥", "provider", "endpoint", "model", "api key"],
      },
      {
        id: "advanced",
        labelKey: "settings.ai_advanced_title",
        fallback: "高级参数与采样",
        keywords: ["温度", "采样", "随机性", "temperature", "advanced"],
      },
      {
        id: "presets",
        labelKey: "settings.ai_presets_title",
        fallback: "方案管理与备份",
        keywords: ["方案", "预设", "导入", "导出", "preset", "profile"],
      },
      {
        id: "mcp",
        labelKey: "settings.ai_mcp_title",
        fallback: "外部 MCP 本地联动",
        keywords: ["mcp", "sse", "服务端", "端口", "令牌", "cursor", "claude", "联动"],
      },
    ],
  },
  {
    id: "data-security",
    labelKey: "settings.tabs.data_security",
    fallback: "数据与安全",
    group: "data",
    keywords: ["数据", "安全", "隐私", "密码", "备份", "恢复", "缓存", "清理", "重置", "webdav", "导入", "导出"],
    sections: [
      {
        id: "privacy-security",
        labelKey: "privacy.security_barrier_title",
        fallback: "安全屏障",
        keywords: ["安全屏障", "密码", "保护", "password", "security"],
      },
      {
        id: "privacy-cache",
        labelKey: "privacy.storage_cache_title",
        fallback: "本地存储与临时缓存",
        keywords: ["缓存", "清理", "临时文件", "cache"],
      },
      {
        id: "privacy-danger",
        labelKey: "privacy.danger_zone_title",
        fallback: "危险区域",
        keywords: ["危险区域", "重置", "清空", "danger", "reset"],
      },
      {
        id: "backup-local",
        labelKey: "settings.data_backup.file_title",
        fallback: "本地备份",
        keywords: ["本地备份", "导出", "导入", "备份", "local backup", "import", "export"],
      },
      {
        id: "backup-webdav",
        labelKey: "settings.data_backup.webdav_title",
        fallback: "WebDAV 自动备份",
        keywords: ["webdav", "自动备份", "网盘", "远程备份", "sync"],
      },
      {
        id: "backup-cloud",
        labelKey: "settings.data_backup.remote_title",
        fallback: "云端备份",
        keywords: ["云端备份", "云端列表", "恢复", "删除", "cloud backup"],
      },
    ],
  },
  {
    id: "about",
    labelKey: "settings.tabs.about",
    fallback: "关于页面",
    group: "about",
    keywords: ["关于", "版本", "更新", "反馈", "捐赠", "开源", "社区", "about", "version", "feedback", "donate"],
    sections: [
      {
        id: "hero",
        labelKey: "settings.about_app",
        fallback: "关于软件",
        keywords: ["关于", "版本", "检查更新", "更新日志", "about", "version", "update"],
      },
      {
        id: "team",
        labelKey: "settings.team_info",
        fallback: "开发团队信息",
        keywords: ["团队", "工作室", "作者", "lacs", "team"],
      },
      {
        id: "env",
        labelKey: "settings.env_card_title",
        fallback: "运行环境",
        keywords: ["运行环境", "环境体检", "诊断", "doctor", "runtime", "webview"],
      },
      {
        id: "policy",
        labelKey: "settings.policy_card_title",
        fallback: "政策与隐私",
        keywords: ["政策", "隐私政策", "用户协议", "条款", "policy", "privacy", "agreement"],
      },
      {
        id: "community",
        labelKey: "settings.community_support_title",
        fallback: "社区交流与支持",
        keywords: ["社区", "github", "用户手册", "官方群", "反馈", "捐赠", "开源", "community", "manual"],
      },
    ],
  },
];

const PAGE_MAP = new Map(SETTINGS_PAGES.map((page) => [page.id, page]));

export const VALID_SETTINGS_VIEWS: SettingsView[] = SETTINGS_PAGES.map((page) => page.id);

/** 兼容旧导航参数：privacy / data-backup 合并映射到 data-security */
export const normalizeSettingsView = (raw?: string | null): SettingsView => {
  if (raw === "privacy" || raw === "data-backup" || raw === "data-security") return "data-security";
  return VALID_SETTINGS_VIEWS.includes(raw as SettingsView) ? (raw as SettingsView) : "about";
};

export const getSettingsPage = (view: SettingsView): SettingsPageDef =>
  PAGE_MAP.get(view) ?? SETTINGS_PAGES[0];

export const getSettingsSection = (view: SettingsView, sectionId: string): SettingsSectionDef | undefined =>
  getSettingsPage(view).sections.find((section) => section.id === sectionId);

/**
 * 可被搜索到的细粒度设置项。
 * id 对应设置行/卡片上的 data-setting-id；搜索命中后点击会跳转到所属页面并高亮该元素。
 */
export const SETTINGS_SEARCH_ENTRIES: SettingsSearchEntryDef[] = [
  // 基础设置
  {
    id: "other.language",
    page: "other-settings",
    sectionId: "language",
    labelKey: "settings.interface_language",
    fallback: "界面语言",
    keywords: ["语言", "简体中文", "繁体中文", "English", "language", "locale"],
  },
  {
    id: "other.datetime",
    page: "other-settings",
    sectionId: "language",
    labelKey: "settings.date_time_spec_title",
    fallback: "日期与时间规范",
    keywords: ["日期", "时间", "24小时", "ISO 8601", "date", "time"],
  },
  {
    id: "other.search-hotkey",
    page: "other-settings",
    sectionId: "interaction",
    labelKey: "settings.search_hotkey",
    fallback: "搜索快捷键",
    keywords: ["快捷键", "热键", "Ctrl+K", "Alt+S", "hotkey", "shortcut"],
  },
  {
    id: "other.sound",
    page: "other-settings",
    sectionId: "interaction",
    labelKey: "settings.notification_sound",
    fallback: "通知音效",
    keywords: ["提示音", "声音", "音效", "sound", "notification"],
  },
  {
    id: "other.tray",
    page: "other-settings",
    sectionId: "system",
    labelKey: "settings.enable_tray",
    fallback: "启用系统托盘",
    keywords: ["托盘", "系统托盘", "后台", "tray"],
  },
  {
    id: "other.autostart",
    page: "other-settings",
    sectionId: "system",
    labelKey: "settings.auto_start",
    fallback: "开机自启动",
    keywords: ["开机", "自启动", "启动项", "autostart", "startup", "boot"],
  },
  {
    id: "other.autostart-method",
    page: "other-settings",
    sectionId: "system",
    labelKey: "settings.autostart_method",
    fallback: "自启动方式",
    keywords: ["任务计划", "注册表", "启动文件夹", "method", "registry"],
  },
  {
    id: "other.close-behavior",
    page: "other-settings",
    sectionId: "system",
    labelKey: "settings.close_behavior",
    fallback: "关闭行为",
    keywords: ["关闭", "最小化到托盘", "close", "minimize"],
  },
  {
    id: "other.close-confirm",
    page: "other-settings",
    sectionId: "system",
    labelKey: "settings.close_confirm",
    fallback: "关闭确认弹窗",
    keywords: ["关闭确认", "确认弹窗", "confirm"],
  },
  {
    id: "other.update-interval",
    page: "other-settings",
    sectionId: "system",
    labelKey: "settings.update_interval",
    fallback: "更新检查频率",
    keywords: ["更新", "检查更新", "自动更新", "update", "interval"],
  },

  // 显示设置
  {
    id: "display.theme",
    page: "display-settings",
    sectionId: "appearance",
    labelKey: "settings.theme",
    fallback: "主题",
    keywords: ["主题", "深色", "浅色", "亮色", "跟随系统", "theme", "dark", "light"],
  },
  {
    id: "display.accent",
    page: "display-settings",
    sectionId: "appearance",
    labelKey: "settings.accent_color",
    fallback: "强调色",
    keywords: ["强调色", "主色", "配色", "颜色", "拾色器", "accent", "color", "palette"],
  },
  {
    id: "display.radius",
    page: "display-settings",
    sectionId: "layout",
    labelKey: "settings.corner_radius",
    fallback: "圆角大小",
    keywords: ["圆角", "圆角风格", "radius", "corner"],
  },
  {
    id: "display.density",
    page: "display-settings",
    sectionId: "layout",
    labelKey: "settings.content_density",
    fallback: "内容密度",
    keywords: ["密度", "紧凑", "宽适", "间距", "density", "compact"],
  },
  {
    id: "display.font-scale",
    page: "display-settings",
    sectionId: "layout",
    labelKey: "settings.font_scale",
    fallback: "界面字号与缩放",
    keywords: ["字号", "缩放", "字体大小", "zoom", "font scale"],
  },
  {
    id: "display.ui-font",
    page: "display-settings",
    sectionId: "layout",
    labelKey: "settings.ui_font",
    fallback: "界面字体",
    keywords: ["界面字体", "字体", "微软雅黑", "思源黑体", "font"],
  },
  {
    id: "display.code-font",
    page: "display-settings",
    sectionId: "layout",
    labelKey: "settings.code_font",
    fallback: "代码与日志字体",
    keywords: ["代码字体", "等宽字体", "日志字体", "mono", "code font"],
  },
  {
    id: "display.titlebar-buttons",
    page: "display-settings",
    sectionId: "titlebar",
    labelKey: "settings.show_title_bar_buttons",
    fallback: "显示标题栏右侧按钮",
    keywords: ["标题栏", "按钮", "快捷按钮", "titlebar buttons"],
  },
  {
    id: "display.compact-titlebar",
    page: "display-settings",
    sectionId: "titlebar",
    labelKey: "settings.compact_title_bar",
    fallback: "紧凑标题栏",
    keywords: ["紧凑", "标题栏", "compact titlebar"],
  },
  {
    id: "display.sidebar-collapse",
    page: "display-settings",
    sectionId: "sidebar",
    labelKey: "settings.default_collapse_sidebar",
    fallback: "启动时默认折叠侧栏",
    keywords: ["侧栏", "折叠", "收起", "sidebar collapse"],
  },
  {
    id: "display.sidebar-width",
    page: "display-settings",
    sectionId: "sidebar",
    labelKey: "settings.sidebar_width",
    fallback: "侧栏宽度",
    keywords: ["侧栏宽度", "侧边栏", "宽度", "sidebar width"],
  },
  {
    id: "display.wallpaper",
    page: "display-settings",
    sectionId: "background",
    labelKey: "settings.wallpaper",
    fallback: "壁纸",
    keywords: ["壁纸", "背景图", "选择壁纸", "更换壁纸", "wallpaper", "background"],
  },
  {
    id: "display.wallpaper-strength",
    page: "display-settings",
    sectionId: "background",
    labelKey: "settings.wallpaper_strength",
    fallback: "壁纸强度",
    keywords: ["壁纸强度", "透明度", "壁纸", "opacity"],
  },
  {
    id: "display.window-material",
    page: "display-settings",
    sectionId: "background",
    labelKey: "settings.window_material",
    fallback: "窗口材质",
    keywords: ["窗口材质", "毛玻璃", "亚克力", "模糊", "material", "blur", "acrylic"],
  },
  {
    id: "display.night-auto",
    page: "display-settings",
    sectionId: "night",
    labelKey: "settings.night_auto_dark",
    fallback: "夜间自动深色",
    keywords: ["夜间", "自动深色", "深色模式", "night", "auto dark"],
  },
  {
    id: "display.night-range",
    page: "display-settings",
    sectionId: "night",
    labelKey: "settings.night_time_range",
    fallback: "夜间时段",
    keywords: ["夜间时段", "时间段", "时间", "night range"],
  },
  {
    id: "display.eye-care",
    page: "display-settings",
    sectionId: "night",
    labelKey: "settings.eye_care_mode",
    fallback: "护眼模式",
    keywords: ["护眼", "护眼模式", "滤光", "蓝光", "eye care"],
  },
  {
    id: "display.reduce-motion",
    page: "display-settings",
    sectionId: "night",
    labelKey: "settings.reduce_motion",
    fallback: "减弱动态效果",
    keywords: ["动效", "动画", "减弱动态", "reduce motion"],
  },
  {
    id: "display.high-contrast",
    page: "display-settings",
    sectionId: "night",
    labelKey: "settings.high_contrast_mode",
    fallback: "高对比度模式",
    keywords: ["高对比度", "对比度", "无障碍", "contrast"],
  },
  {
    id: "display.low-saturation",
    page: "display-settings",
    sectionId: "night",
    labelKey: "settings.low_saturation_mode",
    fallback: "低饱和模式",
    keywords: ["低饱和", "饱和度", "色觉", "saturation"],
  },
  {
    id: "display.reset",
    page: "display-settings",
    sectionId: "reset",
    labelKey: "settings.reset_appearance",
    fallback: "恢复默认外观",
    keywords: ["恢复默认", "重置外观", "重置", "reset appearance"],
  },

  // 设备设置
  {
    id: "device.auto-detect",
    page: "devices-settings",
    sectionId: "connection",
    labelKey: "device_settings.auto_detect",
    fallback: "自动检测设备",
    keywords: ["自动检测", "检测设备", "设备检测", "adb", "usb"],
  },
  {
    id: "device.scan-interval",
    page: "devices-settings",
    sectionId: "connection",
    labelKey: "device_settings.scan_interval",
    fallback: "扫描间隔",
    keywords: ["扫描间隔", "扫描频率", "轮询", "scan interval"],
  },
  {
    id: "device.auto-mirror",
    page: "devices-settings",
    sectionId: "connection",
    labelKey: "device_settings.auto_mirror_title",
    fallback: "自动屏幕镜像",
    keywords: ["屏幕镜像", "投屏", "镜像", "scrcpy", "mirror"],
  },
  {
    id: "device.overview-refresh",
    page: "devices-settings",
    sectionId: "connection",
    labelKey: "device_settings.overview_auto_refresh",
    fallback: "设备概览自动刷新",
    keywords: ["设备概览", "自动刷新", "概览", "overview", "refresh"],
  },
  {
    id: "device.overview-interval",
    page: "devices-settings",
    sectionId: "connection",
    labelKey: "device_settings.overview_refresh_interval",
    fallback: "概览刷新频率",
    keywords: ["概览刷新频率", "刷新间隔", "overview interval"],
  },
  {
    id: "device.demo-mode",
    page: "devices-settings",
    sectionId: "connection",
    labelKey: "device_settings.demo_mode",
    fallback: "演示模式",
    keywords: ["演示模式", "模拟数据", "demo mode", "demo"],
  },
  {
    id: "device.monitor-auto",
    page: "devices-settings",
    sectionId: "monitor",
    labelKey: "device_settings.monitor_auto_detect",
    fallback: "自动开启监控",
    keywords: ["监控", "自动监控", "自动开启", "monitor"],
  },
  {
    id: "device.monitor-frequency",
    page: "devices-settings",
    sectionId: "monitor",
    labelKey: "device_settings.monitor_frequency",
    fallback: "监控采样频率",
    keywords: ["采样频率", "监控频率", "cpu", "采样", "frequency"],
  },
  {
    id: "device.monitor-csv",
    page: "devices-settings",
    sectionId: "monitor",
    labelKey: "device_settings.monitor_csv_output",
    fallback: "自动导出 CSV",
    keywords: ["导出", "csv", "监控数据", "export"],
  },
  {
    id: "device.companion-enabled",
    page: "devices-settings",
    sectionId: "companion",
    labelKey: "settings.companion_enabled_title",
    fallback: "启用设备互联中心",
    keywords: ["设备互联", "互联中心", "companion", "悬浮窗", "局域网"],
  },
  {
    id: "device.companion-hotkey",
    page: "devices-settings",
    sectionId: "companion",
    labelKey: "settings.global_hotkey_title",
    fallback: "全局快捷键",
    keywords: ["全局快捷键", "呼出", "快捷键", "hotkey"],
  },

  // AI 设置
  {
    id: "ai.provider",
    page: "ai-settings",
    sectionId: "core",
    labelKey: "settings.ai_provider",
    fallback: "模型提供商",
    keywords: ["提供商", "供应商", "provider", "openai", "deepseek", "qwen", "anthropic"],
  },
  {
    id: "ai.endpoint",
    page: "ai-settings",
    sectionId: "core",
    labelKey: "settings.ai_endpoint",
    fallback: "接口地址 (Base URL)",
    keywords: ["接口地址", "base url", "endpoint", "api地址", "url"],
  },
  {
    id: "ai.model",
    page: "ai-settings",
    sectionId: "core",
    labelKey: "settings.ai_model",
    fallback: "模型名称",
    keywords: ["模型名称", "模型", "model", "获取可用模型"],
  },
  {
    id: "ai.api-key",
    page: "ai-settings",
    sectionId: "core",
    labelKey: "settings.ai_api_key",
    fallback: "API 密钥",
    keywords: ["api key", "密钥", "token", "鉴权", "apikey"],
  },
  {
    id: "ai.test",
    page: "ai-settings",
    sectionId: "core",
    labelKey: "settings.ai_test_connection",
    fallback: "测试连接",
    keywords: ["测试连接", "连通性", "test connection"],
  },
  {
    id: "ai.save",
    page: "ai-settings",
    sectionId: "core",
    labelKey: "settings.ai_save_config",
    fallback: "保存配置",
    keywords: ["保存配置", "保存", "save"],
  },
  {
    id: "ai.advanced",
    page: "ai-settings",
    sectionId: "advanced",
    labelKey: "settings.ai_advanced_title",
    fallback: "高级参数与采样",
    keywords: ["高级参数", "采样", "温度", "temperature", "随机性"],
  },
  {
    id: "ai.presets",
    page: "ai-settings",
    sectionId: "presets",
    labelKey: "settings.ai_presets_title",
    fallback: "方案管理与备份",
    keywords: ["方案", "方案管理", "预设", "preset", "导入", "导出", "json"],
  },
  {
    id: "ai.mcp",
    page: "ai-settings",
    sectionId: "mcp",
    labelKey: "settings.ai_mcp_title",
    fallback: "外部 MCP 本地联动",
    keywords: ["mcp", "sse", "联动", "服务端", "端口", "cursor", "claude", "antigravity", "windsurf"],
  },

  // 数据与安全
  {
    id: "data.security-barrier",
    page: "data-security",
    sectionId: "privacy-security",
    labelKey: "privacy.security_barrier_title",
    fallback: "安全屏障",
    keywords: ["安全屏障", "密码", "锁屏", "保护", "password", "security"],
  },
  {
    id: "data.cache",
    page: "data-security",
    sectionId: "privacy-cache",
    labelKey: "privacy.storage_cache_title",
    fallback: "本地存储与临时缓存",
    keywords: ["缓存", "清理", "临时文件", "cache", "clean"],
  },
  {
    id: "data.danger",
    page: "data-security",
    sectionId: "privacy-danger",
    labelKey: "privacy.danger_zone_title",
    fallback: "危险区域",
    keywords: ["危险区域", "重置", "清空数据", "恢复出厂", "danger", "reset"],
  },
  {
    id: "data.local-backup",
    page: "data-security",
    sectionId: "backup-local",
    labelKey: "settings.data_backup.file_title",
    fallback: "本地备份",
    keywords: ["本地备份", "导出", "导入", "备份", "恢复", "import", "export"],
  },
  {
    id: "data.webdav",
    page: "data-security",
    sectionId: "backup-webdav",
    labelKey: "settings.data_backup.webdav_title",
    fallback: "WebDAV 备份",
    keywords: ["webdav", "自动备份", "网盘", "坚果云", "远程备份", "同步"],
  },
  {
    id: "data.cloud-backup",
    page: "data-security",
    sectionId: "backup-cloud",
    labelKey: "settings.data_backup.remote_title",
    fallback: "云端备份",
    keywords: ["云端备份", "云端列表", "远程备份", "恢复", "删除", "cloud backup"],
  },

  // 关于
  {
    id: "about.app",
    page: "about",
    sectionId: "hero",
    labelKey: "settings.about_app",
    fallback: "关于软件",
    keywords: ["关于", "软件信息", "版本号", "检查更新", "更新日志", "version", "update", "changelog"],
  },
  {
    id: "about.team",
    page: "about",
    sectionId: "team",
    labelKey: "settings.team_info",
    fallback: "开发团队信息",
    keywords: ["开发团队", "团队", "工作室", "LACS", "作者", "team"],
  },
  {
    id: "about.env",
    page: "about",
    sectionId: "env",
    labelKey: "settings.env_card_title",
    fallback: "运行环境",
    keywords: ["运行环境", "环境体检", "体检", "诊断", "系统信息", "doctor", "runtime", "webview"],
  },
  {
    id: "about.policy",
    page: "about",
    sectionId: "policy",
    labelKey: "settings.policy_card_title",
    fallback: "政策与隐私",
    keywords: ["政策", "隐私政策", "用户协议", "条款", "policy", "privacy", "agreement"],
  },
  {
    id: "about.community",
    page: "about",
    sectionId: "community",
    labelKey: "settings.community_support_title",
    fallback: "社区交流与支持",
    keywords: ["社区", "GitHub", "用户手册", "官方群", "反馈", "捐赠", "开源", "community", "manual"],
  },
];

export const matchesSettingsQuery = (haystackParts: string[], query: string): boolean => {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = haystackParts.join(" ").toLowerCase();
  return tokens.every((token) => haystack.includes(token));
};
