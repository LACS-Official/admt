import React, { useState, useEffect, useRef } from "react";
import {
  makeStyles,
  Text,
  Switch,
  TabList,
  Tab,
  Button,
  Input,
  Select,
  Slider,
  mergeClasses,
  shorthands,
} from "@fluentui/react-components";
import {
  ArrowReset24Regular,
  WeatherSunny20Regular,
  WeatherMoon20Regular,
  Desktop20Regular,
  Image24Regular,
} from "@fluentui/react-icons";
import { ChromePicker } from 'react-color';
import { useTranslation } from "react-i18next";
import { useThemeStore } from "../../stores/themeStore";
import { useAppStore } from "../../stores/appStore";
import {
  CodeFontKey,
  extractDominantColorFromImage,
  fileToWallpaperDataUrl,
  FontScaleLevel,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  UiFontKey,
  WindowMaterial,
} from "../../utils/appearanceUtils";

const useStyles = makeStyles({
  container: {
    padding: "0",
    backgroundColor: "transparent",
  },
  content: {
    display: "flex",
    flexDirection: "column",
    gap: "22px",
    width: "100%",
    margin: "0 auto",
  },
  card: {
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    boxShadow: "0 1px 2px rgba(0, 0, 0, 0.04)",
    backgroundColor: "var(--colorNeutralBackground1)",
  },
  cardHeader: {
    padding: "12px 16px 4px 16px",
    "& .fui-CardHeader__image": {
      paddingRight: "10px",
    },
    "& .fui-CardHeader__image svg": {
      width: "20px",
      height: "20px",
    },
  },
  cardContent: {
    padding: "4px 16px 12px 16px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  settingRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    width: "100%",
    gap: "12px",
    padding: "4px 0",
  },
  rowInfo: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    flex: 1,
    minWidth: 0,
  },
  settingDescription: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
    lineHeight: "1.4",
  },
  segmentedPillContainer: {
    backgroundColor: "var(--colorNeutralBackground3)",
    borderRadius: "calc(var(--admt-radius-control) + 5px)",
    padding: "3px",
    display: "inline-flex",
    alignItems: "center",
    border: "1px solid var(--colorNeutralStroke2)",
    flexShrink: 0,
    "& .fui-TabList": {
      minHeight: "28px",
      backgroundColor: "transparent",
    },
    "& .fui-Tab": {
      fontSize: "12px",
      padding: "4px 12px",
      minHeight: "28px",
      borderRadius: "calc(var(--admt-radius-control) + 2px)",
      transition: "all 0.15s ease",
      border: "none",
      fontWeight: 500,
      color: "var(--colorNeutralForeground2)",
      "&[aria-selected='true']": {
        backgroundColor: "var(--colorNeutralBackground1)",
        color: "var(--colorBrandForeground1)",
        boxShadow: "0 2px 6px -1px rgba(0, 0, 0, 0.08)",
        fontWeight: 600,
      },
    },
  },
  // 强调色色盘
  colorPickerSection: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    padding: "4px 0",
  },
  paletteWrap: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    flexWrap: "wrap",
    marginTop: "4px",
  },
  presetCircle: {
    width: "28px",
    height: "28px",
    borderRadius: "50%",
    cursor: "pointer",
    border: "2px solid transparent",
    transition: "transform 0.18s ease, box-shadow 0.18s ease",
    ":hover": {
      transform: "scale(1.15)",
    },
  },
  presetCircleActive: {
    boxShadow: "0 0 0 2px var(--colorNeutralBackground1), 0 0 0 4px var(--colorBrandForeground1)",
    transform: "scale(1.1)",
  },
  recentWrap: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    flexWrap: "wrap",
    paddingTop: "2px",
  },
  recentCircle: {
    width: "20px",
    height: "20px",
    borderRadius: "50%",
    cursor: "pointer",
    border: "1px solid var(--colorNeutralStroke2)",
    transition: "transform 0.18s ease",
    ":hover": {
      transform: "scale(1.15)",
    },
  },
  customColorTrigger: {
    width: "28px",
    height: "28px",
    borderRadius: "50%",
    cursor: "pointer",
    border: "2px solid var(--colorNeutralStroke1)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    transition: "transform 0.18s ease",
    ":hover": {
      transform: "scale(1.1)",
    },
  },
  pickerPopover: {
    position: "absolute",
    right: 0,
    top: "38px",
    zIndex: 200,
    borderRadius: "var(--admt-radius-card)",
    overflow: "hidden",
    boxShadow: "0 16px 36px -4px rgba(0, 0, 0, 0.22)",
    border: "1px solid var(--colorNeutralStroke2)",
  },
  pickerBackdrop: {
    position: "fixed",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 199,
  },
  // 密度预览卡片
  densityGrid: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "12px",
    marginTop: "8px",
  },
  densityTile: {
    padding: "14px 16px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    cursor: "pointer",
    borderRadius: "var(--admt-radius-card)",
    border: "1.5px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground2)",
    transition: "all 0.18s cubic-bezier(0.16, 1, 0.3, 1)",
    ":hover": {
      backgroundColor: "var(--colorNeutralBackground2Hover)",
      ...shorthands.borderColor("var(--colorNeutralStroke1)"),
    },
  },
  densityTileActive: {
    ...shorthands.borderColor("var(--colorBrandStroke1)"),
    backgroundColor: "var(--colorBrandBackground2)",
  },
  densityPreviewMock: {
    display: "flex",
    flexDirection: "column",
    padding: "8px",
    borderRadius: "var(--admt-radius-control)",
    backgroundColor: "var(--colorNeutralBackground1)",
    border: "1px solid var(--colorNeutralStroke2)",
  },
  densityLine: {
    height: "4px",
    borderRadius: "var(--admt-radius-pill)",
    backgroundColor: "var(--colorNeutralStroke1)",
  },
  hiddenInput: {
    display: "none",
  },
  selectControl: {
    minWidth: "150px",
    flexShrink: 0,
  },
  sliderControl: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexShrink: 0,
  },
  valueText: {
    minWidth: "44px",
    textAlign: "right",
    fontVariantNumeric: "tabular-nums",
    color: "var(--colorNeutralForeground2)",
  },
  timeRange: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    flexShrink: 0,
  },
  wallpaperPreview: {
    width: "100%",
    height: "112px",
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundSize: "cover",
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
    backgroundColor: "var(--colorNeutralBackground3)",
  },
  wallpaperPreviewEmpty: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    color: "var(--colorNeutralForeground3)",
    border: "1px dashed var(--colorNeutralStroke2)",
  },
  wallpaperActions: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    flexWrap: "wrap",
  },
  errorText: {
    fontSize: "12px",
    color: "var(--colorPaletteRedForeground1)",
    lineHeight: "1.4",
  },
  footerCard: {
    gridColumn: "1 / -1",
    padding: "12px 16px",
  },
  footerRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
  },
});

const DisplaySettingsPanel: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();
  const {
    isDarkMode,
    followSystemTheme,
    setTheme,
    setFollowSystemTheme,
    updateThemeBasedOnSystem,
    accentColor,
    setAccentColor,
    recentColors,
    rememberAccentColor,
    contentDensity,
    setContentDensity,
    cornerRadius,
    setCornerRadius,
    fontScale,
    setFontScale,
    reduceMotion,
    setReduceMotion,
    uiFont,
    setUiFont,
    codeFont,
    setCodeFont,
    showTitleBarButtons,
    setShowTitleBarButtons,
    compactTitleBar,
    setCompactTitleBar,
    defaultCollapseSidebar,
    setDefaultCollapseSidebar,
    sidebarWidth,
    setSidebarWidth,
    backgroundImage,
    setBackgroundImage,
    backgroundOpacity,
    setBackgroundOpacity,
    windowMaterial,
    setWindowMaterial,
    nightAutoDark,
    setNightAutoDark,
    nightStart,
    setNightStart,
    nightEnd,
    setNightEnd,
    eyeCare,
    setEyeCare,
    highContrast,
    setHighContrast,
    lowSaturation,
    setLowSaturation,
    resetAppearance,
  } = useThemeStore();
  const { updateConfig } = useAppStore();
  const setSidebarCollapsed = useAppStore((state) => state.setSidebarCollapsed);

  const [showColorPicker, setShowColorPicker] = useState(false);
  const [wallpaperBusy, setWallpaperBusy] = useState(false);
  const [wallpaperError, setWallpaperError] = useState<string | null>(null);
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);

  // 当开启跟随系统时，确保立即执行一次同步
  useEffect(() => {
    if (followSystemTheme) {
      updateThemeBasedOnSystem();
    }
  }, [followSystemTheme, updateThemeBasedOnSystem]);

  const handleThemeTabSelect = async (val: string) => {
    if (val === 'system') {
      setFollowSystemTheme(true);
      await updateThemeBasedOnSystem();
      updateConfig({ theme: "auto" });
    } else {
      setFollowSystemTheme(false);
      const isDark = val === 'dark';
      setTheme(isDark);
      updateConfig({ theme: isDark ? "dark" : "light" });
    }
  };

  const handlePresetAccent = (hex: string) => {
    setAccentColor(hex);
    rememberAccentColor(hex);
  };

  const handleCloseColorPicker = () => {
    setShowColorPicker(false);
    rememberAccentColor();
  };

  const handleResetAccent = () => {
    setAccentColor("#0071e3");
    rememberAccentColor("#0071e3");
  };

  const handleWallpaperPick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setWallpaperError(null);
    if (file.size > 20 * 1024 * 1024) {
      setWallpaperError(t('settings.wallpaper_too_large', '图片过大，请选择 20MB 以内的图片'));
      return;
    }
    setWallpaperBusy(true);
    try {
      const dataUrl = await fileToWallpaperDataUrl(file);
      setBackgroundImage(dataUrl);
      // 选择壁纸后自动提取主色作为强调色
      try {
        const dominant = await extractDominantColorFromImage(dataUrl);
        if (dominant) {
          setAccentColor(dominant);
          rememberAccentColor(dominant);
        }
      } catch {
        // 取色失败不影响壁纸设置
      }
    } catch (error) {
      setWallpaperError(error instanceof Error ? error.message : t('settings.wallpaper_load_failed', '壁纸加载失败'));
    } finally {
      setWallpaperBusy(false);
    }
  };

  const handleExtractAccentFromWallpaper = async () => {
    if (!backgroundImage) return;
    setWallpaperError(null);
    setWallpaperBusy(true);
    try {
      const dominant = await extractDominantColorFromImage(backgroundImage);
      if (dominant) {
        setAccentColor(dominant);
        rememberAccentColor(dominant);
      } else {
        setWallpaperError(t('settings.wallpaper_no_dominant', '未能从壁纸中提取到合适的主色'));
      }
    } catch {
      setWallpaperError(t('settings.wallpaper_extract_failed', '提取壁纸主色失败'));
    } finally {
      setWallpaperBusy(false);
    }
  };

  const handleResetAppearance = () => {
    resetAppearance();
    updateConfig({ theme: "light" });
    setShowColorPicker(false);
    setWallpaperError(null);
  };

  // 预设高质感色系
  const colorPresets = [
    { name: '科技蓝', hex: '#0071e3' },
    { name: '极光青', hex: '#008272' },
    { name: '活力橙', hex: '#d83b01' },
    { name: '人文紫', hex: '#5c2d91' },
    { name: '深邃黑', hex: '#323130' },
    { name: '宝石红', hex: '#a4262c' },
    { name: '青柠绿', hex: '#107c10' },
    { name: '深海蓝', hex: '#004578' },
  ];

  const currentThemeTab = followSystemTheme ? 'system' : (isDarkMode ? 'dark' : 'light');

  return (
    <div className={styles.container}>
      <input
        ref={wallpaperInputRef}
        type="file"
        accept="image/*"
        className={styles.hiddenInput}
        onChange={handleWallpaperPick}
      />
      <div className={styles.content}>
        <section className="admt-settings-section" data-settings-section="appearance">
          <div className="admt-settings-section-head">
            <h2 className="admt-settings-section-title">{t('settings.personalization', '外观与主题配色')}</h2>
            <p className="admt-settings-section-desc">定制软件视觉风格与强调色，打造个性化工作台</p>
          </div>
          <div className="admt-settings-card">
            <div className="admt-settings-row" data-setting-id="display.theme">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.theme')}</span>
              </div>
              <div className="admt-settings-row-control">
                <div className={styles.segmentedPillContainer}>
                  <TabList
                    className="admt-tablist-bare"
                    selectedValue={currentThemeTab}
                    onTabSelect={(_, d) => handleThemeTabSelect(d.value as string)}
                    appearance="subtle"
                  >
                    <Tab value="light" icon={<WeatherSunny20Regular />}>
                      {t('settings.theme_light')}
                    </Tab>
                    <Tab value="dark" icon={<WeatherMoon20Regular />}>
                      {t('settings.theme_dark')}
                    </Tab>
                    <Tab value="system" icon={<Desktop20Regular />}>
                      {t('settings.theme_system')}
                    </Tab>
                  </TabList>
                </div>
              </div>
            </div>

            <div className="admt-settings-row admt-settings-row--stacked" data-setting-id="display.accent">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
                <div className="admt-settings-row-info">
                  <span className="admt-settings-row-title">{t('settings.accent_color')}</span>
                  <span className="admt-settings-row-desc">{t('settings.accent_color_desc')}</span>
                </div>
                <div className="admt-settings-row-control">
                  <Button
                    appearance="subtle"
                    size="small"
                    icon={<ArrowReset24Regular />}
                    onClick={handleResetAccent}
                    title={t('settings.reset_color')}
                  >
                    {t('settings.reset_color', '重置默认')}
                  </Button>
                </div>
              </div>

              <div className={styles.paletteWrap}>
                {colorPresets.map(color => (
                  <div
                    key={color.hex}
                    className={mergeClasses(
                      styles.presetCircle,
                      accentColor.toLowerCase() === color.hex.toLowerCase() && styles.presetCircleActive
                    )}
                    style={{ backgroundColor: color.hex }}
                    title={color.name}
                    onClick={() => handlePresetAccent(color.hex)}
                  />
                ))}

                <div style={{ position: 'relative' }}>
                  <div
                    className={styles.customColorTrigger}
                    style={{ backgroundColor: accentColor }}
                    onClick={() => {
                      if (showColorPicker) handleCloseColorPicker();
                      else setShowColorPicker(true);
                    }}
                    title={t('settings.custom_color_picker', '自定义拾色器')}
                  />
                  {showColorPicker && (
                    <>
                      <div
                        className={styles.pickerBackdrop}
                        onClick={handleCloseColorPicker}
                      />
                      <div className={styles.pickerPopover}>
                        <ChromePicker
                          color={accentColor}
                          onChange={(color) => setAccentColor(color.hex)}
                          disableAlpha={true}
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>

              {recentColors.length > 0 && (
                <div className={styles.recentWrap}>
                  <Text size={200} className="admt-settings-row-desc">
                    {t('settings.recent_colors', '最近使用')}
                  </Text>
                  {recentColors.map((hex) => (
                    <div
                      key={hex}
                      className={styles.recentCircle}
                      style={{ backgroundColor: hex }}
                      title={hex}
                      onClick={() => {
                        setAccentColor(hex);
                        rememberAccentColor(hex);
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="admt-settings-section" data-settings-section="layout">
          <div className="admt-settings-section-head">
            <h2 className="admt-settings-section-title">{t('settings.layout_font_title', '界面布局与字体')}</h2>
            <p className="admt-settings-section-desc">{t('settings.layout_font_desc', '调节圆角、信息密度、界面缩放与字体')}</p>
          </div>
          <div className="admt-settings-card">
            <div className="admt-settings-row" data-setting-id="display.radius">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.corner_radius')}</span>
              </div>
              <div className="admt-settings-row-control">
                <div className={styles.segmentedPillContainer}>
                  <TabList
                    className="admt-tablist-bare"
                    selectedValue={cornerRadius}
                    onTabSelect={(_, d) => setCornerRadius(d.value as 'small' | 'medium' | 'large')}
                    appearance="subtle"
                  >
                    <Tab value="small">{t('settings.radius_small', 'Fluent 小圆角')}</Tab>
                    <Tab value="medium">{t('settings.radius_medium', '标准')}</Tab>
                    <Tab value="large">{t('settings.radius_large', 'iOS 大圆角')}</Tab>
                  </TabList>
                </div>
              </div>
            </div>

            <div className="admt-settings-row admt-settings-row--stacked" data-setting-id="display.density">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.content_density')}</span>
                <span className="admt-settings-row-desc">{t('settings.content_density_desc')}</span>
              </div>
              <div className={styles.densityGrid}>
                <div
                  className={mergeClasses(styles.densityTile, contentDensity === 'comfortable' && styles.densityTileActive)}
                  onClick={() => setContentDensity('comfortable')}
                >
                  <div className={styles.densityPreviewMock} style={{ gap: "6px" }}>
                    <div className={styles.densityLine} style={{ width: '80%' }} />
                    <div className={styles.densityLine} style={{ backgroundColor: accentColor, width: '45%' }} />
                    <div className={styles.densityLine} style={{ width: '65%' }} />
                  </div>
                  <div>
                    <Text size={200} weight="semibold" style={{ display: 'block' }}>
                      {t('settings.comfortable', '宽适模式 (Comfortable)')}
                    </Text>
                    <Text size={100} style={{ color: "var(--colorNeutralForeground3)" }}>
                      舒缓的留白呼吸感，适合桌面大屏
                    </Text>
                  </div>
                </div>

                <div
                  className={mergeClasses(styles.densityTile, contentDensity === 'compact' && styles.densityTileActive)}
                  onClick={() => setContentDensity('compact')}
                >
                  <div className={styles.densityPreviewMock} style={{ gap: "3px" }}>
                    <div className={styles.densityLine} style={{ width: '80%' }} />
                    <div className={styles.densityLine} style={{ backgroundColor: accentColor, width: '45%' }} />
                    <div className={styles.densityLine} style={{ width: '65%' }} />
                  </div>
                  <div>
                    <Text size={200} weight="semibold" style={{ display: 'block' }}>
                      {t('settings.compact', '紧凑模式 (Compact)')}
                    </Text>
                    <Text size={100} style={{ color: "var(--colorNeutralForeground3)" }}>
                      高密度信息展示，操控视野更大
                    </Text>
                  </div>
                </div>
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="display.font-scale">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.font_scale', '界面字号与缩放')}</span>
                <span className="admt-settings-row-desc">
                  {t('settings.font_scale_desc', '整体缩放界面，4K 大屏可调大、小屏可调小')}
                </span>
              </div>
              <div className="admt-settings-row-control">
                <div className={styles.segmentedPillContainer}>
                  <TabList
                    className="admt-tablist-bare"
                    selectedValue={fontScale}
                    onTabSelect={(_, d) => setFontScale(d.value as FontScaleLevel)}
                    appearance="subtle"
                  >
                    <Tab value="small">{t('settings.font_scale_small', '小 90%')}</Tab>
                    <Tab value="standard">{t('settings.font_scale_standard', '标准')}</Tab>
                    <Tab value="large">{t('settings.font_scale_large', '大 110%')}</Tab>
                  </TabList>
                </div>
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="display.ui-font">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.ui_font', '界面字体')}</span>
                <span className="admt-settings-row-desc">{t('settings.ui_font_desc', '全局界面文字使用的字体')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Select
                  className={styles.selectControl}
                  value={uiFont}
                  onChange={(_, data) => setUiFont(data.value as UiFontKey)}
                  aria-label={t('settings.ui_font', '界面字体')}
                >
                  <option value="system">{t('settings.font_follow_system', '跟随系统')}</option>
                  <option value="yahei">{t('settings.font_yahei', '微软雅黑')}</option>
                  <option value="sourcehan">{t('settings.font_sourcehan', '思源黑体')}</option>
                </Select>
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="display.code-font">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.code_font', '代码与日志字体')}</span>
                <span className="admt-settings-row-desc">{t('settings.code_font_desc', '命令行、日志与代码块使用的等宽字体')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Select
                  className={styles.selectControl}
                  value={codeFont}
                  onChange={(_, data) => setCodeFont(data.value as CodeFontKey)}
                  aria-label={t('settings.code_font', '代码与日志字体')}
                >
                  <option value="cascadia">Cascadia Code</option>
                  <option value="jetbrains">JetBrains Mono</option>
                  <option value="consolas">Consolas</option>
                </Select>
              </div>
            </div>
          </div>
        </section>

        <section className="admt-settings-section" data-settings-section="titlebar">
          <div className="admt-settings-section-head">
            <h2 className="admt-settings-section-title">{t('settings.titlebar_statusbar_title', '标题栏与状态栏')}</h2>
            <p className="admt-settings-section-desc">{t('settings.titlebar_statusbar_desc', '控制标题栏与底部状态栏显示哪些内容')}</p>
          </div>
          <div className="admt-settings-card">
            <div className="admt-settings-row" data-setting-id="display.titlebar-buttons">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.show_title_bar_buttons')}</span>
                <span className="admt-settings-row-desc">{t('settings.show_title_bar_buttons_desc')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={showTitleBarButtons}
                  onChange={(_, data) => setShowTitleBarButtons(data.checked === true)}
                />
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="display.compact-titlebar">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.compact_title_bar', '紧凑标题栏')}</span>
                <span className="admt-settings-row-desc">{t('settings.compact_title_bar_desc', '降低标题栏高度，为内容区腾出更多空间')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={compactTitleBar}
                  onChange={(_, data) => setCompactTitleBar(data.checked === true)}
                />
              </div>
            </div>
          </div>
        </section>

        <section className="admt-settings-section" data-settings-section="sidebar">
          <div className="admt-settings-section-head">
            <h2 className="admt-settings-section-title">{t('settings.sidebar_layout_title', '侧栏布局')}</h2>
            <p className="admt-settings-section-desc">{t('settings.sidebar_layout_desc', '设置侧栏启动时的折叠状态与展开宽度')}</p>
          </div>
          <div className="admt-settings-card">
            <div className="admt-settings-row" data-setting-id="display.sidebar-collapse">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.default_collapse_sidebar', '启动时默认折叠侧栏')}</span>
                <span className="admt-settings-row-desc">{t('settings.default_collapse_sidebar_desc', '应用启动后左侧导航默认收起为图标栏')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={defaultCollapseSidebar}
                  onChange={(_, data) => {
                    const checked = data.checked === true;
                    setDefaultCollapseSidebar(checked);
                    if (checked) setSidebarCollapsed(true);
                  }}
                />
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="display.sidebar-width">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.sidebar_width', '侧栏宽度')}</span>
                <span className="admt-settings-row-desc">{t('settings.sidebar_width_desc', '调整侧栏展开时的宽度（{min}–{max}px）', { min: MIN_SIDEBAR_WIDTH, max: MAX_SIDEBAR_WIDTH })}</span>
              </div>
              <div className="admt-settings-row-control">
                <div className={styles.sliderControl}>
                  <Slider
                    min={MIN_SIDEBAR_WIDTH}
                    max={MAX_SIDEBAR_WIDTH}
                    step={10}
                    value={sidebarWidth}
                    onChange={(_, data) => setSidebarWidth(data.value)}
                    aria-label={t('settings.sidebar_width', '侧栏宽度')}
                    style={{ width: "140px" }}
                  />
                  <Text size={200} className={styles.valueText}>{sidebarWidth}px</Text>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="admt-settings-section" data-settings-section="background">
          <div className="admt-settings-section-head">
            <h2 className="admt-settings-section-title">{t('settings.background_material_title', '背景与窗口材质')}</h2>
            <p className="admt-settings-section-desc">{t('settings.background_material_desc', '自定义壁纸、界面透明度与原生毛玻璃/亚克力效果')}</p>
          </div>
          <div className="admt-settings-card">
            <div className="admt-settings-row admt-settings-row--stacked" data-setting-id="display.wallpaper">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.wallpaper', '壁纸')}</span>
                <span className="admt-settings-row-desc">
                  {t('settings.wallpaper_auto_accent_hint', '选择壁纸后会自动提取主色作为强调色，图片仅保存在本机')}
                </span>
              </div>
              {backgroundImage ? (
                <div
                  className={styles.wallpaperPreview}
                  style={{ backgroundImage: `url("${backgroundImage}")` }}
                  role="img"
                  aria-label={t('settings.wallpaper_preview', '壁纸预览')}
                />
              ) : (
                <div className={mergeClasses(styles.wallpaperPreview, styles.wallpaperPreviewEmpty)}>
                  <Image24Regular />
                  <Text size={200}>{t('settings.wallpaper_empty', '尚未设置壁纸')}</Text>
                </div>
              )}

              <div className={styles.wallpaperActions}>
                <Button
                  appearance="secondary"
                  size="small"
                  icon={<Image24Regular />}
                  disabled={wallpaperBusy}
                  onClick={() => wallpaperInputRef.current?.click()}
                >
                  {backgroundImage
                    ? t('settings.change_wallpaper', '更换壁纸')
                    : t('settings.choose_wallpaper', '选择壁纸')}
                </Button>
                <Button
                  appearance="secondary"
                  size="small"
                  disabled={!backgroundImage || wallpaperBusy}
                  onClick={handleExtractAccentFromWallpaper}
                >
                  {t('settings.extract_accent_from_wallpaper', '从壁纸取色')}
                </Button>
                {backgroundImage && (
                  <Button
                    appearance="subtle"
                    size="small"
                    onClick={() => {
                      setBackgroundImage(null);
                      setWallpaperError(null);
                    }}
                  >
                    {t('settings.remove_wallpaper', '移除壁纸')}
                  </Button>
                )}
              </div>

              {wallpaperError && <Text className={styles.errorText}>{wallpaperError}</Text>}
            </div>

            <div className="admt-settings-row" data-setting-id="display.wallpaper-strength">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.wallpaper_strength', '壁纸强度')}</span>
                <span className="admt-settings-row-desc">{t('settings.wallpaper_strength_desc', '数值越低，壁纸越淡、文字越清晰')}</span>
              </div>
              <div className="admt-settings-row-control">
                <div className={styles.sliderControl}>
                  <Slider
                    min={0}
                    max={100}
                    step={5}
                    value={backgroundOpacity}
                    disabled={!backgroundImage}
                    onChange={(_, data) => setBackgroundOpacity(data.value)}
                    aria-label={t('settings.wallpaper_strength', '壁纸强度')}
                    style={{ width: "140px" }}
                  />
                  <Text size={200} className={styles.valueText}>{backgroundOpacity}%</Text>
                </div>
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="display.window-material">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.window_material', '窗口材质')}</span>
                <span className="admt-settings-row-desc">{t('settings.window_material_desc', '毛玻璃与亚克力为系统原生效果，需 Windows 或 macOS；其他平台自动回退为半透明')}</span>
              </div>
              <div className="admt-settings-row-control">
                <div className={styles.segmentedPillContainer}>
                  <TabList
                    className="admt-tablist-bare"
                    selectedValue={windowMaterial}
                    onTabSelect={(_, d) => setWindowMaterial(d.value as WindowMaterial)}
                    appearance="subtle"
                  >
                    <Tab value="none">{t('settings.material_none', '关闭')}</Tab>
                    <Tab value="blur">{t('settings.material_blur', '毛玻璃')}</Tab>
                    <Tab value="acrylic">{t('settings.material_acrylic', '亚克力')}</Tab>
                  </TabList>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="admt-settings-section" data-settings-section="night">
          <div className="admt-settings-section-head">
            <h2 className="admt-settings-section-title">{t('settings.night_accessibility_title', '夜间模式与辅助显示')}</h2>
            <p className="admt-settings-section-desc">{t('settings.night_accessibility_desc', '自动深色、护眼滤光与无障碍显示选项')}</p>
          </div>
          <div className="admt-settings-card">
            <div className="admt-settings-row" data-setting-id="display.night-auto">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.night_auto_dark', '夜间自动深色')}</span>
                <span className="admt-settings-row-desc">{t('settings.night_auto_dark_desc', '在设定时段内自动切换到深色模式，结束后恢复原外观')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={nightAutoDark}
                  onChange={(_, data) => setNightAutoDark(data.checked === true)}
                />
              </div>
            </div>

            {nightAutoDark && (
              <div className="admt-settings-row" data-setting-id="display.night-range">
                <div className="admt-settings-row-info">
                  <span className="admt-settings-row-title">{t('settings.night_time_range', '夜间时段')}</span>
                  <span className="admt-settings-row-desc">{t('settings.night_time_range_desc', '支持跨午夜，例如 22:00 至次日 07:00')}</span>
                </div>
                <div className="admt-settings-row-control">
                  <div className={styles.timeRange}>
                    <Input
                      type="time"
                      value={nightStart}
                      onChange={(_, data) => {
                        if (data.value) setNightStart(data.value);
                      }}
                      aria-label={t('settings.night_start', '开始时间')}
                      style={{ width: "104px" }}
                    />
                    <Text size={200} className="admt-settings-row-desc">~</Text>
                    <Input
                      type="time"
                      value={nightEnd}
                      onChange={(_, data) => {
                        if (data.value) setNightEnd(data.value);
                      }}
                      aria-label={t('settings.night_end', '结束时间')}
                      style={{ width: "104px" }}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="admt-settings-row" data-setting-id="display.eye-care">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.eye_care_mode', '护眼模式')}</span>
                <span className="admt-settings-row-desc">{t('settings.eye_care_mode_desc', '叠加暖色滤光，降低蓝光刺激')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={eyeCare}
                  onChange={(_, data) => setEyeCare(data.checked === true)}
                />
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="display.reduce-motion">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.reduce_motion', '减弱动态效果')}</span>
                <span className="admt-settings-row-desc">{t('settings.reduce_motion_desc', '关闭页面切换动效、过渡动画与庆祝彩带')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={reduceMotion}
                  onChange={(_, data) => setReduceMotion(data.checked === true)}
                />
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="display.high-contrast">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.high_contrast_mode', '高对比度模式')}</span>
                <span className="admt-settings-row-desc">{t('settings.high_contrast_mode_desc', '加深描边与文字对比，并强化键盘焦点轮廓')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={highContrast}
                  onChange={(_, data) => setHighContrast(data.checked === true)}
                />
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="display.low-saturation">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.low_saturation_mode', '低饱和模式')}</span>
                <span className="admt-settings-row-desc">{t('settings.low_saturation_mode_desc', '降低界面色彩饱和度，适合色觉敏感用户')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={lowSaturation}
                  onChange={(_, data) => setLowSaturation(data.checked === true)}
                />
              </div>
            </div>
          </div>
        </section>

        <div className="admt-settings-card" data-settings-section="reset" data-setting-id="display.reset">
          <div className="admt-settings-row">
            <div className="admt-settings-row-info">
              <span className="admt-settings-row-title">{t('settings.reset_appearance', '恢复默认外观')}</span>
              <span className="admt-settings-row-desc">
                {t('settings.reset_appearance_desc', '一键复位主题、强调色、圆角、密度、字号、字体、侧栏、壁纸、材质与辅助显示选项')}
              </span>
            </div>
            <div className="admt-settings-row-control">
              <Button
                appearance="secondary"
                size="small"
                icon={<ArrowReset24Regular />}
                onClick={handleResetAppearance}
              >
                {t('settings.reset_appearance_button', '一键恢复默认')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DisplaySettingsPanel;
