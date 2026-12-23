import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useThemeStore } from "../stores/themeStore";

const resetStore = () => {
  useThemeStore.getState().resetAppearance();
  useThemeStore.setState({
    nightOverrideActive: false,
    nightRestoreIsDark: null,
    nightManualOverride: false,
  });
};

describe("themeStore 显示设置扩展", () => {
  beforeEach(() => {
    localStorage.clear();
    resetStore();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetStore();
  });

  it("最近使用颜色去重、限制 5 个并自动记忆当前强调色", () => {
    const store = useThemeStore.getState();
    ["#111111", "#222222", "#333333", "#444444", "#555555", "#666666"].forEach((hex) => {
      store.setAccentColor(hex);
      store.rememberAccentColor();
    });
    expect(useThemeStore.getState().recentColors).toEqual([
      "#666666",
      "#555555",
      "#444444",
      "#333333",
      "#222222",
    ]);
    store.setAccentColor("#333333");
    store.rememberAccentColor();
    expect(useThemeStore.getState().recentColors[0]).toBe("#333333");
    expect(useThemeStore.getState().recentColors).toHaveLength(5);
    expect(useThemeStore.getState().recentColors.filter((c) => c === "#333333")).toHaveLength(1);
  });

  it("拒绝非法强调色与越界数值，侧栏宽度自动收敛", () => {
    const store = useThemeStore.getState();
    store.setAccentColor("#0071e3");
    store.setAccentColor("not-a-color");
    expect(useThemeStore.getState().accentColor).toBe("#0071e3");
    store.setSidebarWidth(999);
    expect(useThemeStore.getState().sidebarWidth).toBe(260);
    store.setSidebarWidth(10);
    expect(useThemeStore.getState().sidebarWidth).toBe(150);
    store.setBackgroundOpacity(500);
    expect(useThemeStore.getState().backgroundOpacity).toBe(100);
    store.setBackgroundOpacity(-20);
    expect(useThemeStore.getState().backgroundOpacity).toBe(0);
  });

  it("resetAppearance 复位主题、字号、字体、侧栏、壁纸与辅助选项", () => {
    const store = useThemeStore.getState();
    store.setTheme(true);
    store.setAccentColor("#ff0000");
    store.setFontScale("large");
    store.setUiFont("yahei");
    store.setCodeFont("consolas");
    store.setReduceMotion(true);
    store.setHighContrast(true);
    store.setLowSaturation(true);
    store.setEyeCare(true);
    store.setCompactTitleBar(true);
    store.setDefaultCollapseSidebar(true);
    store.setSidebarWidth(240);
    store.setBackgroundImage("data:image/jpeg;base64,AAAA");
    store.setWindowMaterial("acrylic");
    store.setNightAutoDark(true);

    useThemeStore.getState().resetAppearance();
    const s = useThemeStore.getState();
    expect(s.isDarkMode).toBe(false);
    expect(s.followSystemTheme).toBe(false);
    expect(s.accentColor).toBe("#0078d4");
    expect(s.recentColors).toEqual([]);
    expect(s.fontScale).toBe("standard");
    expect(s.uiFont).toBe("system");
    expect(s.codeFont).toBe("cascadia");
    expect(s.reduceMotion).toBe(false);
    expect(s.highContrast).toBe(false);
    expect(s.lowSaturation).toBe(false);
    expect(s.eyeCare).toBe(false);
    expect(s.compactTitleBar).toBe(false);
    expect(s.defaultCollapseSidebar).toBe(false);
    expect(s.sidebarWidth).toBe(180);
    expect(s.backgroundImage).toBeNull();
    expect(s.backgroundOpacity).toBe(100);
    expect(s.windowMaterial).toBe("none");
    expect(s.nightAutoDark).toBe(false);
  });

  it("夜间自动深色进入时段覆盖、离开时段恢复原外观", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 23, 0, 0));
    useThemeStore.setState({
      isDarkMode: false,
      followSystemTheme: false,
      nightAutoDark: true,
      nightStart: "22:00",
      nightEnd: "07:00",
    });
    useThemeStore.getState().syncNightAutoTheme();
    expect(useThemeStore.getState().isDarkMode).toBe(true);
    expect(useThemeStore.getState().nightOverrideActive).toBe(true);
    expect(useThemeStore.getState().nightRestoreIsDark).toBe(false);

    vi.setSystemTime(new Date(2026, 11, 23, 8, 0, 0));
    useThemeStore.getState().syncNightAutoTheme();
    expect(useThemeStore.getState().isDarkMode).toBe(false);
    expect(useThemeStore.getState().nightOverrideActive).toBe(false);
    expect(useThemeStore.getState().nightManualOverride).toBe(false);
  });

  it("夜间手动切换后当夜不再强制，次日夜间重新生效", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 23, 0, 0));
    useThemeStore.setState({
      isDarkMode: false,
      followSystemTheme: false,
      nightAutoDark: true,
      nightStart: "22:00",
      nightEnd: "07:00",
      nightOverrideActive: false,
      nightManualOverride: false,
      nightRestoreIsDark: null,
    });
    useThemeStore.getState().syncNightAutoTheme();
    expect(useThemeStore.getState().isDarkMode).toBe(true);

    // 用户在夜间手动切回浅色：当夜不再被覆盖
    useThemeStore.getState().toggleTheme();
    expect(useThemeStore.getState().isDarkMode).toBe(false);
    useThemeStore.getState().syncNightAutoTheme();
    expect(useThemeStore.getState().isDarkMode).toBe(false);
    expect(useThemeStore.getState().nightManualOverride).toBe(true);

    // 离开夜间时段后清除手动标记
    vi.setSystemTime(new Date(2026, 11, 23, 8, 0, 0));
    useThemeStore.getState().syncNightAutoTheme();
    expect(useThemeStore.getState().nightManualOverride).toBe(false);
    expect(useThemeStore.getState().isDarkMode).toBe(false);

    // 次日夜间重新自动进入深色
    vi.setSystemTime(new Date(2026, 11, 23, 22, 30, 0));
    useThemeStore.getState().syncNightAutoTheme();
    expect(useThemeStore.getState().isDarkMode).toBe(true);
    expect(useThemeStore.getState().nightOverrideActive).toBe(true);
  });

  it("JSON 配置字段覆盖全部显示设置持久化项", () => {
    const store = useThemeStore.getState();
    store.setWindowMaterial("blur");
    store.setBackgroundImage("data:image/jpeg;base64,BBBB");
    store.setShowTitleBarButtons(false);
    store.setCompactTitleBar(true);
    const raw = localStorage.getItem("hout-theme-storage");
    expect(raw).toBeTruthy();
    const saved = JSON.parse(raw || "{}").state;
    expect(saved.windowMaterial).toBe("blur");
    expect(saved.backgroundImage).toBe("data:image/jpeg;base64,BBBB");
    expect(saved.showTitleBarButtons).toBe(false);
    expect(saved.compactTitleBar).toBe(true);
    expect(saved).not.toHaveProperty("nightOverrideActive");
  });
});
