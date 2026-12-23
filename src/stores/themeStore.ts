import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { logService } from '../services/logService';
import {
  clampSidebarWidth,
  CodeFontKey,
  DEFAULT_NIGHT_END,
  DEFAULT_NIGHT_START,
  DEFAULT_SIDEBAR_WIDTH,
  FontScaleLevel,
  isTimeInNightWindow,
  UiFontKey,
  WindowMaterial,
} from "../utils/appearanceUtils";

export interface ThemeState {
  isDarkMode: boolean;
  followSystemTheme: boolean;
  toggleTheme: () => void;
  setTheme: (isDark: boolean) => void;
  setFollowSystemTheme: (follow: boolean) => void;
  updateThemeBasedOnSystem: () => Promise<boolean>;

  accentColor: string;
  setAccentColor: (color: string) => void;
  recentColors: string[];
  rememberAccentColor: (color?: string) => void;

  contentDensity: 'comfortable' | 'compact';
  setContentDensity: (density: 'comfortable' | 'compact') => void;
  cornerRadius: 'small' | 'medium' | 'large';
  setCornerRadius: (radius: 'small' | 'medium' | 'large') => void;

  // 显示设置扩展
  fontScale: FontScaleLevel;
  setFontScale: (scale: FontScaleLevel) => void;
  reduceMotion: boolean;
  setReduceMotion: (value: boolean) => void;
  uiFont: UiFontKey;
  setUiFont: (font: UiFontKey) => void;
  codeFont: CodeFontKey;
  setCodeFont: (font: CodeFontKey) => void;

  showConfetti: boolean;
  setShowConfetti: (show: boolean) => void;
  showTitleBarButtons: boolean;
  setShowTitleBarButtons: (show: boolean) => void;
  compactTitleBar: boolean;
  setCompactTitleBar: (value: boolean) => void;

  defaultCollapseSidebar: boolean;
  setDefaultCollapseSidebar: (value: boolean) => void;
  sidebarWidth: number;
  setSidebarWidth: (width: number) => void;

  backgroundImage: string | null;
  setBackgroundImage: (dataUrl: string | null) => void;
  backgroundOpacity: number;
  setBackgroundOpacity: (opacity: number) => void;
  windowMaterial: WindowMaterial;
  setWindowMaterial: (material: WindowMaterial) => void;

  nightAutoDark: boolean;
  setNightAutoDark: (value: boolean) => void;
  nightStart: string;
  setNightStart: (value: string) => void;
  nightEnd: string;
  setNightEnd: (value: string) => void;
  eyeCare: boolean;
  setEyeCare: (value: boolean) => void;

  highContrast: boolean;
  setHighContrast: (value: boolean) => void;
  lowSaturation: boolean;
  setLowSaturation: (value: boolean) => void;

  // 夜间自动深色的运行期状态（不持久化）
  nightOverrideActive: boolean;
  nightRestoreIsDark: boolean | null;
  nightManualOverride: boolean;
  syncNightAutoTheme: () => void;
  resetAppearance: () => void;

  subscribeToStorageChanges: () => () => void; // 返回清理函数
}

let isSyncingFromStorage = false;

const DEFAULT_ACCENT_COLOR = "#0078d4";

const normalizeHexColor = (color: string): string | null => {
  if (typeof color !== "string") return null;
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toLowerCase();
  }
  return null;
};

const cloneDefaultAppearance = () => ({
  isDarkMode: false,
  followSystemTheme: false,
  accentColor: DEFAULT_ACCENT_COLOR,
  recentColors: [] as string[],
  contentDensity: 'comfortable' as const,
  cornerRadius: 'small' as const,
  fontScale: 'standard' as const,
  reduceMotion: false,
  uiFont: 'system' as const,
  codeFont: 'cascadia' as const,
  showConfetti: true,
  showTitleBarButtons: true,
  compactTitleBar: false,
  defaultCollapseSidebar: false,
  sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  backgroundImage: null as string | null,
  backgroundOpacity: 100,
  windowMaterial: 'none' as WindowMaterial,
  nightAutoDark: false,
  nightStart: DEFAULT_NIGHT_START,
  nightEnd: DEFAULT_NIGHT_END,
  eyeCare: false,
  highContrast: false,
  lowSaturation: false,
});

const isWithinNightPeriod = (
  state: Pick<ThemeState, "nightAutoDark" | "nightStart" | "nightEnd">
): boolean => {
  if (!state.nightAutoDark) return false;
  const now = new Date();
  return isTimeInNightWindow(now.getHours() * 60 + now.getMinutes(), state.nightStart, state.nightEnd);
};

const isNightWindowNow = (
  state: Pick<ThemeState, "nightAutoDark" | "nightManualOverride" | "nightStart" | "nightEnd">
): boolean => {
  if (!state.nightAutoDark || state.nightManualOverride) return false;
  return isWithinNightPeriod(state);
};

export const useThemeStore = create<ThemeState>()(
  persist(
    (set, get) => ({
      ...cloneDefaultAppearance(),
      toggleTheme: () => {
        const state = get();
        const manualDuringNight = isWithinNightPeriod(state);
        set({
          isDarkMode: !state.isDarkMode,
          followSystemTheme: false,
          nightOverrideActive: false,
          nightRestoreIsDark: null,
          nightManualOverride: manualDuringNight ? true : state.nightManualOverride,
        });
      },
      setTheme: (isDark: boolean) => {
        const state = get();
        const manualDuringNight = isWithinNightPeriod(state);
        set({
          isDarkMode: isDark,
          followSystemTheme: false,
          nightOverrideActive: false,
          nightRestoreIsDark: null,
          nightManualOverride: manualDuringNight ? true : state.nightManualOverride,
        });
      },
      setFollowSystemTheme: (follow: boolean) => {
        set({ followSystemTheme: follow, nightManualOverride: false, nightOverrideActive: false, nightRestoreIsDark: null });
        if (follow) {
          get().updateThemeBasedOnSystem();
        }
      },
      updateThemeBasedOnSystem: async () => {
        let isDark = false;
        let detected = false;

        // 1. 优先调用后端从 Windows 注册表直读系统模式（最准确）
        try {
          const { invoke } = await import('@tauri-apps/api/core');
          const res = await invoke<string>('get_system_theme');
          if (res === 'dark') {
            isDark = true;
            detected = true;
          } else if (res === 'light') {
            isDark = false;
            detected = true;
          }
        } catch (_) {
          // ignore system theme check failure
        }

        // 2. 备用：从 Tauri 窗口 API 检测
        if (!detected) {
          try {
            const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
            const win = getCurrentWebviewWindow();
            const winTheme = await win.theme();
            if (winTheme) {
              isDark = winTheme === 'dark';
              detected = true;
            }
          } catch (_) {
            // ignore window theme check failure
          }
        }

        // 3. 兜底：window.matchMedia
        if (!detected && typeof window !== 'undefined' && window.matchMedia) {
          isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        }

        // 夜间自动深色优先覆盖系统检测结果
        const nightActive = isNightWindowNow(get());
        set({
          isDarkMode: nightActive ? true : isDark,
          nightOverrideActive: nightActive,
          nightRestoreIsDark: nightActive ? isDark : null,
        });
        return isDark;
      },
      accentColor: DEFAULT_ACCENT_COLOR,
      setAccentColor: (color: string) => {
        const normalized = normalizeHexColor(color);
        if (!normalized) return;
        set({ accentColor: normalized });
      },
      recentColors: [],
      rememberAccentColor: (color?: string) => {
        const normalized = normalizeHexColor(color ?? get().accentColor);
        if (!normalized) return;
        const next = [normalized, ...get().recentColors.filter((item) => item !== normalized)].slice(0, 5);
        set({ recentColors: next });
      },
      contentDensity: 'comfortable',
      setContentDensity: (density: 'comfortable' | 'compact') => set({ contentDensity: density }),
      cornerRadius: 'small',
      setCornerRadius: (radius: 'small' | 'medium' | 'large') => set({ cornerRadius: radius }),

      fontScale: 'standard',
      setFontScale: (scale: FontScaleLevel) => {
        if (scale === 'small' || scale === 'standard' || scale === 'large') set({ fontScale: scale });
      },
      reduceMotion: false,
      setReduceMotion: (value: boolean) => set({ reduceMotion: value }),
      uiFont: 'system',
      setUiFont: (font: UiFontKey) => set({ uiFont: font }),
      codeFont: 'cascadia',
      setCodeFont: (font: CodeFontKey) => set({ codeFont: font }),

      showConfetti: true,
      setShowConfetti: (show: boolean) => set({ showConfetti: show }),
      showTitleBarButtons: true,
      setShowTitleBarButtons: (show: boolean) => set({ showTitleBarButtons: show }),
      compactTitleBar: false,
      setCompactTitleBar: (value: boolean) => set({ compactTitleBar: value }),

      defaultCollapseSidebar: false,
      setDefaultCollapseSidebar: (value: boolean) => set({ defaultCollapseSidebar: value }),
      sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
      setSidebarWidth: (width: number) => set({ sidebarWidth: clampSidebarWidth(width) }),

      backgroundImage: null,
      setBackgroundImage: (dataUrl: string | null) => set({ backgroundImage: dataUrl || null }),
      backgroundOpacity: 100,
      setBackgroundOpacity: (opacity: number) => {
        if (!Number.isFinite(opacity)) return;
        set({ backgroundOpacity: Math.min(100, Math.max(0, Math.round(opacity))) });
      },
      windowMaterial: 'none',
      setWindowMaterial: (material: WindowMaterial) => {
        if (material === 'none' || material === 'blur' || material === 'acrylic') set({ windowMaterial: material });
      },

      nightAutoDark: false,
      setNightAutoDark: (value: boolean) => {
        set({ nightAutoDark: value, nightManualOverride: false });
        get().syncNightAutoTheme();
      },
      nightStart: DEFAULT_NIGHT_START,
      setNightStart: (value: string) => {
        set({ nightStart: value, nightManualOverride: false });
        get().syncNightAutoTheme();
      },
      nightEnd: DEFAULT_NIGHT_END,
      setNightEnd: (value: string) => {
        set({ nightEnd: value, nightManualOverride: false });
        get().syncNightAutoTheme();
      },
      eyeCare: false,
      setEyeCare: (value: boolean) => set({ eyeCare: value }),

      highContrast: false,
      setHighContrast: (value: boolean) => set({ highContrast: value }),
      lowSaturation: false,
      setLowSaturation: (value: boolean) => set({ lowSaturation: value }),

      nightOverrideActive: false,
      nightRestoreIsDark: null,
      nightManualOverride: false,
      syncNightAutoTheme: () => {
        const state = get();
        const withinPeriod = isWithinNightPeriod(state);
        if (withinPeriod) {
          // 用户当夜手动切换过外观，本夜不再强制覆盖
          if (state.nightManualOverride) return;
          if (!state.nightOverrideActive) {
            set({
              nightOverrideActive: true,
              nightRestoreIsDark: state.isDarkMode,
              isDarkMode: true,
            });
          }
          return;
        }
        // 已离开夜间时段：恢复原外观，并清除当夜手动标记，保证次日夜间仍能自动生效
        if (state.nightOverrideActive) {
          set({
            nightOverrideActive: false,
            nightRestoreIsDark: null,
            nightManualOverride: false,
            isDarkMode: state.nightRestoreIsDark ?? state.isDarkMode,
          });
        } else if (state.nightManualOverride) {
          set({ nightManualOverride: false });
        }
      },
      resetAppearance: () => {
        set({
          ...cloneDefaultAppearance(),
          nightOverrideActive: false,
          nightRestoreIsDark: null,
          nightManualOverride: false,
        });
      },

      subscribeToStorageChanges: () => {
        // 监听storage变化事件，实现跨页面主题同步
        const handleStorageChange = (event: StorageEvent) => {
          if (event.key === "hout-theme-storage" && event.newValue) {
            try {
              const newState = JSON.parse(event.newValue);
              const incoming = newState?.state || {};
              const currentState = get() as unknown as Record<string, unknown>;
              const updates: Record<string, unknown> = {};

              // 通用同步所有可持久化的非函数字段，避免新增外观项遗漏跨窗口同步
              for (const [key, value] of Object.entries(incoming)) {
                if (typeof value === "function") continue;
                if (currentState[key] !== value) {
                  updates[key] = value;
                }
              }

              if (Object.keys(updates).length > 0) {
                isSyncingFromStorage = true;
                set(updates as Partial<ThemeState>);
                setTimeout(() => {
                  isSyncingFromStorage = false;
                }, 50);
              }
            } catch (error) {
              logService.error('解析主题存储数据失败:', 'themeStore', error);
            }
          }
        };

        window.addEventListener('storage', handleStorageChange);

        // 返回清理函数
        return () => {
          window.removeEventListener('storage', handleStorageChange);
        };
      }
    }),
    {
      name: "hout-theme-storage",
      storage: createJSONStorage(() => ({
        getItem: (name) => localStorage.getItem(name),
        setItem: (name, value) => {
          if (isSyncingFromStorage) {
            return;
          }
          try {
            localStorage.setItem(name, value);
          } catch (error) {
            logService.warn('保存显示设置失败，可能是壁纸体积超出本地存储配额', 'themeStore', error);
          }
        },
        removeItem: (name) => localStorage.removeItem(name),
      })),
      // 清理旧版持久化的「隐藏标题栏图标/应用名」字段，避免历史本地存储残留
      merge: (persistedState, currentState) => {
        if (!persistedState || typeof persistedState !== "object") return currentState;
        const persisted = { ...(persistedState as Record<string, unknown>) };
        delete persisted.showTitleBarIcon;
        delete persisted.showTitleBarName;
        delete persisted.showStatusBar;
        return { ...currentState, ...(persisted as Partial<ThemeState>) };
      },
      // 只持久化用户偏好；夜间覆盖的运行期状态不落盘，且被覆盖时保存用户原本的明暗偏好
      partialize: (state) => ({
        isDarkMode: state.nightOverrideActive ? (state.nightRestoreIsDark ?? false) : state.isDarkMode,
        followSystemTheme: state.followSystemTheme,
        accentColor: state.accentColor,
        recentColors: state.recentColors,
        contentDensity: state.contentDensity,
        cornerRadius: state.cornerRadius,
        fontScale: state.fontScale,
        reduceMotion: state.reduceMotion,
        uiFont: state.uiFont,
        codeFont: state.codeFont,
        showConfetti: state.showConfetti,
        showTitleBarButtons: state.showTitleBarButtons,
        compactTitleBar: state.compactTitleBar,
        defaultCollapseSidebar: state.defaultCollapseSidebar,
        sidebarWidth: state.sidebarWidth,
        backgroundImage: state.backgroundImage,
        backgroundOpacity: state.backgroundOpacity,
        windowMaterial: state.windowMaterial,
        nightAutoDark: state.nightAutoDark,
        nightStart: state.nightStart,
        nightEnd: state.nightEnd,
        eyeCare: state.eyeCare,
        highContrast: state.highContrast,
        lowSaturation: state.lowSaturation,
      }),
    }
  )
);
