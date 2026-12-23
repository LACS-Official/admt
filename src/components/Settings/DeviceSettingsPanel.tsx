import React, { useEffect, useState } from "react";
import { makeStyles, Switch, TabList, Tab } from "@fluentui/react-components";
import { invoke } from "@tauri-apps/api/core";
import { useAppStore } from "../../stores/appStore";
import { useCompanionStore } from "../../stores/companionStore";
import logService from "../../services/logService";
import { useTranslation } from "react-i18next";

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
  segmentedPillContainer: {
    backgroundColor: "var(--colorNeutralBackground3)",
    borderRadius: "calc(var(--admt-radius-control) + 5px)",
    padding: "3px",
    display: "inline-flex",
    alignItems: "center",
    border: "1px solid var(--colorNeutralStroke2)",
    flexShrink: 0,
    "& .fui-TabList": {
      minHeight: "26px",
      backgroundColor: "transparent",
    },
    "& .fui-Tab": {
      fontSize: "12px",
      padding: "3px 10px",
      minHeight: "26px",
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
  hotkeyText: {
    fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    fontSize: "12px",
    fontWeight: 600,
    padding: "5px 10px",
    borderRadius: "calc(var(--admt-radius-control) + 4px)",
    backgroundColor: "var(--colorNeutralBackground2)",
    border: "1px solid var(--colorNeutralStroke2)",
    whiteSpace: "nowrap",
    flexShrink: 0,
    maxWidth: "100%",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
});

const DeviceSettingsPanel: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();
  const { config, updateConfig, setStatusBarMessage } = useAppStore();

  // 设备互联中心（自「基础设置」迁入）：总开关持久化于 companion.json，快捷键在互联中心设置中修改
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

  const handleAutoDetectChange = (checked: boolean) => {
    updateConfig({ autoDetectDevices: checked });
  };

  const handleScanIntervalSelect = (val: string) => {
    const ms = parseInt(val, 10);
    if (!isNaN(ms)) {
      updateConfig({ scanInterval: ms });
    }
  };

  const handleCpuMonitorIntervalSelect = (val: string) => {
    const ms = parseInt(val, 10);
    if (!isNaN(ms)) {
      updateConfig({ cpuMonitorInterval: ms });
    }
  };

  const handleMonitorAutoStartChange = (checked: boolean) => {
    updateConfig({ monitorAutoStart: checked });
  };

  const handleMonitorAutoCsvExportChange = (checked: boolean) => {
    updateConfig({ monitorAutoCsvExport: checked });
  };

  const handleAutoScreenMirrorChange = (checked: boolean) => {
    updateConfig({ autoScreenMirror: checked });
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
      logService.error("切换设备互联中心总开关失败", "DeviceSettingsPanel", error);
      setStatusBarMessage({
        type: "error",
        message: t("settings.companion_enabled_failed"),
      });
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.content}>
        <section className="admt-settings-section" data-settings-section="connection">
          <div className="admt-settings-section-head">
            <h2 className="admt-settings-section-title">{t('device_settings.device_connection')}</h2>
            <p className="admt-settings-section-desc">{t('device_settings.device_connection_desc')}</p>
          </div>
          <div className="admt-settings-card">
            <div className="admt-settings-row" data-setting-id="device.auto-detect">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('device_settings.auto_detect')}</span>
                <span className="admt-settings-row-desc">{t('device_settings.auto_detect_desc')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={config.autoDetectDevices}
                  onChange={(_, data) => handleAutoDetectChange(data.checked === true)}
                />
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="device.scan-interval">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('device_settings.scan_interval')}</span>
                <span className="admt-settings-row-desc">{t('device_settings.scan_interval_hint')}</span>
              </div>
              <div className="admt-settings-row-control">
                <div className={styles.segmentedPillContainer}>
                  <TabList
                    className="admt-tablist-bare"
                    selectedValue={String(config.scanInterval || 2000)}
                    onTabSelect={(_, d) => handleScanIntervalSelect(d.value as string)}
                    appearance="subtle"
                    disabled={!config.autoDetectDevices}
                  >
                    <Tab value="1000">1s</Tab>
                    <Tab value="2000">2s</Tab>
                    <Tab value="3000">3s</Tab>
                    <Tab value="5000">5s</Tab>
                  </TabList>
                </div>
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="device.auto-mirror">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('device_settings.auto_mirror_title')}</span>
                <span className="admt-settings-row-desc">{t('device_settings.auto_mirror_desc')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={config.autoScreenMirror}
                  onChange={(_, data) => handleAutoScreenMirrorChange(data.checked === true)}
                />
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="device.overview-refresh">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('device_settings.overview_auto_refresh', '设备概览自动刷新')}</span>
                <span className="admt-settings-row-desc">定时自动获取并更新电池、温度、ROM存储及RAM内存状态</span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={config.overviewAutoRefresh ?? true}
                  onChange={(_, data) => updateConfig({ overviewAutoRefresh: data.checked === true })}
                />
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="device.overview-interval">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('device_settings.overview_refresh_interval', '概览刷新频率')}</span>
                <span className="admt-settings-row-desc">设置设备概览硬件状态指标的自动更新间隔时间</span>
              </div>
              <div className="admt-settings-row-control">
                <div className={styles.segmentedPillContainer}>
                  <TabList
                    className="admt-tablist-bare"
                    selectedValue={String(config.overviewRefreshInterval || 5000)}
                    onTabSelect={(_, d) => {
                      const ms = parseInt(d.value as string, 10);
                      if (!isNaN(ms)) {
                        updateConfig({ overviewRefreshInterval: ms });
                      }
                    }}
                    appearance="subtle"
                    disabled={config.overviewAutoRefresh === false}
                  >
                    <Tab value="2000">2s</Tab>
                    <Tab value="3000">3s</Tab>
                    <Tab value="5000">5s</Tab>
                    <Tab value="10000">10s</Tab>
                  </TabList>
                </div>
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="device.demo-mode">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('device_settings.demo_mode', '演示模式')}</span>
                <span className="admt-settings-row-desc">
                  未连接设备时用模拟数据填充主页概览、监控与操作卡片，便于预览界面
                </span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={config.demoModeEnabled === true}
                  onChange={(_, data) => updateConfig({ demoModeEnabled: data.checked === true })}
                />
              </div>
            </div>
          </div>
        </section>

        <section className="admt-settings-section" data-settings-section="monitor">
          <div className="admt-settings-section-head">
            <h2 className="admt-settings-section-title">{t('device_settings.hardware_monitor')}</h2>
            <p className="admt-settings-section-desc">{t('device_settings.hardware_monitor_desc')}</p>
          </div>
          <div className="admt-settings-card">
            <div className="admt-settings-row" data-setting-id="device.monitor-auto">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('device_settings.monitor_auto_detect')}</span>
                <span className="admt-settings-row-desc">{t('device_settings.monitor_auto_detect_desc')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={config.monitorAutoStart}
                  onChange={(_, data) => handleMonitorAutoStartChange(data.checked === true)}
                />
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="device.monitor-frequency">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('device_settings.monitor_frequency')}</span>
                <span className="admt-settings-row-desc">{t('device_settings.monitor_frequency_hint')}</span>
              </div>
              <div className="admt-settings-row-control">
                <div className={styles.segmentedPillContainer}>
                  <TabList
                    className="admt-tablist-bare"
                    selectedValue={String(config.cpuMonitorInterval || 1000)}
                    onTabSelect={(_, d) => handleCpuMonitorIntervalSelect(d.value as string)}
                    appearance="subtle"
                    disabled={!config.monitorAutoStart}
                  >
                    <Tab value="500">0.5s</Tab>
                    <Tab value="1000">1.0s</Tab>
                    <Tab value="2000">2.0s</Tab>
                    <Tab value="5000">5.0s</Tab>
                  </TabList>
                </div>
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="device.monitor-csv">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('device_settings.monitor_csv_output')}</span>
                <span className="admt-settings-row-desc">{t('device_settings.monitor_csv_output_desc')}</span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={config.monitorAutoCsvExport}
                  onChange={(_, data) => handleMonitorAutoCsvExportChange(data.checked === true)}
                />
              </div>
            </div>
          </div>
        </section>

        <section className="admt-settings-section" data-settings-section="companion">
          <div className="admt-settings-section-head">
            <h2 className="admt-settings-section-title">{t('settings.companion_section_title', '设备互联中心')}</h2>
            <p className="admt-settings-section-desc">{t('settings.companion_section_desc', '局域网发现、悬浮窗与全局呼出快捷键')}</p>
          </div>
          <div className="admt-settings-card">
            <div className="admt-settings-row" data-setting-id="device.companion-enabled">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.companion_enabled_title', '启用设备互联中心')}</span>
                <span className="admt-settings-row-desc">
                  {t('settings.companion_enabled_desc', '关闭后隐藏侧边栏入口与悬浮窗，并停止局域网发现和全局呼出快捷键。')}
                </span>
              </div>
              <div className="admt-settings-row-control">
                <Switch
                  checked={companionEnabled}
                  disabled={!companionLoaded || companionSaving}
                  onChange={(_, data) => {
                    const val = data.checked === true;
                    void handleCompanionToggle(val);
                  }}
                />
              </div>
            </div>

            <div className="admt-settings-row" data-setting-id="device.companion-hotkey">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t('settings.global_hotkey_title')}</span>
                <span className="admt-settings-row-desc">{t('settings.global_hotkey_desc')}</span>
              </div>
              <div className="admt-settings-row-control">
                <span className={styles.hotkeyText} style={{ opacity: companionEnabled ? 1 : 0.6 }}>
                  {!companionEnabled
                    ? t('settings.companion_hotkey_inactive', '已停用')
                    : companionHotkey === null ? "…" : companionHotkey || t('settings.hotkey_none')}
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

export default DeviceSettingsPanel;
