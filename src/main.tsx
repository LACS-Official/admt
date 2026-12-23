/* eslint-disable react-refresh/only-export-components */
import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import {
  FluentProvider,
  createLightTheme,
  createDarkTheme,
  BrandVariants,
  Theme,
} from "@fluentui/react-components";
import App from "./App";
import AppContextMenu from "./components/Common/AppContextMenu";
import { useAppStore } from "./stores/appStore";
import { useThemeStore } from "./stores/themeStore";
import { useStartupFlowStore } from "./stores/startupFlowStore";
import {
  usePrivacyConsentStore,
  shouldShowPrivacyConsent,
} from "./stores/privacyConsentStore";
import "./styles/global.css";
import i18n from "./i18n/config";
import "./utils/devtools";
import { logService } from "./services/logService";

const CommandLineWindow = React.lazy(() => import("./components/Console/CommandLineWindow"));
const LogsWindow = React.lazy(() => import("./components/Console/LogsWindow"));
const AIChatWindow = React.lazy(() => import("./components/Console/AIChatWindow"));
const SettingsWindow = React.lazy(() => import("./components/Settings/SettingsWindow"));
const DeviceSelectionWindow = React.lazy(() => import("./components/MainContent/DeviceSelectionWindow"));
const CompanionWindow = React.lazy(() => import("./components/Companion/CompanionWindow"));
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { invoke } from "@tauri-apps/api/core";
import { useDeviceStore } from "./stores/deviceStore";
import { useAIChatStore } from "./stores/aiChatStore";
import { CODE_FONT_STACKS, FONT_SCALE_PRESETS, UI_FONT_STACKS } from "./utils/appearanceUtils";

// 圆角档位由「显示设置 → 圆角风格」驱动，界面所有圆角统一引用这组 CSS 变量。
// 档位语义：Fluent 小圆角（默认，8px 卡片）/ 标准 14px / iOS 大圆角（24px 卡片）。
type RadiusLevel = "small" | "medium" | "large";

const RADIUS_PRESETS: Record<
  RadiusLevel,
  { card: string; panel: string; control: string; fine: string; pill: string; tab: string }
> = {
  small:  { card: "8px",  panel: "6px",  control: "4px",  fine: "2px", pill: "9999px", tab: "8px" },
  medium: { card: "14px", panel: "12px", control: "8px",  fine: "4px", pill: "9999px", tab: "12px" },
  large:  { card: "24px", panel: "20px", control: "12px", fine: "6px", pill: "9999px", tab: "16px" },
};

// 辅助函数：根据十六进制颜色生成品牌色阶 (BrandVariants)
const generateBrandVariants = (hex: string): BrandVariants => {
  // 十六进制转 HSL
  const hexToHsl = (hexStr: string) => {
    const r = parseInt(hexStr.slice(1, 3), 16) / 255;
    const g = parseInt(hexStr.slice(3, 5), 16) / 255;
    const b = parseInt(hexStr.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else if (max === b) h = (r - g) / d + 4;
      h /= 6;
    }
    return [h * 360, s * 100, l * 100];
  };

  // HSL 转 十六进制
  const hslToHex = (h: number, s: number, l: number) => {
    l /= 100;
    const a = s * Math.min(l, 1 - l) / 100;
    const f = (n: number) => {
      const k = (n + h / 30) % 12;
      const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
      return Math.round(255 * color).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
  };

  const [h, s, bl] = hexToHsl(hex);
  
  // 修正后的 Fluent UI v9 标准：10 是最深，160 是最浅
  const lightnessLevels = {
    10: 10, 20: 15, 30: 23, 40: 29, 50: 35, 60: 41, 70: 47, 80: 53, 
    90: 62, 100: bl, // 100 为主色
    110: 75, 120: 82, 130: 88, 140: 92, 150: 96, 160: 98.5
  };

  const variants: Record<string, string> = {};
  Object.entries(lightnessLevels).forEach(([key, l]) => {
    let targetS = s;
    
    // 极浅或极深时适当降低饱和度
    if (l > 85 || l < 20) {
      targetS = s * 0.7;
    }

    variants[key] = hslToHex(h, targetS, l);
  });

  return variants as BrandVariants;
};

// 统一的主题包装组件，确保所有窗口共享相同的主题逻辑
const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    isDarkMode,
    accentColor,
    contentDensity,
    cornerRadius,
    fontScale,
    reduceMotion,
    uiFont,
    codeFont,
    highContrast,
    lowSaturation,
    eyeCare,
    windowMaterial,
    sidebarWidth,
    backgroundImage,
    backgroundOpacity,
    nightAutoDark,
    nightStart,
    nightEnd,
    syncNightAutoTheme,
  } = useThemeStore();

  const radius = RADIUS_PRESETS[cornerRadius] ?? RADIUS_PRESETS.small;

  // 窗口材质对主窗口与所有独立子窗口统一生效，由各窗口自行调用原生接口并挂载材质属性
  const effectiveMaterial = windowMaterial;

  // 变量写在 documentElement 上，Fluent 的 Portal 弹窗（挂到 body）也能读到。
  React.useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--admt-radius-card", radius.card);
    root.style.setProperty("--admt-radius-panel", radius.panel);
    root.style.setProperty("--admt-radius-control", radius.control);
    root.style.setProperty("--admt-radius-fine", radius.fine);
    root.style.setProperty("--admt-radius-pill", radius.pill);
    root.style.setProperty("--admt-radius-tab", radius.tab);
  }, [radius]);

  // 字号字体、辅助显示、背景与壁纸等外观变量统一落在 html 上，供 global.css 响应
  React.useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--admt-font-ui", UI_FONT_STACKS[uiFont] ?? UI_FONT_STACKS.system);
    root.style.setProperty("--admt-font-mono", CODE_FONT_STACKS[codeFont] ?? CODE_FONT_STACKS.cascadia);
    root.style.setProperty("--admt-sidebar-width", `${sidebarWidth}px`);
    root.setAttribute("data-admt-reduce-motion", reduceMotion ? "true" : "false");
    root.setAttribute("data-admt-high-contrast", highContrast ? "true" : "false");
    root.setAttribute("data-admt-low-saturation", lowSaturation ? "true" : "false");
    root.setAttribute("data-admt-eye-care", eyeCare ? "true" : "false");
    root.setAttribute("data-admt-material", effectiveMaterial);
    root.setAttribute("data-admt-dark", isDarkMode ? "true" : "false");
    root.setAttribute("data-admt-translucent", backgroundImage || effectiveMaterial !== "none" ? "true" : "false");

    // 壁纸叠层：opacity 越低，同主题色遮罩越浓，保证文字可读
    const opacity = Math.min(100, Math.max(0, backgroundOpacity));
    const veilAlpha = backgroundImage ? ((100 - opacity) / 100).toFixed(2) : "0";
    const veilRgb = isDarkMode ? "16, 16, 18" : "255, 255, 255";
    root.style.setProperty("--admt-wallpaper", backgroundImage ? `url("${backgroundImage}")` : "none");
    root.style.setProperty("--admt-wallpaper-veil", `rgba(${veilRgb}, ${veilAlpha})`);
  }, [
    uiFont,
    codeFont,
    sidebarWidth,
    reduceMotion,
    highContrast,
    lowSaturation,
    eyeCare,
    effectiveMaterial,
    isDarkMode,
    backgroundImage,
    backgroundOpacity,
  ]);

  // 界面字号与全局缩放：通过 WebView 缩放实现（px 布局与 100vh 同步缩放）
  React.useEffect(() => {
    const scale = FONT_SCALE_PRESETS[fontScale] ?? 1;
    const clearCssFallback = () => {
      document.documentElement.style.removeProperty("--admt-font-scale");
      document.body.style.zoom = "";
      document.body.style.width = "";
      document.body.style.height = "";
    };
    getCurrentWebviewWindow()
      .setZoom(scale)
      .then(() => clearCssFallback())
      .catch((error) => {
        clearCssFallback();
        logService.warn('设置界面缩放失败，回退为 CSS 缩放', 'main', error);
        if (scale === 1) return;
        // CSS 回退：缩放 body 并反向补偿宽高，避免 100vh 区域缩小后留下空白
        document.documentElement.style.setProperty("--admt-font-scale", String(scale));
        document.body.style.zoom = String(scale);
        document.body.style.width = `${(100 / scale).toFixed(3)}vw`;
        document.body.style.height = `${(100 / scale).toFixed(3)}vh`;
      });
  }, [fontScale]);

  // 夜间自动深色：每 30 秒检查一次是否进入/离开夜间时段
  React.useEffect(() => {
    syncNightAutoTheme();
    const timer = window.setInterval(() => syncNightAutoTheme(), 30000);
    return () => window.clearInterval(timer);
  }, [syncNightAutoTheme, nightAutoDark, nightStart, nightEnd]);

  // 原生窗口材质（毛玻璃/亚克力），主窗口与子窗口均按当前设置应用；失败时回退为纯 CSS 背景
  React.useEffect(() => {
    invoke("set_window_material", { material: windowMaterial, dark: isDarkMode }).catch((error) => {
      logService.debug('设置窗口材质失败', 'main', error);
    });
  }, [windowMaterial, isDarkMode]);

  const theme = React.useMemo(() => {
    const brand = generateBrandVariants(accentColor || "#0078d4");
    const baseTheme = isDarkMode ? createDarkTheme(brand) : createLightTheme(brand);

    // Fluent 主题令牌同步跟随圆角档位，胶囊按钮/选项卡保持 9999px。
    const finalTheme: Theme = {
      ...baseTheme,
      borderRadiusNone: "0",
      borderRadiusSmall: radius.fine,
      borderRadiusMedium: radius.control,
      borderRadiusLarge: radius.card,
      borderRadiusXLarge: radius.card,
      borderRadiusCircular: radius.pill,
      fontFamilyBase: UI_FONT_STACKS[uiFont] ?? UI_FONT_STACKS.system,
      fontFamilyMonospace: CODE_FONT_STACKS[codeFont] ?? CODE_FONT_STACKS.cascadia,
    };

    // 应用内容密度 (间距) 设置
    if (contentDensity === 'compact') {
      finalTheme.spacingHorizontalXS = "2px";
      finalTheme.spacingHorizontalS = "4px";
      finalTheme.spacingHorizontalM = "8px";
      finalTheme.spacingHorizontalL = "12px";
      finalTheme.spacingHorizontalXL = "16px";
      
      finalTheme.spacingVerticalXS = "2px";
      finalTheme.spacingVerticalS = "4px";
      finalTheme.spacingVerticalM = "8px";
      finalTheme.spacingVerticalL = "12px";
      finalTheme.spacingVerticalXL = "16px";

      // 额外对一些组件常用的间距进行微调
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (finalTheme as any).spacingHorizontalXXL = "24px";
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (finalTheme as any).spacingVerticalXXL = "24px";
    }

    return finalTheme;
  }, [isDarkMode, accentColor, cornerRadius, contentDensity, radius, uiFont, codeFont]);

  const densityClassName = contentDensity === 'compact' ? 'fui-FluentProvider--compact' : '';
  const themeClassName = `${densityClassName} ${isDarkMode ? 'fui-FluentProvider--dark' : 'fui-FluentProvider--light'}`;

  return (
    <FluentProvider theme={theme} className={themeClassName}>
      {children}
      <AppContextMenu />
    </FluentProvider>
  );
};

function useSystemThemeAutoSync() {
  const followSystemTheme = useThemeStore((s) => s.followSystemTheme);
  const updateThemeBasedOnSystem = useThemeStore((s) => s.updateThemeBasedOnSystem);

  useEffect(() => {
    if (!followSystemTheme) return;

    // 1. 立即执行一次同步
    updateThemeBasedOnSystem();

    // 2. 监听 matchMedia
    let mediaQuery: MediaQueryList | null = null;
    let mqHandler: (() => void) | null = null;
    if (typeof window !== "undefined" && window.matchMedia) {
      mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      mqHandler = () => {
        if (useThemeStore.getState().followSystemTheme) {
          updateThemeBasedOnSystem();
        }
      };
      mediaQuery.addEventListener("change", mqHandler);
    }

    // 3. 监听 Tauri 窗口原生主题变化事件
    let unlistenTheme: (() => void) | null = null;
    let disposed = false;
    getCurrentWebviewWindow()
      .onThemeChanged(() => {
        if (useThemeStore.getState().followSystemTheme) {
          updateThemeBasedOnSystem();
        }
      })
      .then((unlisten) => {
        if (disposed) {
          unlisten();
          return;
        }
        unlistenTheme = unlisten;
      })
      .catch((err) => logService.debug('注册主题监听失败', 'main', String(err)));

    // 4. 窗口获得焦点时检查（在 Windows 设置切换主题后点击应用即可生效）
    const handleFocus = () => {
      if (useThemeStore.getState().followSystemTheme) {
        updateThemeBasedOnSystem();
      }
    };
    window.addEventListener("focus", handleFocus);

    // 5. 极低开销轮询检查（每 2.5 秒一次）
    const intervalId = window.setInterval(() => {
      if (useThemeStore.getState().followSystemTheme) {
        updateThemeBasedOnSystem();
      }
    }, 2500);

    return () => {
      disposed = true;
      if (mediaQuery && mqHandler) {
        mediaQuery.removeEventListener("change", mqHandler);
      }
      if (unlistenTheme) {
        unlistenTheme();
      }
      window.removeEventListener("focus", handleFocus);
      window.clearInterval(intervalId);
    };
  }, [followSystemTheme, updateThemeBasedOnSystem]);
}

function AppWithTheme() {
  const [, setHasAcceptedTerms] = useState(true);
  const { setCurrentPhase } = useStartupFlowStore();
  const {
    hasCompletedPrivacySetup,
    hasAcceptedPrivacyPolicy,
    hasAcceptedUserAgreement,
  } = usePrivacyConsentStore();
  const { config } = useAppStore();

  useEffect(() => {
    if (config.language && i18n.language !== config.language) {
      i18n.changeLanguage(config.language);
    }
  }, [config.language]);

  useEffect(() => {
    const checkTermsAcceptance = () => {
      try {
        const needsToShowConsent = shouldShowPrivacyConsent();
        const hasAcceptedAllTerms = hasCompletedPrivacySetup && hasAcceptedPrivacyPolicy && hasAcceptedUserAgreement;
        if (needsToShowConsent || !hasAcceptedAllTerms) {
          setHasAcceptedTerms(false);
          setCurrentPhase("privacy-consent");
        } else {
          setHasAcceptedTerms(true);
        }
      } catch (_error) {
        setHasAcceptedTerms(false);
        setCurrentPhase("privacy-consent");
      }
    };
    checkTermsAcceptance();
  }, [setCurrentPhase, hasCompletedPrivacySetup, hasAcceptedPrivacyPolicy, hasAcceptedUserAgreement]);

  return (
    <ThemeProvider>
      <App />
    </ThemeProvider>
  );
}

function CommandLineWindowWithTheme() {
  return (
    <ThemeProvider>
      <React.Suspense fallback={null}>
        <CommandLineWindow />
      </React.Suspense>
    </ThemeProvider>
  );
}

function LogsWindowWithTheme() {
  return (
    <ThemeProvider>
      <React.Suspense fallback={null}>
        <LogsWindow />
      </React.Suspense>
    </ThemeProvider>
  );
}

function AIChatWindowWithTheme() {
  return (
    <ThemeProvider>
      <React.Suspense fallback={null}>
        <AIChatWindow />
      </React.Suspense>
    </ThemeProvider>
  );
}

function SettingsWindowWithTheme() {
  return (
    <ThemeProvider>
      <React.Suspense fallback={null}>
        <SettingsWindow />
      </React.Suspense>
    </ThemeProvider>
  );
}

function DeviceSelectionWindowWithTheme() {
  return (
    <ThemeProvider>
      <React.Suspense fallback={null}>
        <DeviceSelectionWindow />
      </React.Suspense>
    </ThemeProvider>
  );
}

function CompanionWindowWithTheme() {
  return (
    <ThemeProvider>
      <React.Suspense fallback={null}>
        <CompanionWindow />
      </React.Suspense>
    </ThemeProvider>
  );
}

function Root() {
  const [label, setLabel] = useState<string | null>(null);

  // 全局系统主题自动同步
  useSystemThemeAutoSync();

  // Subscribe to across-window state changes so that ANY window gets them.
  const { subscribeToStorageChanges: themeStorageChanges } = useThemeStore();
  const { subscribeToStorageChanges: deviceStorageChanges } = useDeviceStore();
  const { subscribeToStorageChanges: aiChatStorageChanges } = useAIChatStore();
  const { subscribeToStorageChanges: appStorageChanges } = useAppStore();

  useEffect(() => {
    const themeCleanup = themeStorageChanges();
    const deviceCleanup = deviceStorageChanges();
    const aiChatCleanup = aiChatStorageChanges();
    const appCleanup = appStorageChanges();
    return () => {
      themeCleanup();
      deviceCleanup();
      aiChatCleanup();
      appCleanup();
    };
  }, [themeStorageChanges, deviceStorageChanges, aiChatStorageChanges, appStorageChanges]);

  useEffect(() => {
    setLabel(getCurrentWebviewWindow().label);
  }, []);

  if (!label) return null;

  if (label === "command-line") return <CommandLineWindowWithTheme />;
  if (label === "logs") return <LogsWindowWithTheme />;
  if (label === "ai-chat") return <AIChatWindowWithTheme />;
  if (label === "settings") return <SettingsWindowWithTheme />;
  if (label === "device-selection") return <DeviceSelectionWindowWithTheme />;
  if (label === "companion") return <CompanionWindowWithTheme />;

  return <AppWithTheme />;
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
