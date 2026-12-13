import React, { useState, useEffect, useCallback } from "react";
import {makeStyles, Text, Card, CardHeader, Switch, Select, Button, Spinner, Divider} from "@fluentui/react-components";
import {
  Globe24Regular,
  Globe20Regular,
  ArrowMinimize20Regular,
  Play20Regular,
  Warning24Regular,
  Warning20Regular,
  CheckmarkCircle24Regular,
  Settings24Regular,
  ArrowCounterclockwise24Regular,
  Speaker220Regular,
  CalendarLtr20Regular,
  Keyboard20Regular,
  PhoneDesktop24Regular,
  DocumentBulletList24Regular,
  ErrorCircle20Regular,
  Info20Regular,
  Bug20Regular,
  ArrowDownload20Regular,
} from "@fluentui/react-icons";
import { LogRecordingLevel } from '../../types/app';
import logService from '../../services/logService';
import { useAppStore } from '../../stores/appStore';
import { useCompanionStore } from '../../stores/companionStore';
import { systemTrayService } from '../../services/systemTrayService';
import { systemTrayManager } from '../../services/systemTrayManager';
import { autoStartService } from '../../services/autoStartService';
import { isEnabled } from '@tauri-apps/plugin-autostart';
import { invoke } from '@tauri-apps/api/core';
import { useTranslation } from "react-i18next";

interface SystemFeatureStatus {
  type: 'success' | 'error' | 'warning';
  message: string;
  action?: () => void;
}

const StatusIndicator: React.FC<{ status: SystemFeatureStatus | null }> = ({ status }) => {
  const { t } = useTranslation();
  if (!status) return null;
  
  const getIcon = () => {
    switch (status.type) {
      case 'success': return <CheckmarkCircle24Regular style={{ color: 'var(--colorStatusSuccessBackground)' }} />;
      case 'error': return <Warning24Regular style={{ color: 'var(--colorStatusDangerBackground)' }} />;
      case 'warning': return <Warning24Regular style={{ color: 'var(--colorStatusWarningBackground)' }} />;
      default: return null;
    }
  };
  
  return (
    <div style={{ 
      display: 'flex', 
      alignItems: 'center', 
      gap: '8px', 
      marginTop: '6px',
      padding: '6px 10px',
      backgroundColor: 'var(--colorNeutralBackground2)',
      borderRadius: 'var(--admt-radius-control)',
      border: '1px solid var(--colorNeutralStroke2)'
    }}>
      {getIcon()}
      <Text size={200}>{status.message}</Text>
      {status.action && (
        <Button size="small" appearance="subtle" onClick={status.action}>
          {t('settings.retry', '重试')}
        </Button>
      )}
    </div>
  );
};

const useStyles = makeStyles({
  container: {
    padding: "4px 8px 24px 8px",
    height: "100%",
    overflow: "auto",
    backgroundColor: "transparent",
  },
  content: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "16px",
    alignItems: "start",
    maxWidth: "1000px",
    margin: "0 auto",
    "@media (max-width: 820px)": {
      gridTemplateColumns: "1fr",
    },
  },
  column: {
    display: "flex",
    flexDirection: "column",
    gap: "16px",
    minWidth: 0,
  },
  card: {
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    boxShadow: "0 4px 20px -2px rgba(0, 0, 0, 0.03), 0 2px 6px -1px rgba(0, 0, 0, 0.02)",
    backgroundColor: "var(--colorNeutralBackground1)",
    height: "fit-content",
  },
  cardHeader: {
    padding: "16px 20px 8px 20px",
  },
  cardContent: {
    padding: "8px 20px 18px 20px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  settingRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
    gap: "16px",
    padding: "6px 0",
  },
  titleWithIcon: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },
  rowInfo: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    flex: "1 1 auto",
    // flex 子项默认 min-width:auto，右侧长文案会把这里压成一字宽（标题竖排）
    minWidth: 0,
  },
  description: {
    color: "var(--colorNeutralForeground3)",
    fontSize: "12px",
    lineHeight: "1.4",
  },
  restoreBar: {
    gridColumn: "1 / -1",
    display: "flex",
    justifyContent: "center",
    marginTop: "8px",
    padding: "8px",
  },
  restoreButton: {
    borderRadius: "var(--admt-radius-pill)",
    fontWeight: 500,
    padding: "0 20px",
  },
  selectControl: {
    minWidth: "140px",
  },
});

const OtherSettingsPanel: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();
  const { config, updateConfig, setStatusBarMessage } = useAppStore();
  
  const [minimizeToTray, setMinimizeToTray] = useState(config.systemTrayEnabled);
  const [startWithSystem, setStartWithSystem] = useState(config.autoStartEnabled);
  const [soundEnabled, setSoundEnabled] = useState(config.soundEnabled);
  const [globalSearchHotkey, setGlobalSearchHotkey] = useState(config.globalSearchHotkey || 'Ctrl+K');
  // 设备互联中心全局呼出快捷键（持久化于 companion.json，在互联中心设置中修改）
  const [companionHotkey, setCompanionHotkey] = useState<string | null>(null);
  const companionEnabled = useCompanionStore((s) => s.enabled);
  const companionLoaded = useCompanionStore((s) => s.loaded);
  const companionSaving = useCompanionStore((s) => s.loading);
  const loadCompanionEnabled = useCompanionStore((s) => s.load);
  const setCompanionEnabled = useCompanionStore((s) => s.setEnabled);
  useEffect(() => {
    loadCompanionEnabled();
  }, [loadCompanionEnabled]);
  useEffect(() => {
    let cancelled = false;
    invoke<string>("get_companion_hotkey")
      .then((hk) => { if (!cancelled) setCompanionHotkey(hk); })
      .catch(() => { if (!cancelled) setCompanionHotkey(""); });
    return () => { cancelled = true; };
  }, []);
  const [logRetentionDays, setLogRetentionDays] = useState(config.logRetentionDays ?? 7);
  const [autoCheckUpdate, setAutoCheckUpdate] = useState(config.autoCheckUpdate);
  const [updateCheckInterval, setUpdateCheckInterval] = useState(config.updateCheckInterval);
  const [closeToTray, setCloseToTray] = useState(config.minimizeToTrayOnClose);
  const [closeConfirmEnabled, setCloseConfirmEnabled] = useState(config.closeConfirmEnabled ?? true);
  const [traySupported, setTraySupported] = useState(false);
  const [autoStartSupported, setAutoStartSupported] = useState(false);
  const [loading, setLoading] = useState(false);
  const [trayStatus, setTrayStatus] = useState<SystemFeatureStatus | null>(null);
  const [autoStartStatus, setAutoStartStatus] = useState<SystemFeatureStatus | null>(null);
  
  const checkSystemFeatures = useCallback(async () => {
    try {
      const [isTraySupp, isAutoStartSupp] = await Promise.all([
        systemTrayService().isSystemTraySupported(),
        isEnabled().then(() => true).catch(() => false),
      ]);

      setTraySupported(isTraySupp);
      setAutoStartSupported(isAutoStartSupp);
    } catch (error) {
      logService.error('系统功能检查失败:', 'OtherSettingsPanel', error);
    }
  }, []);

  useEffect(() => {
    const syncStates = async () => {
      try {
        setLoading(true);
        await checkSystemFeatures();

        // 以用户配置为准驱动托盘，而不是反过来用「托盘当前是否已创建」覆盖配置。
        // 后者会让刚打开的开关被立刻弹回（同步往往发生在 initialize 完成之前）。
        const currentConfig = useAppStore.getState().config;
        const traySupportedNow = await systemTrayService().isSystemTraySupported();
        if (currentConfig.systemTrayEnabled && traySupportedNow && !systemTrayManager.isReady()) {
          await systemTrayManager.initialize({
            systemTrayEnabled: true,
            minimizeToTrayOnClose: currentConfig.minimizeToTrayOnClose,
          });
        }

        if (autoStartSupported) {
          await autoStartService.initialize('ADMT');
          const status = await autoStartService.getAutoStartStatus();
          if (status.isEnabled !== currentConfig.autoStartEnabled) {
            updateConfig({ autoStartEnabled: status.isEnabled });
            setStartWithSystem(status.isEnabled);
          }
        }
      } catch (error) {
        logService.error('状态同步失败:', 'OtherSettingsPanel', error);
      } finally {
        setLoading(false);
      }
    };

    syncStates();
  }, [autoStartSupported]);

  useEffect(() => {
    setMinimizeToTray(config.systemTrayEnabled);
    setStartWithSystem(config.autoStartEnabled);
    setSoundEnabled(config.soundEnabled);
    setGlobalSearchHotkey(config.globalSearchHotkey || 'Ctrl+K');
    setLogRetentionDays(config.logRetentionDays ?? 7);
    setAutoCheckUpdate(config.autoCheckUpdate);
    setUpdateCheckInterval(config.updateCheckInterval);
    setCloseToTray(config.minimizeToTrayOnClose);
    setCloseConfirmEnabled(config.closeConfirmEnabled ?? true);
  }, [config.systemTrayEnabled, config.autoStartEnabled, config.soundEnabled, config.globalSearchHotkey, config.logRetentionDays, config.autoCheckUpdate, config.updateCheckInterval, config.minimizeToTrayOnClose, config.closeConfirmEnabled]);

  const handleMinimizeToTrayChange = async (checked: boolean) => {
    try {
      setLoading(true);
      setMinimizeToTray(checked);
      setTrayStatus(null);

      if (checked) {
        await systemTrayManager.initialize({
          systemTrayEnabled: true,
          minimizeToTrayOnClose: true
        });
      } else {
        await systemTrayManager.updateConfig({
          systemTrayEnabled: false,
          minimizeToTrayOnClose: false
        });
      }

      updateConfig({ 
        systemTrayEnabled: checked,
        minimizeToTrayOnClose: checked 
      });
    } catch (error) {
      logService.error('系统托盘设置失败:', 'OtherSettingsPanel', error);
      setMinimizeToTray(!checked);
      setStatusBarMessage({
        type: 'error',
        message: t('settings.tray_fix_failed')
      });
    } finally {
      setLoading(false);
    }
  };

  const handleLanguageChange = (value: string) => {
    updateConfig({ language: value as "zh-CN" | "zh-TW" | "en-US" });
  };

  const handleStartWithSystemChange = (checked: boolean) => {
    if (!autoStartSupported) {
      setAutoStartStatus({
        type: 'error',
        message: t('settings.auto_start_not_supported_err')
      });
      return;
    }
    
    (async () => {
      try {
        setLoading(true);
        setAutoStartStatus(null);
        
        if (checked) {
          const success = await autoStartService.enableAutoStart();
          if (!success) throw new Error(t('settings.auto_start_enable_failed'));
        } else {
          await autoStartService.disableAutoStart();
        }
        
        updateConfig({ autoStartEnabled: checked });
        setStartWithSystem(checked);
      } catch (error) {
        logService.error('自启动设置失败:', 'OtherSettingsPanel', error);
        setAutoStartStatus({
          type: 'error',
          message: t('settings.auto_start_fix_failed'),
          action: () => handleStartWithSystemChange(checked)
        });
      } finally {
        setLoading(false);
      }
    })();
  };

  const handleAutoCheckUpdateChange = (checked: boolean) => {
    setAutoCheckUpdate(checked);
    updateConfig({ autoCheckUpdate: checked });
  };

  const handleUpdateIntervalChange = (value: string) => {
    const v = value as "startup" | "daily" | "manual";
    setUpdateCheckInterval(v);
    updateConfig({ updateCheckInterval: v });
  };

  const handleCloseToTrayChange = (checked: boolean) => {
    setCloseToTray(checked);
    updateConfig({ minimizeToTrayOnClose: checked });
    // 托盘运行时同步关闭行为到托盘管理器
    if (systemTrayManager.isReady()) {
      systemTrayService().setupWindowCloseHandler(checked).catch((err) => logService.debug('设置窗口关闭行为失败', 'OtherSettingsPanel', String(err)));
    }
  };

  const handleCloseConfirmChange = (checked: boolean) => {
    setCloseConfirmEnabled(checked);
    updateConfig({ closeConfirmEnabled: checked });
  };

  const currentRecordingLevels: LogRecordingLevel[] = config.logRecordingLevels ?? ["error", "warning", "info"];

  const handleLogRetentionChange = async (value: string) => {
    const days = Number(value);
    setLogRetentionDays(days);
    updateConfig({ logRetentionDays: days });
    const removed = await logService.applyLogRetention(days);
    setStatusBarMessage({
      type: "success",
      message: days === 0
        ? t("settings.log_retention_applied")
        : t("settings.log_retention_cleanup_done", { count: removed }),
    });
  };

  const handleToggleLogLevel = (level: LogRecordingLevel, checked: boolean) => {
    let next: LogRecordingLevel[];
    if (checked) {
      next = currentRecordingLevels.includes(level)
        ? currentRecordingLevels
        : [...currentRecordingLevels, level];
    } else {
      next = currentRecordingLevels.filter((l) => l !== level);
    }
    updateConfig({ logRecordingLevels: next });
    logService.applyRecordedLevelsFilter();
  };

  const handleCompanionToggle = async (enabled: boolean) => {
    try {
      const applied = await setCompanionEnabled(enabled);
      setStatusBarMessage({
        type: "success",
        message: applied
          ? t("settings.companion_enabled_on")
          : t("settings.companion_enabled_off"),
      });
    } catch (error) {
      logService.error("切换设备互联中心总开关失败", "OtherSettingsPanel", error);
      setStatusBarMessage({
        type: "error",
        message: t("settings.companion_enabled_failed"),
      });
    }
  };

  const handleRestoreDefaults = () => {
    const defaultSettings = {
      language: "zh-CN" as const,
      systemTrayEnabled: false,
      minimizeToTrayOnClose: false,
      closeConfirmEnabled: true,
      autoStartEnabled: false,
      soundEnabled: true,
      globalSearchHotkey: 'Ctrl+K',
      logRecordingLevels: ["error", "warning", "info"] as LogRecordingLevel[],
      logRetentionDays: 7,
    };
    updateConfig(defaultSettings);
    systemTrayManager.updateConfig({
      systemTrayEnabled: false,
      minimizeToTrayOnClose: false,
    }).catch((err) => logService.debug('恢复默认托盘配置失败', 'OtherSettingsPanel', String(err)));
    logService.applyRecordedLevelsFilter();
    setStatusBarMessage({
      type: 'success',
      message: t('settings.settings_restored')
    });
  };

  return (
    <div className={styles.container}>
      <div className={styles.content}>
        <div className={styles.column}>
        {/* 卡片 1: 语言与常规交互偏好 */}
        <Card className={styles.card}>
          <CardHeader
            className={styles.cardHeader}
            image={<Globe24Regular style={{ color: "var(--colorBrandForeground1)" }} />}
            header={<Text weight="semibold" size={400}>{t('settings.language_region')}</Text>}
            description={<Text size={200} className={styles.description}>{t('settings.language_region_desc')}</Text>}
          />

          <div className={styles.cardContent}>
            {/* 界面语言 */}
            <div className={styles.settingRow}>
              <div className={styles.rowInfo}>
                <div className={styles.titleWithIcon}>
                  <Globe20Regular />
                  <Text weight="semibold">{t('settings.interface_language')}</Text>
                </div>
                <Text className={styles.description}>切换应用界面展示语言</Text>
              </div>
              <Select
                value={config.language}
                onChange={(_, data) => handleLanguageChange(data.value)}
                size="small"
                className={styles.selectControl}
              >
                <option value="zh-CN">{t('settings.simplified_chinese')}</option>
                <option value="zh-TW">{t('settings.traditional_chinese')}</option>
                <option value="en-US">{t('settings.english')}</option>
              </Select>
            </div>

            <Divider />

            {/* 全局搜索快捷键 */}
            <div className={styles.settingRow}>
              <div className={styles.rowInfo}>
                <div className={styles.titleWithIcon}>
                  <Keyboard20Regular />
                  <Text weight="semibold">{t('settings.search_hotkey')}</Text>
                </div>
                <Text className={styles.description}>{t('settings.search_hotkey_desc')}</Text>
              </div>
              <Select
                value={globalSearchHotkey}
                onChange={(_, data) => {
                  setGlobalSearchHotkey(data.value);
                  updateConfig({ globalSearchHotkey: data.value });
                }}
                size="small"
                className={styles.selectControl}
              >
                <option value="Ctrl+K">Ctrl + K</option>
                <option value="Ctrl+F">Ctrl + F</option>
                <option value="Alt+S">Alt + S</option>
                <option value="Alt+F">Alt + F</option>
              </Select>
            </div>

            <Divider />

            {/* 设备互联中心总开关：关闭后隐藏入口、停止局域网发现与全局快捷键 */}
            <div className={styles.settingRow}>
              <div className={styles.rowInfo}>
                <div className={styles.titleWithIcon}>
                  <PhoneDesktop24Regular />
                  <Text weight="semibold">{t('settings.companion_enabled_title', '启用设备互联中心')}</Text>
                </div>
                <Text className={styles.description}>
                  {t('settings.companion_enabled_desc', '关闭后隐藏侧边栏入口与悬浮窗，并停止局域网发现和全局呼出快捷键。')}
                </Text>
              </div>
              <Switch
                checked={companionEnabled}
                disabled={!companionLoaded || companionSaving}
                onChange={(_, data) => {
                  const val = data.checked === true;
                  void handleCompanionToggle(val);
                }}
              />
            </div>

            <Divider />

            {/* 设备互联中心全局呼出快捷键（展示；修改入口在互联中心设置） */}
            <div className={styles.settingRow}>
              <div className={styles.rowInfo}>
                <div className={styles.titleWithIcon}>
                  <Keyboard20Regular />
                  <Text weight="semibold">{t('settings.global_hotkey_title')}</Text>
                </div>
                <Text className={styles.description}>{t('settings.global_hotkey_desc')}</Text>
              </div>
              <span className={styles.description} style={{
                fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
                fontSize: "12px",
                fontWeight: 600,
                padding: "4px 10px",
                borderRadius: "var(--admt-radius-control)",
                backgroundColor: "var(--colorNeutralBackground2)",
                border: "1px solid var(--colorNeutralStroke2)",
                whiteSpace: "nowrap",
                flexShrink: 0,
                maxWidth: "45%",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}>
                {!companionEnabled
                  ? t('settings.companion_hotkey_inactive', '已停用')
                  : companionHotkey === null ? "…" : companionHotkey || t('settings.hotkey_none')}
              </span>
            </div>

            <Divider />

            {/* 声音与提示音 */}
            <div className={styles.settingRow}>
              <div className={styles.rowInfo}>
                <div className={styles.titleWithIcon}>
                  <Speaker220Regular />
                  <Text weight="semibold">{t('settings.notification_sound')}</Text>
                </div>
                <Text className={styles.description}>{t('settings.notification_sound_desc')}</Text>
              </div>
              <Switch
                checked={soundEnabled}
                onChange={(_, data) => {
                  const val = data.checked === true;
                  setSoundEnabled(val);
                  updateConfig({ soundEnabled: val });
                }}
              />
            </div>
          </div>
        </Card>

        {/* 卡片 3: 日志记录级别 */}
        <Card className={styles.card}>
          <CardHeader
            className={styles.cardHeader}
            image={<DocumentBulletList24Regular style={{ color: "var(--colorBrandForeground1)" }} />}
            header={<Text weight="semibold" size={400}>日志记录级别</Text>}
            description={<Text size={200} className={styles.description}>默认记录错误和警告，支持按需多选开启</Text>}
          />

          <div className={styles.cardContent}>
            {/* 日志保留时长 */}
            <div className={styles.settingRow}>
              <div className={styles.rowInfo}>
                <div className={styles.titleWithIcon}>
                  <DocumentBulletList24Regular />
                  <Text weight="semibold">{t('settings.log_retention', '日志保留时长')}</Text>
                </div>
                <Text className={styles.description}>{t('settings.log_retention_desc', '超过设定时长的历史日志将被自动清理，释放磁盘空间')}</Text>
              </div>
              <Select
                value={String(logRetentionDays)}
                onChange={(_, data) => handleLogRetentionChange(data.value)}
                size="small"
                className={styles.selectControl}
              >
                <option value="7">{t('settings.log_retention_1week', '一周（7 天）')}</option>
                <option value="14">{t('settings.log_retention_2week', '两周（14 天）')}</option>
                <option value="21">{t('settings.log_retention_3week', '三周（21 天）')}</option>
                <option value="28">{t('settings.log_retention_4week', '四周（28 天）')}</option>
                <option value="0">{t('settings.log_retention_permanent', '永久保留')}</option>
              </Select>
            </div>

            <Divider />

            {/* 错误级别 */}
            <div className={styles.settingRow}>
              <div className={styles.rowInfo}>
                <div className={styles.titleWithIcon}>
                  <ErrorCircle20Regular />
                  <Text weight="semibold">错误 (Error)</Text>
                </div>
              </div>
              <Switch
                checked={currentRecordingLevels.includes("error")}
                onChange={(_, data) => handleToggleLogLevel("error", data.checked === true)}
              />
            </div>

            <Divider />

            {/* 警告级别 */}
            <div className={styles.settingRow}>
              <div className={styles.rowInfo}>
                <div className={styles.titleWithIcon}>
                  <Warning20Regular />
                  <Text weight="semibold">警告 (Warning)</Text>
                </div>
              </div>
              <Switch
                checked={currentRecordingLevels.includes("warning")}
                onChange={(_, data) => handleToggleLogLevel("warning", data.checked === true)}
              />
            </div>

            <Divider />

            {/* 信息级别 */}
            <div className={styles.settingRow}>
              <div className={styles.rowInfo}>
                <div className={styles.titleWithIcon}>
                  <Info20Regular />
                  <Text weight="semibold">信息 (Info)</Text>
                </div>
              </div>
              <Switch
                checked={currentRecordingLevels.includes("info")}
                onChange={(_, data) => handleToggleLogLevel("info", data.checked === true)}
              />
            </div>

            <Divider />

            {/* 调试级别 */}
            <div className={styles.settingRow}>
              <div className={styles.rowInfo}>
                <div className={styles.titleWithIcon}>
                  <Bug20Regular />
                  <Text weight="semibold">调试 (Debug)</Text>
                </div>
              </div>
              <Switch
                checked={currentRecordingLevels.includes("debug")}
                onChange={(_, data) => handleToggleLogLevel("debug", data.checked === true)}
              />
            </div>
          </div>
        </Card>
        </div>

        <div className={styles.column}>
        {/* 卡片 2: 系统集成与后台行为 */}
        <Card className={styles.card}>
          <CardHeader
            className={styles.cardHeader}
            image={<Settings24Regular style={{ color: "var(--colorBrandForeground1)" }} />}
            header={<Text weight="semibold" size={400}>{t('settings.general_settings')}</Text>}
            description={<Text size={200} className={styles.description}>{t('settings.general_settings_desc')}</Text>}
          />

          <div className={styles.cardContent}>
            {loading && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Spinner size="tiny" />
                <Text size={200} className={styles.description}>{t('settings.syncing_status')}</Text>
              </div>
            )}

            {/* 系统托盘 */}
            <div>
              <div className={styles.settingRow}>
                <div className={styles.rowInfo}>
                  <div className={styles.titleWithIcon}>
                    <ArrowMinimize20Regular />
                    <Text weight="semibold">{t('settings.enable_tray')}</Text>
                  </div>
                  <Text className={styles.description}>
                    {traySupported ? t('settings.tray_desc') : t('settings.tray_not_supported')}
                  </Text>
                </div>
                <Switch
                  checked={minimizeToTray}
                  disabled={!traySupported || loading}
                  onChange={(_, data) => handleMinimizeToTrayChange(data.checked === true)}
                />
              </div>
              <StatusIndicator status={trayStatus} />
            </div>

            <Divider />

            {/* 开机自启动 */}
            <div>
              <div className={styles.settingRow}>
                <div className={styles.rowInfo}>
                  <div className={styles.titleWithIcon}>
                    <Play20Regular />
                    <Text weight="semibold">{t('settings.auto_start')}</Text>
                  </div>
                  <Text className={styles.description}>
                    {autoStartSupported ? t('settings.auto_start_desc') : t('settings.auto_start_not_supported')}
                  </Text>
                </div>
                <Switch
                  checked={startWithSystem}
                  disabled={!autoStartSupported || loading}
                  onChange={(_, data) => handleStartWithSystemChange(data.checked === true)}
                />
              </div>
              <StatusIndicator status={autoStartStatus} />
            </div>

            <Divider />

            {/* 关闭行为 */}
            <div>
              <div className={styles.settingRow}>
                <div className={styles.rowInfo}>
                  <div className={styles.titleWithIcon}>
                    <ArrowMinimize20Regular />
                    <Text weight="semibold">{t('settings.close_behavior')}</Text>
                  </div>
                  <Text className={styles.description}>
                    {t('settings.close_behavior_desc')}
                  </Text>
                </div>
                <Switch
                  checked={closeToTray}
                  disabled={!minimizeToTray || loading}
                  onChange={(_, data) => handleCloseToTrayChange(data.checked === true)}
                />
              </div>
            </div>

            <Divider />

            {/* 关闭确认弹窗 */}
            <div>
              <div className={styles.settingRow}>
                <div className={styles.rowInfo}>
                  <div className={styles.titleWithIcon}>
                    <ArrowMinimize20Regular />
                    <Text weight="semibold">{t('settings.close_confirm')}</Text>
                  </div>
                  <Text className={styles.description}>
                    {t('settings.close_confirm_desc')}
                  </Text>
                </div>
                <Switch
                  checked={closeConfirmEnabled}
                  disabled={loading}
                  onChange={(_, data) => handleCloseConfirmChange(data.checked === true)}
                />
              </div>
            </div>

            <Divider />

            {/* 软件更新 */}
            <div>
              <div className={styles.settingRow}>
                <div className={styles.rowInfo}>
                  <div className={styles.titleWithIcon}>
                    <ArrowDownload20Regular />
                    <Text weight="semibold">{t('settings.auto_check_update')}</Text>
                  </div>
                  <Text className={styles.description}>
                    {t('settings.auto_check_update_desc')}
                  </Text>
                </div>
                <Switch
                  checked={autoCheckUpdate}
                  onChange={(_, data) => handleAutoCheckUpdateChange(data.checked === true)}
                />
              </div>
            </div>

            {autoCheckUpdate && (
              <div>
                <div className={styles.settingRow}>
                  <div className={styles.rowInfo}>
                    <div className={styles.titleWithIcon}>
                      <CalendarLtr20Regular />
                      <Text weight="semibold">{t('settings.update_interval')}</Text>
                    </div>
                    <Text className={styles.description}>
                      {t('settings.update_interval_desc')}
                    </Text>
                  </div>
                  <Select
                    value={updateCheckInterval}
                    disabled={loading}
                    onChange={(_, data) => handleUpdateIntervalChange(data.value)}
                    style={{ minWidth: 140 }}
                  >
                    <option value="startup">{t('settings.update_interval_startup')}</option>
                    <option value="daily">{t('settings.update_interval_daily')}</option>
                    <option value="manual">{t('settings.update_interval_manual')}</option>
                  </Select>
                </div>
              </div>
            )}

            {/* 日期与时间显示规范 */}
            <div className={styles.settingRow}>
              <div className={styles.rowInfo}>
                <div className={styles.titleWithIcon}>
                  <CalendarLtr20Regular />
                  <Text weight="semibold">日期与时间规范</Text>
                </div>
                <Text className={styles.description}>
                  标准 24 小时制 (ISO 8601 YYYY-MM-DD HH:mm:ss)
                </Text>
              </div>
              <Text size={200} weight="semibold" style={{ fontFamily: "ui-monospace, monospace", color: "var(--colorBrandForeground1)" }}>
                24h / 标准
              </Text>
            </div>
          </div>
        </Card>
        </div>

        {/* 恢复默认按钮 */}
        <div className={styles.restoreBar}>
          <Button 
            appearance="subtle" 
            className={styles.restoreButton}
            icon={<ArrowCounterclockwise24Regular />}
            onClick={handleRestoreDefaults}
          >
            {t('settings.restore_defaults')}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default OtherSettingsPanel;
