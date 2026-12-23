import React, { useState, useEffect, useCallback } from "react";
import { makeStyles, Text, Switch, Select, Button, Spinner } from "@fluentui/react-components";
import {
  Warning24Regular,
  CheckmarkCircle24Regular,
  ArrowCounterclockwise24Regular,
} from "@fluentui/react-icons";
import { AutoStartMethod } from '../../types/app';
import logService from '../../services/logService';
import { useAppStore } from '../../stores/appStore';
import { systemTrayService } from '../../services/systemTrayService';
import { systemTrayManager } from '../../services/systemTrayManager';
import { autoStartService } from '../../services/autoStartService';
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
  selectControl: {
    minWidth: "150px",
  },
  statusWrap: {
    paddingBottom: "8px",
  },
});

const OtherSettingsPanel: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();
  const { config, updateConfig, setStatusBarMessage } = useAppStore();
  
  const [minimizeToTray, setMinimizeToTray] = useState(config.systemTrayEnabled);
  const [startWithSystem, setStartWithSystem] = useState(config.autoStartEnabled);
  const [autoStartMethod, setAutoStartMethod] = useState<AutoStartMethod>(
    config.autoStartMethod && config.autoStartMethod !== 'system' ? config.autoStartMethod : 'taskScheduler'
  );
  const [supportedAutoStartMethods, setSupportedAutoStartMethods] = useState<AutoStartMethod[]>([]);
  const [soundEnabled, setSoundEnabled] = useState(config.soundEnabled);
  const [globalSearchHotkey, setGlobalSearchHotkey] = useState(config.globalSearchHotkey || 'Ctrl+K');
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
      const [isTraySupp, autoStartState] = await Promise.all([
        systemTrayService().isSystemTraySupported(),
        autoStartService.getAutoStartState().catch(() => null),
      ]);

      setTraySupported(isTraySupp);
      const methods = (autoStartState?.supportedMethods ?? []) as AutoStartMethod[];
      setSupportedAutoStartMethods(methods);
      setAutoStartSupported(methods.length > 0);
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
          const autoState = await autoStartService.getAutoStartState().catch(() => null);
          if (autoState) {
            if (autoState.enabled !== currentConfig.autoStartEnabled) {
              updateConfig({ autoStartEnabled: autoState.enabled });
            }
            setStartWithSystem(autoState.enabled);
            const savedMethod = currentConfig.autoStartMethod;
            if (autoState.enabled) {
              setAutoStartMethod(autoState.method);
              if (savedMethod !== autoState.method) {
                updateConfig({ autoStartMethod: autoState.method });
              }
            } else if (savedMethod && savedMethod !== 'system') {
              setAutoStartMethod(savedMethod);
            }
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
    if (config.autoStartMethod && config.autoStartMethod !== 'system') {
      setAutoStartMethod(config.autoStartMethod);
    }
    setSoundEnabled(config.soundEnabled);
    setGlobalSearchHotkey(config.globalSearchHotkey || 'Ctrl+K');
    setUpdateCheckInterval(config.updateCheckInterval === 'daily' ? 'daily' : 'startup');
    setCloseToTray(config.minimizeToTrayOnClose);
    setCloseConfirmEnabled(config.closeConfirmEnabled ?? true);
  }, [config.systemTrayEnabled, config.autoStartEnabled, config.autoStartMethod, config.soundEnabled, config.globalSearchHotkey, config.updateCheckInterval, config.minimizeToTrayOnClose, config.closeConfirmEnabled]);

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

        const state = await autoStartService.applyAutoStart(checked, autoStartMethod);
        const appliedMethod: AutoStartMethod = checked ? (state.method || autoStartMethod) : autoStartMethod;
        if (checked) {
          setAutoStartMethod(appliedMethod);
        }

        updateConfig({ autoStartEnabled: checked, autoStartMethod: appliedMethod });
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

  const handleAutoStartMethodChange = (value: string) => {
    const next = value as AutoStartMethod;
    const prev = autoStartMethod;
    if (next === prev) return;
    setAutoStartMethod(next);
    updateConfig({ autoStartMethod: next });

    // 未启用时仅记住选择，下次开启时按所选方式写入系统
    if (!startWithSystem || !autoStartSupported) return;

    (async () => {
      try {
        setLoading(true);
        setAutoStartStatus(null);
        const state = await autoStartService.applyAutoStart(true, next);
        const applied: AutoStartMethod = state.method || next;
        setAutoStartMethod(applied);
        updateConfig({ autoStartMethod: applied });
      } catch (error) {
        logService.error('切换自启动方式失败:', 'OtherSettingsPanel', error);
        setAutoStartMethod(prev);
        updateConfig({ autoStartMethod: prev });
        setAutoStartStatus({
          type: 'error',
          message: t('settings.auto_start_fix_failed'),
          action: () => handleAutoStartMethodChange(next)
        });
      } finally {
        setLoading(false);
      }
    })();
  };

  const handleUpdateIntervalChange = (value: string) => {
    const v = value as "startup" | "daily";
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

  const handleRestoreDefaults = async () => {
    const defaultSettings = {
      language: "zh-CN" as const,
      systemTrayEnabled: false,
      minimizeToTrayOnClose: false,
      closeConfirmEnabled: true,
      autoStartEnabled: false,
      soundEnabled: true,
      globalSearchHotkey: 'Ctrl+K',
    };
    updateConfig(defaultSettings);
    // 同步本地 state，避免 UI 仍显示旧值
    setStartWithSystem(false);
    systemTrayManager.updateConfig({
      systemTrayEnabled: false,
      minimizeToTrayOnClose: false,
    }).catch((err) => logService.debug('恢复默认托盘配置失败', 'OtherSettingsPanel', String(err)));
    // 自启动的真相在后端：仅改前端 config 会被下次挂载的 syncStates 弹回，必须显式重新应用。
    if (autoStartSupported) {
      autoStartService.applyAutoStart(false, autoStartMethod).catch((err) =>
        logService.debug('恢复默认关闭自启动失败', 'OtherSettingsPanel', String(err))
      );
    }
    setStatusBarMessage({
      type: 'success',
      message: t('settings.settings_restored')
    });
  };

  return (
    <div className={styles.container}>
      <div className={styles.content}>
        <section className="admt-settings-section" data-settings-section="language">
          <div className="admt-settings-section-head">
            <h2 className="admt-settings-section-title">{t('settings.language_region')}</h2>
            <p className="admt-settings-section-desc">{t('settings.language_region_desc')}</p>
          </div>
          <div className="admt-settings-card">
            <div className="admt-settings-row" data-setting-id="other.language">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.interface_language')}</span>
                <span className="admt-settings-row-desc">切换应用界面展示语言</span>
              </div>
              <div className="admt-settings-row-control">
                <Select
                  value={config.language}
                  onChange={(_, data) => handleLanguageChange(data.value)}
                  className={styles.selectControl}
                >
                  <option value="zh-CN">{t('settings.simplified_chinese')}</option>
                  <option value="zh-TW">{t('settings.traditional_chinese')}</option>
                  <option value="en-US">{t('settings.english')}</option>
                </Select>
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="other.datetime">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.date_time_spec_title', '日期与时间规范')}</span>
                <span className="admt-settings-row-desc">
                  {t('settings.date_time_spec_desc', '标准 24 小时制 (ISO 8601 YYYY-MM-DD HH:mm:ss)')}
                </span>
              </div>
              <div className="admt-settings-row-control">
                <Text size={200} weight="semibold" style={{ fontFamily: "ui-monospace, monospace", color: "var(--colorBrandForeground1)", whiteSpace: "nowrap" }}>
                  24h · ISO 8601
                </Text>
              </div>
            </div>
          </div>
        </section>

        <section className="admt-settings-section" data-settings-section="interaction">
          <div className="admt-settings-section-head">
            <h2 className="admt-settings-section-title">{t('settings.interaction_notifications_title', '交互与通知')}</h2>
            <p className="admt-settings-section-desc">{t('settings.interaction_notifications_desc', '全局搜索快捷键与提示音')}</p>
          </div>
          <div className="admt-settings-card">
            <div className="admt-settings-row" data-setting-id="other.search-hotkey">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.search_hotkey')}</span>
                <span className="admt-settings-row-desc">{t('settings.search_hotkey_desc')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Select
                  value={globalSearchHotkey}
                  onChange={(_, data) => {
                    setGlobalSearchHotkey(data.value);
                    updateConfig({ globalSearchHotkey: data.value });
                  }}
                  className={styles.selectControl}
                >
                  <option value="Ctrl+K">Ctrl + K</option>
                  <option value="Ctrl+F">Ctrl + F</option>
                  <option value="Alt+S">Alt + S</option>
                  <option value="Alt+F">Alt + F</option>
                </Select>
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="other.sound">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.notification_sound')}</span>
                <span className="admt-settings-row-desc">{t('settings.notification_sound_desc')}</span>
              </div>
              <div className="admt-settings-row-control">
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
          </div>
        </section>

        <section className="admt-settings-section" data-settings-section="system">
          <div className="admt-settings-section-head">
            <h2 className="admt-settings-section-title">{t('settings.general_settings')}</h2>
            <p className="admt-settings-section-desc">{t('settings.general_settings_desc')}</p>
          </div>
          <div className="admt-settings-card">
            {loading && (
              <div className="admt-settings-row">
                <div className="admt-settings-row-info" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Spinner size="tiny" />
                  <span className="admt-settings-row-desc">{t('settings.syncing_status')}</span>
                </div>
              </div>
            )}

            <div className="admt-settings-row" data-setting-id="other.tray">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.enable_tray')}</span>
                <span className="admt-settings-row-desc">
                  {traySupported ? t('settings.tray_desc') : t('settings.tray_not_supported')}
                </span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={minimizeToTray}
                  disabled={!traySupported || loading}
                  onChange={(_, data) => handleMinimizeToTrayChange(data.checked === true)}
                />
              </div>
            </div>
            {trayStatus && (
              <div className={styles.statusWrap}>
                <StatusIndicator status={trayStatus} />
              </div>
            )}

            <div className="admt-settings-row" data-setting-id="other.autostart">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.auto_start')}</span>
                <span className="admt-settings-row-desc">
                  {autoStartSupported ? t('settings.auto_start_desc') : t('settings.auto_start_not_supported')}
                </span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={startWithSystem}
                  disabled={!autoStartSupported || loading}
                  onChange={(_, data) => handleStartWithSystemChange(data.checked === true)}
                />
              </div>
            </div>
            {autoStartStatus && (
              <div className={styles.statusWrap}>
                <StatusIndicator status={autoStartStatus} />
              </div>
            )}

            {autoStartSupported && supportedAutoStartMethods.length > 1 && (
              <div className="admt-settings-row" data-setting-id="other.autostart-method" style={{ opacity: startWithSystem ? 1 : 0.6 }}>
                <div className="admt-settings-row-info">
                  <span className="admt-settings-row-title">{t('settings.autostart_method')}</span>
                  <span className="admt-settings-row-desc">
                    {!startWithSystem
                      ? '开启开机自启动后可选'
                      : t(
                          autoStartMethod === 'registry'
                            ? 'settings.autostart_method_desc_registry'
                            : autoStartMethod === 'startupFolder'
                              ? 'settings.autostart_method_desc_startup_folder'
                              : 'settings.autostart_method_desc_task_scheduler'
                        )}
                  </span>
                </div>
                <div className="admt-settings-row-control">
                  <Select
                    value={autoStartMethod}
                    disabled={loading || !startWithSystem}
                    onChange={(_, data) => handleAutoStartMethodChange(data.value)}
                    title={startWithSystem ? undefined : "请先开启开机自启动"}
                    style={{ minWidth: 180 }}
                  >
                    <option value="taskScheduler">{t('settings.autostart_method_task_scheduler')}</option>
                    <option value="registry">{t('settings.autostart_method_registry')}</option>
                    <option value="startupFolder">{t('settings.autostart_method_startup_folder')}</option>
                  </Select>
                </div>
              </div>
            )}

            <div className="admt-settings-row" data-setting-id="other.close-behavior">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.close_behavior')}</span>
                <span className="admt-settings-row-desc">{t('settings.close_behavior_desc')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={closeToTray}
                  disabled={!minimizeToTray || loading}
                  onChange={(_, data) => handleCloseToTrayChange(data.checked === true)}
                />
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="other.close-confirm">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.close_confirm')}</span>
                <span className="admt-settings-row-desc">{t('settings.close_confirm_desc')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={closeConfirmEnabled}
                  disabled={loading}
                  onChange={(_, data) => handleCloseConfirmChange(data.checked === true)}
                />
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="other.update-interval">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.update_interval')}</span>
                <span className="admt-settings-row-desc">{t('settings.update_interval_desc')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Select
                  value={updateCheckInterval}
                  disabled={loading}
                  onChange={(_, data) => handleUpdateIntervalChange(data.value)}
                  style={{ minWidth: 150 }}
                >
                  <option value="startup">{t('settings.update_interval_startup')}</option>
                  <option value="daily">{t('settings.update_interval_daily')}</option>
                </Select>
              </div>
            </div>
          </div>
        </section>

        <div className="admt-settings-card">
          <div className="admt-settings-row" data-setting-id="other.restore-defaults">
            <div className="admt-settings-row-info">
              <span className="admt-settings-row-title">{t('settings.restore_defaults_title', '恢复默认设置')}</span>
              <span className="admt-settings-row-desc">{t('settings.restore_defaults')}</span>
            </div>
            <div className="admt-settings-row-control">
              <Button
                appearance="secondary"
                icon={<ArrowCounterclockwise24Regular />}
                onClick={handleRestoreDefaults}
              >
                {t('settings.restore_defaults_button', '恢复默认')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default OtherSettingsPanel;
