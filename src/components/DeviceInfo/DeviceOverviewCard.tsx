import React, {useState, useEffect, useRef} from 'react';
import { useTranslation } from 'react-i18next';
import {
  makeStyles,
  mergeClasses,
  Card,
  Text,
  Button,
  ProgressBar,
  useToastController,
  Toaster,
  Spinner,
  Tab,
  TabList,
  Menu,
  MenuTrigger,
  MenuPopover,
  MenuList,
  MenuItem,
  tokens,
} from "@fluentui/react-components";
import {
  Battery024Regular,
  Storage24Regular,
  DesktopPulse24Regular,
  ArrowClockwise24Regular,
  Flash24Regular,
  Info24Regular,
  DocumentBulletList24Regular,
  Timer24Regular,
  Checkmark24Regular,
  Dismiss24Regular,
  ChevronDown16Regular,
} from "@fluentui/react-icons";
import { DeviceInfo } from "../../types/device";
import { deviceService, useDeviceService } from "../../services/deviceService";
import { useDeviceStore } from "../../stores/deviceStore";
import { useAppStore } from "../../stores/appStore";

import { DeviceInfoItem } from "./DeviceInfoItem";
import { generateDeviceHtmlReport } from "../../utils/deviceReportGenerator";
import { logService } from '../../services/logService';


// 定义信息面板组件的props类型
interface InfoPanelProps {
  device: DeviceInfo;
  onCopyValue: (value: string, label: string) => void;
  styles: any;
}

// 格式化存储大小
const formatStorageSize = (sizeInMB: number): string => {
  if (sizeInMB >= 1024) {
    return `${(sizeInMB / 1024).toFixed(1)} GB`;
  }
  return `${sizeInMB.toFixed(0)} MB`;
};

// 内存、存储和电池信息接口
interface MemoryStorageInfo {
  memory: {
    memory_total: number | null;
    memory_used: number | null;
    memory_available: number | null;
    memory_usage_percent: number | null;
  };
  storage: {
    storage_total: number | null;
    storage_used: number | null;
    storage_available: number | null;
    storage_usage_percent: number | null;
  };
  battery: {
    battery_health_percent: number | null;
    battery_actual_capacity: number | null;
    battery_design_capacity: number | null;
    battery_health_status: string | null;
    battery_level: number | null;
    battery_temperature: number | null;
    health_calculation_method: string | null;
    charge_counter_available: boolean;
  };
}

const useStyles = makeStyles({
  title: {
    selector: ".MuiCardContent-root",
    fontSize: "1.2rem",
    fontWeight: "600",
    color: "var(--colorNeutralForeground1)",
    lineHeight: "1.2",
  },
  card: {
    height: "100%",
    display: "flex",
    flexDirection: "column",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-panel)",
    boxShadow: "0 2px 12px rgba(0, 0, 0, 0.04)",
    backgroundColor: "var(--colorNeutralBackground1)",
    transition: "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
    position: "relative",
    overflow: "hidden",
    ":hover": {
      boxShadow: "0 4px 16px rgba(0, 0, 0, 0.08)",
    },
  },
  expandedCard: {
    height: "80vh", // 使用视口高度的90%
    transition: "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
  },
  header: {
    display: "flex",
    alignItems: "flex-start", // 顶部对齐
    padding: `${tokens.spacingVerticalM} ${tokens.spacingHorizontalL}`,
    borderBottom: "1px solid var(--colorNeutralStroke2)",
    gap: tokens.spacingHorizontalL, // 左右两部分的间距
    "@media (max-width: 768px)": {
      flexDirection: "column", // 移动端垂直排列
      gap: tokens.spacingHorizontalM,
    },
  },
  wrapper: {
    display: "flex",
    flexDirection: "column",
    gap: "14px",
    height: "100%",
    minHeight: 0,
  },
  metricsSection: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    flexShrink: 0,
  },
  metricsHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "8px",
    padding: "0 2px",
  },
  metricsTitleGroup: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
  },
  metricsActions: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    flexWrap: "wrap",
  },
  lastUpdatedText: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground3)",
    whiteSpace: "nowrap",
    minWidth: "104px",
    textAlign: "right",
    fontVariantNumeric: "tabular-nums",
  },
  refreshGroup: {
    display: "flex",
    alignItems: "center",
    gap: "2px",
    padding: "2px",
    borderRadius: "var(--admt-radius-pill)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground1)",
  },
  refreshIconButton: {
    borderRadius: "var(--admt-radius-pill)",
    minWidth: "28px",
    width: "28px",
    height: "26px",
    padding: "0",
    justifyContent: "center",
    flexShrink: 0,
  },
  refreshIntervalButton: {
    borderRadius: "var(--admt-radius-pill)",
    fontSize: "12px",
    height: "26px",
    padding: "2px 10px",
  },
  topMetricsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(4, 1fr)",
    gap: "12px",
    flexShrink: 0,
    "@media (max-width: 900px)": {
      gridTemplateColumns: "repeat(2, 1fr)",
    },
    "@media (max-width: 520px)": {
      gridTemplateColumns: "1fr",
    },
  },
  metricCard: {
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground1)",
    boxShadow: "0 2px 8px -2px rgba(0, 0, 0, 0.03)",
    padding: "14px 16px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    transition: "all 0.2s cubic-bezier(0.16, 1, 0.3, 1)",
    ":hover": {
      border: "1px solid var(--colorBrandStroke2)",
      boxShadow: "0 4px 14px rgba(0, 0, 0, 0.06)",
      transform: "translateY(-1px)",
    },
  },
  metricHeader: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },
  metricIconWrap: {
    width: "36px",
    height: "36px",
    borderRadius: "var(--admt-radius-control)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "18px",
    flexShrink: 0,
    backgroundColor: "var(--colorBrandBackground2)",
    color: "var(--colorBrandForeground1)",
  },
  // 头部：设备信息与标签页
  headerLeft: {
    display: "flex",
    flexDirection: "column",
    gap: tokens.spacingVerticalS,
    flex: "1 1 100%",
    width: "100%",
    minWidth: 0,
  },
  deviceName: {
    fontSize: tokens.fontSizeBase400,
    fontWeight: tokens.fontWeightSemibold,
    color: "var(--colorNeutralForeground1)",
    lineHeight: "1.2",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    maxWidth: "200px",
    flexShrink: 1,
  },
  deviceSubtitle: {
    fontSize: tokens.fontSizeBase100,
    color: "var(--colorNeutralForeground2)",
    fontFamily: tokens.fontFamilyMonospace,
    backgroundColor: "var(--colorNeutralBackground3)",
    padding: `${tokens.spacingVerticalXXS} ${tokens.spacingHorizontalSNudge}`,
    borderRadius: "var(--admt-radius-fine)",
    border: "1px solid var(--colorNeutralStroke3)",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    maxWidth: "180px",
    flexShrink: 1,

  },
  // 进度条区域 - 右上角两行布局
  progressSection: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gridTemplateRows: "1fr 1fr",
    gap: tokens.spacingHorizontalS,
    minWidth: "240px",
    maxWidth: "280px",
    padding: tokens.spacingHorizontalS,

  },
  progressItem: {
    display: "flex",
    flexDirection: "column",

  },
  progressHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },
  progressLabel: {
    fontSize: tokens.fontSizeBase100,
    fontWeight: tokens.fontWeightMedium,
    color: "var(--colorNeutralForeground2)",
    display: "flex",
    alignItems: "center",
    gap: tokens.spacingHorizontalXS,
    lineHeight: "1.2",
  },
  progressValue: {
    fontSize: tokens.fontSizeBase100,
    fontWeight: tokens.fontWeightSemibold,
    color: "var(--colorNeutralForeground1)",
    letterSpacing: "0.02em",
    lineHeight: "1.2",
  },
  content: {
    padding: tokens.spacingHorizontalM,
    paddingTop: "0", // 移除顶部内边距，因为标签页已移到头部
    flex: 1,
    display: "flex",
    flexDirection: "column",
  },
  // 头部中的标签页样式
  headerTabList: {
    flex: "0 0 auto",
    alignSelf: "flex-start",
    maxWidth: "100%",
    backgroundColor: "transparent",
    borderRadius: "0",
    padding: "0 2px",
    display: "inline-flex",
    alignItems: "center",
    width: "fit-content",
    minHeight: "34px",
    border: "none",
    "& .fui-TabList": {
      minHeight: "28px",
      backgroundColor: "transparent",
    },
    "& .fui-Tab": {
      fontSize: "12px",
      padding: "4px 12px",
      minHeight: "26px",
      borderRadius: "var(--admt-radius-pill)",
      transition: "all 0.2s cubic-bezier(0.16, 1, 0.3, 1)",
      border: "none",
      fontWeight: 500,
      color: "var(--colorNeutralForeground2)",
      backgroundColor: "transparent",
      margin: "0 2px",

      "&::before, &::after": {
        display: "none !important",
        content: "none !important",
      },

      "&:hover": {
        backgroundColor: "var(--colorNeutralBackground1Hover)",
        color: "var(--colorNeutralForeground1)",
        "& .fui-Tab__icon": {
          color: "var(--colorBrandForeground1)",
        },
      },

      "&[aria-selected='true']": {
        backgroundColor: "var(--colorBrandBackground2)",
        color: "var(--colorBrandForeground1)",
        fontWeight: 600,
      },
    },

    "@media (max-width: 768px)": {
      "& .fui-Tab": {
        fontSize: "11px",
        padding: "3px 8px",
      },
    },
  },
  // 头部刷新按钮样式
  headerRefreshButton: {
    flexShrink: 0, // 防止被压缩
    minWidth: "32px",
    height: "28px",
    "@media (max-width: 768px)": {
      alignSelf: "flex-start", // 移动端左对齐
    },
  },
  // 内容区域的标签页样式（已移除，但保留以防需要）
  tabList: {
    marginBottom: tokens.spacingVerticalM,
    display: "none", // 隐藏内容区域的标签页
  },
  tabPanel: {
    flex: 1,
    overflow: "auto",
    paddingTop: tokens.spacingVerticalM, // 添加顶部内边距以与头部分离
  },
  infoGrid: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr 1fr",
    gap: tokens.spacingHorizontalS,
    "@media (max-width: 768px)": {
      gridTemplateColumns: "1fr 1fr",
    },
    "@media (max-width: 480px)": {
      gridTemplateColumns: "1fr",
    },
  },
  infoItem: {
    display: "flex",
    flexDirection: "column",
    gap: tokens.spacingVerticalXXS,
    padding: tokens.spacingHorizontalS,
    borderRadius: "var(--admt-radius-fine)",
    backgroundColor: "var(--colorNeutralBackground2)",
    border: "1px solid var(--colorNeutralStroke3)",
    transition: "all 0.2s ease",
    minWidth: 0,
    ":hover": {
      backgroundColor: "var(--colorNeutralBackground2Hover)",
      border: "1px solid var(--colorNeutralStroke2)",
    },
    position: "relative", // 添加相对定位以支持绝对定位的替换按钮
  },
  infoLabel: {
    fontSize: "10px",
    fontWeight: "600",
    color: "var(--colorNeutralForeground2)",
    letterSpacing: "0.05em",
    marginBottom: "1px",
    lineHeight: "1.2",
  },
  infoValue: {
    fontSize: "13px",
    fontWeight: "500",
    color: "var(--colorNeutralForeground1)",
    display: "flex",
    alignItems: "center",
    gap: "4px",
    cursor: "pointer",
    padding: "3px 4px",
    borderRadius: "var(--admt-radius-fine)",
    transition: "all 0.2s ease",
    lineHeight: "1.3",
    minWidth: 0,
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground3)",
      color: "var(--colorBrandForeground1)",
      "& .admt-copy-icon": {
        opacity: 1,
      },
    },
    ":active": {
      backgroundColor: "var(--colorNeutralBackground3Pressed)",
    },
  },
  infoValueText: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  copyIcon: {
    flexShrink: 0,
    fontSize: "14px",
    marginLeft: "auto",
    opacity: 0,
    transition: "opacity 0.15s ease",
  },
  // 添加替换按钮样式
  replaceButton: {
    position: "absolute",
    top: "4px",
    right: "4px",
    minWidth: "24px",
    width: "24px",
    height: "24px",
    padding: "0",
  },
  // 添加选项对话框中的选项样式
  optionItem: {
    display: "flex",
    alignItems: "center",
    padding: "8px",
    cursor: "pointer",
    borderRadius: "var(--admt-radius-fine)",
    ":hover": {
      backgroundColor: "var(--colorNeutralBackground2Hover)",
    },
  },
  optionCheckbox: {
    marginRight: "8px",
  },
  optionText: {
    fontSize: "14px",
  },
  batteryIcon: {
    color: "var(--colorPaletteGreenForeground1)",
  },
  batteryIconLow: {
    color: "var(--colorPaletteRedForeground1)",
  },
  batteryIconMedium: {
    color: "var(--colorPaletteYellowForeground1)",
  },
  noSelect: {
    userSelect: 'none',
    WebkitUserSelect: 'none',
    MozUserSelect: 'none',
    msUserSelect: 'none',
  },
});

interface DeviceOverviewCardProps {
  device: DeviceInfo;
}

// 辅助函数
// Android BatteryManager.BATTERY_HEALTH_* 原始码 → i18n 键
const BATTERY_HEALTH_CODE_KEYS: Record<string, string> = {
  "1": "unknown",
  "2": "good",
  "3": "overheat",
  "4": "dead",
  "5": "over_voltage",
  "6": "failure",
  "7": "cold",
};

const formatClockTime = (timestamp: number): string => {
  const date = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};

const getBatteryColor = (level?: number): "success" | "warning" | "error" | undefined => {
  if (level === undefined) return undefined;
  if (level <= 20) return "error";
  if (level <= 50) return "warning";
  return "success";
};

// 获取设备温度信息
const getTemperatureInfo = (memoryStorageInfo: MemoryStorageInfo | null): {
  temperature: number | null;
  temperaturePercent: number | null;
  status: string;
} => {
  if (memoryStorageInfo?.battery) {
    const { battery_temperature } = memoryStorageInfo.battery;

    if (battery_temperature !== null && battery_temperature !== undefined) {
      if (battery_temperature >= -20 && battery_temperature <= 100) {
        const tempPercent = Math.max(0, Math.min(100, battery_temperature));
        return {
          temperature: battery_temperature,
          temperaturePercent: tempPercent,
          status: "正常",
        };
      } else {
        return {
          temperature: battery_temperature,
          temperaturePercent: null,
          status: "温度异常",
        };
      }
    }
  }

  return {
    temperature: null,
    temperaturePercent: null,
    status: "获取中...",
  };
};

// 获取温度颜色指示
const getTemperatureColor = (temperature: number): "success" | "warning" | "error" => {
  if (temperature < 45) return "success";
  if (temperature < 65) return "warning";
  return "error";
};

// 获取内存使用率颜色
const getMemoryColor = (usage: number): "success" | "warning" | "error" => {
  if (usage > 90) return "error";
  if (usage > 80) return "warning";
  return "success";
};

// 获取存储使用率颜色
const getStorageColor = (usage: number): "success" | "warning" | "error" => {
  if (usage > 80) return "error";
  if (usage > 60) return "warning";
  return "success";
};

// 获取存储信息
const getStorageInfo = (memoryStorageInfo: MemoryStorageInfo | null) => {
  if (memoryStorageInfo?.storage) {
    const { storage_total, storage_used, storage_usage_percent } = memoryStorageInfo.storage;

    if (storage_total && storage_used && storage_usage_percent !== null) {
      return {
        used: storage_usage_percent,
        total: 100,
        text: `${formatStorageSize(storage_used)} / ${formatStorageSize(storage_total)}`,
        usedGB: formatStorageSize(storage_used),
        totalGB: formatStorageSize(storage_total),
      };
    }
  }

  return {
    used: 0,
    total: 100,
    text: "获取中...",
    usedGB: "未知",
    totalGB: "未知",
  };
};

// 获取RAM使用情况
const getMemoryUsage = (memoryStorageInfo: MemoryStorageInfo | null) => {
  if (memoryStorageInfo?.memory) {
    const { memory_total, memory_used, memory_usage_percent } = memoryStorageInfo.memory;

    if (memory_total && memory_used && memory_usage_percent !== null) {
      return {
        used: memory_usage_percent,
        total: 100,
        text: `${formatStorageSize(memory_used)} / ${formatStorageSize(memory_total)}`,
        usedGB: formatStorageSize(memory_used),
        totalGB: formatStorageSize(memory_total),
      };
    }
  }

  return {
    used: 0,
    total: 100,
    text: "获取中...",
    usedGB: "获取中...",
    totalGB: "获取中...",
  };
};

const DeviceOverviewCard: React.FC<DeviceOverviewCardProps> = ({ device }) => {
  const { t } = useTranslation();
  const styles = useStyles();
  const { config, updateConfig, setStatusBarMessage } = useAppStore();
  const { dispatchToast } = useToastController();

  const [memoryStorageInfo, setMemoryStorageInfo] = useState<MemoryStorageInfo | null>(null);
  const [isLoadingMemoryStorage, setIsLoadingMemoryStorage] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [selectedTab, setSelectedTab] = useState("basic");
  const [isExpanded, setIsExpanded] = useState(false);

  const isLoadingRef = useRef(false);
  isLoadingRef.current = isLoadingMemoryStorage;

  // 获取内存和存储信息
  const fetchMemoryStorageInfo = async () => {
    if (!device.connected || !device.serial) {
      return;
    }

    setIsLoadingMemoryStorage(true);
    try {
      const info = await deviceService.getDeviceMemoryStorageInfo(device.serial);
      setMemoryStorageInfo(info);
      setLastUpdatedAt(Date.now());
    } catch (error) {
      logService.error("Failed to fetch memory/storage info:", 'DeviceOverviewCard', error);
      setMemoryStorageInfo(null);
    } finally {
      setIsLoadingMemoryStorage(false);
    }
  };

  // 组件加载时获取数据
  useEffect(() => {
    fetchMemoryStorageInfo();
  }, [device.serial, device.connected]);

  // 概览数据自动刷新定时器
  useEffect(() => {
    if (!device.connected || !device.serial || !config.overviewAutoRefresh) {
      return;
    }

    const intervalMs = Math.max(1000, config.overviewRefreshInterval || 5000);
    const timer = setInterval(() => {
      if (!isLoadingRef.current) {
        fetchMemoryStorageInfo();
      }
    }, intervalMs);

    return () => clearInterval(timer);
  }, [device.connected, device.serial, config.overviewAutoRefresh, config.overviewRefreshInterval]);

  // 当设备模式切换到 fastboot 时，自动切换到基本信息标签页
  useEffect(() => {
    if (device.mode === "fastboot" && selectedTab !== "basic") {
      setSelectedTab("basic");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.mode]);

  const handleGenerateAiReport = async () => {
    const tempInfo = getTemperatureInfo(memoryStorageInfo);
    const storageInfo = getStorageInfo(memoryStorageInfo);
    const memInfo = getMemoryUsage(memoryStorageInfo);
    await generateDeviceHtmlReport(
      device,
      memoryStorageInfo,
      tempInfo,
      storageInfo,
      memInfo,
      setStatusBarMessage
    );
  };

  useEffect(() => {
    setIsExpanded(false);
  }, [selectedTab, device.mode]);

  // 复制文本到剪贴板的函数
  const handleCopyValue = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setStatusBarMessage({
        type: "info",
        message: `已复制 ${label} 到剪贴板`,
        duration: 1000,
      });
    } catch (error) {
      setStatusBarMessage({
        type: "error",
        message: `复制 ${label} 失败`,
        duration: 2000,
      });
    }
  };


  // 概览指标派生值
  const batteryLevel = memoryStorageInfo?.battery?.battery_level ?? device.properties?.batteryLevel ?? 0;
  const batteryHealthPercent = memoryStorageInfo?.battery?.battery_health_percent;
  const batteryHealthRaw = memoryStorageInfo?.battery?.battery_health_status?.trim() || "";
  const batteryHealthLabel = (() => {
    if (!batteryHealthRaw) {
      return t("device_overview.battery_health_pending", "待检测");
    }
    const healthKey = BATTERY_HEALTH_CODE_KEYS[batteryHealthRaw];
    return healthKey
      ? t(`device_overview.battery_health_${healthKey}`, batteryHealthRaw)
      : batteryHealthRaw;
  })();
  const temperatureInfo = getTemperatureInfo(memoryStorageInfo);
  const storageInfo = getStorageInfo(memoryStorageInfo);
  const memoryUsage = getMemoryUsage(memoryStorageInfo);
  const hasBatteryLevel = memoryStorageInfo?.battery?.battery_level != null || device.properties?.batteryLevel != null;
  const batteryProgressColor = hasBatteryLevel ? (getBatteryColor(batteryLevel) ?? "brand") : "brand";
  const temperatureProgressColor = temperatureInfo.temperature !== null
    ? getTemperatureColor(temperatureInfo.temperature)
    : "brand";
  const storageProgressColor = memoryStorageInfo?.storage?.storage_usage_percent != null
    ? getStorageColor(storageInfo.used)
    : "brand";
  const memoryProgressColor = memoryStorageInfo?.memory?.memory_usage_percent != null
    ? getMemoryColor(memoryUsage.used)
    : "brand";

  return (
    <div className={styles.wrapper}>
      <Toaster />

      {/* 独立置顶展示的 4 格硬件状态指示 Bento 卡片与控制栏 */}
      {device.mode !== "fastboot" && (
        <div className={styles.metricsSection}>
          <div className={styles.metricsHeader}>
            <div className={styles.metricsTitleGroup}>
              <Text weight="semibold" size={300} style={{ color: "var(--colorNeutralForeground1)" }}>
                硬件实时状态
              </Text>
              <Text size={200} style={{ color: "var(--colorNeutralForeground3)" }}>
                实时监测电量、温度及运行负载
              </Text>
            </div>

            <div className={styles.metricsActions}>
              <Text className={styles.lastUpdatedText}>
                {isLoadingMemoryStorage
                  ? "刷新中…"
                  : lastUpdatedAt
                    ? `上次更新 ${formatClockTime(lastUpdatedAt)}`
                    : "尚未刷新"}
              </Text>

              {/* 刷新 + 自动刷新间隔 工具组 */}
              <div className={styles.refreshGroup}>
                <Button
                  appearance="subtle"
                  size="small"
                  icon={isLoadingMemoryStorage ? <Spinner size="extra-tiny" /> : <ArrowClockwise24Regular />}
                  onClick={fetchMemoryStorageInfo}
                  disabled={isLoadingMemoryStorage}
                  title="立即刷新硬件状态"
                  aria-label="立即刷新硬件状态"
                  className={styles.refreshIconButton}
                />

                <Menu>
                  <MenuTrigger disableButtonEnhancement>
                    <Button
                      appearance="subtle"
                      size="small"
                      icon={<Timer24Regular style={{ color: config.overviewAutoRefresh ? "var(--colorBrandForeground1)" : undefined }} />}
                      title="自动刷新设置"
                      className={styles.refreshIntervalButton}
                      style={{
                        color: config.overviewAutoRefresh ? "var(--colorBrandForeground1)" : undefined,
                        backgroundColor: config.overviewAutoRefresh ? "var(--colorBrandBackground2)" : undefined,
                      }}
                    >
                      {config.overviewAutoRefresh ? `自动刷新 ${(config.overviewRefreshInterval || 5000) / 1000}s` : "自动刷新关"}
                      <ChevronDown16Regular style={{ fontSize: "12px", marginLeft: "2px" }} />
                    </Button>
                  </MenuTrigger>
                  <MenuPopover>
                    <MenuList>
                      <div style={{ padding: "8px 12px 4px 12px", fontWeight: 600, fontSize: "12px", color: "var(--colorNeutralForeground2)" }}>
                        卡片数据自动刷新
                      </div>
                      <MenuItem
                        icon={config.overviewAutoRefresh ? <Checkmark24Regular style={{ color: "var(--colorBrandForeground1)" }} /> : <Dismiss24Regular />}
                        onClick={() => updateConfig({ overviewAutoRefresh: !config.overviewAutoRefresh })}
                      >
                        {config.overviewAutoRefresh ? "自动刷新：已开启" : "自动刷新：已关闭"}
                      </MenuItem>
                      <div style={{ height: "1px", backgroundColor: "var(--colorNeutralStroke2)", margin: "4px 0" }} />
                      <div style={{ padding: "4px 12px", fontSize: "11px", color: "var(--colorNeutralForeground3)" }}>
                        刷新频率
                      </div>
                      {[
                        { label: "2 秒", value: 2000 },
                        { label: "3 秒", value: 3000 },
                        { label: "5 秒 (默认)", value: 5000 },
                        { label: "10 秒", value: 10000 },
                        { label: "30 秒", value: 30000 },
                      ].map((item) => (
                        <MenuItem
                          key={item.value}
                          icon={config.overviewRefreshInterval === item.value ? <Checkmark24Regular style={{ color: "var(--colorBrandForeground1)" }} /> : <span style={{ width: "16px", display: "inline-block" }} />}
                          onClick={() => updateConfig({ overviewAutoRefresh: true, overviewRefreshInterval: item.value })}
                        >
                          {item.label}
                        </MenuItem>
                      ))}
                    </MenuList>
                  </MenuPopover>
                </Menu>
              </div>
            </div>
          </div>

          <div className={styles.topMetricsGrid}>
            {/* 电量卡片 */}
            <div className={styles.metricCard}>
              <div className={styles.metricHeader}>
                <div className={styles.metricIconWrap}>
                  <Battery024Regular />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Text size={200} style={{ color: "var(--colorNeutralForeground3)", display: "block" }}>电池电量</Text>
                  <Text size={500} weight="bold">{batteryLevel}%</Text>
                </div>
              </div>
              <ProgressBar
                value={batteryLevel / 100}
                color={batteryProgressColor}
                style={{ height: "6px", borderRadius: "var(--admt-radius-pill)" }}
              />
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "var(--colorNeutralForeground3)" }}>
                <span>{batteryHealthLabel}</span>
                <span>
                  {batteryHealthPercent !== null && batteryHealthPercent !== undefined
                    ? t("device_overview.health_percent", { percent: batteryHealthPercent })
                    : t("device_overview.health_unknown", "健康度未知")}
                </span>
              </div>
            </div>

            {/* 温度卡片 */}
            <div className={styles.metricCard}>
              <div className={styles.metricHeader}>
                <div className={styles.metricIconWrap}>
                  <DesktopPulse24Regular />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Text size={200} style={{ color: "var(--colorNeutralForeground3)", display: "block" }}>设备温度</Text>
                  <Text size={500} weight="bold">
                    {temperatureInfo.temperature !== null
                      ? `${temperatureInfo.temperature.toFixed(1)}°C`
                      : temperatureInfo.status}
                  </Text>
                </div>
              </div>
              <ProgressBar
                value={(temperatureInfo.temperaturePercent || 0) / 100}
                color={temperatureProgressColor}
                style={{ height: "6px", borderRadius: "var(--admt-radius-pill)" }}
              />
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "var(--colorNeutralForeground3)" }}>
                <span>传感器状态</span>
                <span>{temperatureInfo.status}</span>
              </div>
            </div>

            {/* 存储卡片 */}
            <div className={styles.metricCard}>
              <div className={styles.metricHeader}>
                <div className={styles.metricIconWrap}>
                  <Storage24Regular />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Text size={200} style={{ color: "var(--colorNeutralForeground3)", display: "block" }}>内部存储 (ROM)</Text>
                  <Text size={500} weight="bold">{storageInfo.used}%</Text>
                </div>
              </div>
              <ProgressBar
                value={storageInfo.used / 100}
                color={storageProgressColor}
                style={{ height: "6px", borderRadius: "var(--admt-radius-pill)" }}
              />
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "var(--colorNeutralForeground3)" }}>
                <span>已用空间</span>
                <span>{storageInfo.text}</span>
              </div>
            </div>

            {/* 内存卡片 */}
            <div className={styles.metricCard}>
              <div className={styles.metricHeader}>
                <div className={styles.metricIconWrap}>
                  <Flash24Regular />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Text size={200} style={{ color: "var(--colorNeutralForeground3)", display: "block" }}>运行内存 (RAM)</Text>
                  <Text size={500} weight="bold">{memoryUsage.used}%</Text>
                </div>
              </div>
              <ProgressBar
                value={memoryUsage.used / 100}
                color={memoryProgressColor}
                style={{ height: "6px", borderRadius: "var(--admt-radius-pill)" }}
              />
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "var(--colorNeutralForeground3)" }}>
                <span>内存负载</span>
                <span>
                  {memoryStorageInfo?.memory?.memory_used ? formatStorageSize(memoryStorageInfo.memory.memory_used) : ""}
                  {memoryStorageInfo?.memory?.memory_total ? ` / ${formatStorageSize(memoryStorageInfo.memory.memory_total)}` : "读取中"}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 主体设备信息卡片 */}
      <Card className={mergeClasses(styles.card, isExpanded && styles.expandedCard)}>
        {/* 卡片头部 */}
        <div className={mergeClasses(styles.header, styles.noSelect)}>
          <div className={styles.headerLeft}>
            {device.mode === "fastboot" ? (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", flexWrap: "wrap", gap: "10px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: tokens.spacingHorizontalS }}>
                    <Info24Regular color="var(--colorBrandForeground1)" />
                    <div className={styles.title}>Fastboot 设备信息</div>
                  </div>
                  {device.connected && (
                    <div style={{ display: "flex", gap: "4px" }}>
                      <Button
                        appearance="subtle"
                        size="small"
                        icon={<DocumentBulletList24Regular style={{ color: tokens.colorBrandForeground1 }} />}
                        onClick={handleGenerateAiReport}
                        title="生成设备配置 HTML 报告"
                        style={{ borderRadius: "var(--admt-radius-pill)" }}
                      >
                        HTML 报告
                      </Button>
                      <Button
                        appearance="subtle"
                        size="small"
                        icon={isLoadingMemoryStorage ? <Spinner size="extra-tiny" /> : <ArrowClockwise24Regular />}
                        onClick={fetchMemoryStorageInfo}
                        disabled={isLoadingMemoryStorage}
                        title="刷新内存和存储信息"
                        className={styles.headerRefreshButton}
                      />
                    </div>
                  )}
                </div>
                <div style={{ display: "flex", alignItems: "center" }}>
                  <TabList
                    selectedValue={selectedTab}
                    onTabSelect={(_, data) => setSelectedTab(data.value as string)}
                    className={styles.headerTabList}
                  >
                    <Tab value="basic">基本信息</Tab>
                    <Tab value="fastboot-security">安全状态</Tab>
                    <Tab value="fastboot-partition">A/B分区</Tab>
                    <Tab value="fastboot-hardware">硬件状态</Tab>
                  </TabList>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", width: "100%" }}>
                <TabList
                  selectedValue={selectedTab}
                  onTabSelect={(_, data) => setSelectedTab(data.value as string)}
                  className={styles.headerTabList}
                >
                  <Tab value="basic">基本信息</Tab>
                  <Tab value="hardware">硬件信息</Tab>
                  <Tab value="system">系统信息</Tab>
                  <Tab value="security">安全信息</Tab>
                  <Tab value="network">网络信息</Tab>
                </TabList>
              </div>
            )}
          </div>
        </div>

        {/* 卡片内容 - 标签页内容 */}
        <div className={styles.content}>
          <div className={styles.tabPanel}>
            {/* 当设备为 fastboot 模式时，显示 fastboot 专用信息面板 */}
            {device.mode === "fastboot" ? (
              <>
                {selectedTab === "basic" && (
                  <FastbootBasicInfoPanel
                    device={device}
                    onCopyValue={handleCopyValue}
                    styles={styles}
                  />
                )}
                {selectedTab === "fastboot-security" && (
                  <FastbootSecurityInfoPanel
                    device={device}
                    onCopyValue={handleCopyValue}
                    styles={styles}
                  />
                )}
                {selectedTab === "fastboot-partition" && (
                  <FastbootPartitionInfoPanel
                    device={device}
                    onCopyValue={handleCopyValue}
                    styles={styles}
                  />
                )}
                {selectedTab === "fastboot-hardware" && (
                  <FastbootHardwareInfoPanel
                    device={device}
                    onCopyValue={handleCopyValue}
                    styles={styles}
                  />
                )}
              </>
            ) : (
              <>
                {selectedTab === "basic" && (
                  <BasicInfoPanel
                    device={device}
                    onCopyValue={handleCopyValue}
                    styles={styles}
                  />
                )}
                {selectedTab === "hardware" && (
                  <HardwareInfoPanel
                    device={device}
                    onCopyValue={handleCopyValue}
                    styles={styles}
                  />
                )}
                {selectedTab === "system" && (
                  <SystemInfoPanel
                    device={device}
                    onCopyValue={handleCopyValue}
                    styles={styles}
                  />
                )}
                {selectedTab === "security" && (
                  <SecurityInfoPanel
                    device={device}
                    onCopyValue={handleCopyValue}
                    styles={styles}
                  />
                )}
                {selectedTab === "network" && (
                  <NetworkInfoPanel
                    device={device}
                    onCopyValue={handleCopyValue}
                    styles={styles}
                  />
                )}
              </>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
};

// 设备信息项组件

// 设备信息项组件 - 支持自定义值渲染
interface DeviceInfoItemWithCustomValueProps {
  label: string;
  copyLabel: string;
  onCopyValue: (value: string, label: string) => void;
  styles: any;
  children: React.ReactNode;
}

const DeviceInfoItemWithCustomValue: React.FC<DeviceInfoItemWithCustomValueProps> = ({
  label, copyLabel, onCopyValue, styles, children
}) => (
  <div className={mergeClasses(styles.infoItem, "admt-info-item")}>
    <Text className={styles.infoLabel}>{label}</Text>
    <div
      className={styles.infoValue}
      onClick={() => {
        // 从子元素中提取文本值进行复制
        const textContent = typeof children === 'string' ? children :
          Array.isArray(children) ? children.join('') : '';
        onCopyValue(textContent, copyLabel);
      }}
    >
      {children}
    </div>
  </div>
);

// 布尔值转换组件
interface BooleanValueItemProps {
  label: string;
  value: boolean | string | undefined;
  trueText: string;
  falseText: string;
  copyLabel: string;
  onCopyValue: (value: string, label: string) => void;
  styles: any;
}

const BooleanValueItem: React.FC<BooleanValueItemProps> = ({
  label, value, trueText, falseText, copyLabel, onCopyValue, styles
}) => {
  const displayValue = String(value) === "false" ? falseText :
    String(value) === "true" ? trueText : "未知";
  const copyValue = String(value) === "false" ? falseText :
    String(value) === "true" ? trueText : "未知";

  return (
    <div className={mergeClasses(styles.infoItem, "admt-info-item")}>
      <Text className={styles.infoLabel}>{label}</Text>
      <div
        className={styles.infoValue}
        onClick={() => onCopyValue(copyValue, copyLabel)}
      >
        <Text>{displayValue}</Text>
      </div>
    </div>
  );
};


// 基本信息面板
const BasicInfoPanel: React.FC<InfoPanelProps> = ({ device, onCopyValue, styles }) => {
  const { t } = useTranslation();
  const [boardSerialNumber, setBoardSerialNumber] = useState<string | null>(null);

  useEffect(() => {
    const fetchBoardSerialNumber = async () => {
      if (device.connected && device.serial) {
        try {
          const number = await deviceService.getBoardSerialNumber(device.serial);
          if (number) {
            setBoardSerialNumber(number);
            // Update the device info with the board serial number
            useDeviceStore.getState().updateDevice(device.serial, { boardSerialNumber: number });
          }
        } catch (error) {
          logService.error("Failed to fetch board serial number:", 'DeviceOverviewCard', error);
        }
      }
    };

    fetchBoardSerialNumber();
  }, [device.serial, device.connected]);

  const basicInfoItems = [
    {
      label: t('device_overview.device_name'),
      value: device.properties?.marketName || device.properties?.model || t('device_overview.unknown'),
      copyLabel: t('device_overview.device_name')
    },
    {
      label: t('device_overview.brand'),
      value: device.properties?.brand || t('device_overview.unknown'),
      copyLabel: t('device_overview.brand')
    },
    {
      label: t('device_overview.model'),
      value: device.properties?.model || t('device_overview.unknown'),
      copyLabel: t('device_overview.model')
    },
    {
      label: t('device_overview.serial_number'),
      value: device.serial,
      copyLabel: t('device_overview.serial_number')
    },
    {
      label: t('device_overview.android_version'),
      value: `Android ${device.properties?.androidVersion || t('device_overview.unknown')}`,
      copyLabel: t('device_overview.android_version')
    },
    {
      label: t('device_overview.sdk_version'),
      value: device.properties?.sdkVersion || t('device_overview.unknown'),
      copyLabel: t('device_overview.sdk_version')
    },
    {
      label: t('device_overview.device_code'),
      value: device.properties?.deviceName || t('device_overview.unknown'),
      copyLabel: t('device_overview.device_code')
    },
    {
      label: t('device_overview.build_time'),
      value: device.properties?.buildId || t('device_overview.unknown'),
      copyLabel: t('device_overview.build_time')
    },
    {
      label: t('device_overview.board_id'),
      value: boardSerialNumber || t('device_overview.unknown'),
      copyLabel: t('device_overview.board_id')
    }
  ];

  return (
    <div className={mergeClasses(styles.infoGrid, styles.noSelect)}>
      {basicInfoItems.map((item, index) => (
        <DeviceInfoItem
          key={index}
          label={item.label}
          value={item.value}
          copyLabel={item.copyLabel}
          onCopyValue={onCopyValue}
          styles={styles}
        />
      ))}
    </div>
  );
};

// 硬件信息面板
const HardwareInfoPanel: React.FC<InfoPanelProps> = ({ device, onCopyValue, styles }) => {
  const { t } = useTranslation();
  const hardwareInfoItems = [
    {
      label: t('device_overview.cpu_arch'),
      value: device.properties?.cpuAbi || "arm64-v8a",
      copyLabel: t('device_overview.cpu_arch')
    },
    {
      label: t('device_overview.cpu_code'),
      value: device.properties?.hardware || t('device_overview.unknown'),
      copyLabel: t('device_overview.cpu_code')
    },
    {
      label: t('device_overview.soc_manufacturer'),
      value: device.properties?.socManufacturer || t('device_overview.unknown'),
      copyLabel: t('device_overview.soc_manufacturer')
    },
    {
      label: t('device_overview.soc_model'),
      value: device.properties?.socModel || t('device_overview.unknown'),
      copyLabel: t('device_overview.soc_model')
    },
    {
      label: t('device_overview.resolution'),
      value: device.properties?.screenResolution || t('device_overview.unknown'),
      copyLabel: t('device_overview.resolution')
    },
    {
      label: t('device_overview.lcd_density'),
      value: device.properties?.lcdDensity || t('device_overview.unknown'),
      copyLabel: t('device_overview.lcd_density')
    },
    {
      label: t('device_overview.hardware_chip'),
      value: device.properties?.hardwareChipname || t('device_overview.unknown'),
      copyLabel: t('device_overview.hardware_chip')
    },
    {
      label: t('device_overview.board_platform'),
      value: device.properties?.boardPlatform || t('device_overview.unknown'),
      copyLabel: t('device_overview.board_platform')
    },
    {
      label: t('device_overview.product_board'),
      value: device.properties?.productBoard || t('device_overview.unknown'),
      copyLabel: t('device_overview.product_board')
    }
  ];

  return (
    <div className={mergeClasses(styles.infoGrid, styles.noSelect)}>
      {hardwareInfoItems.map((item, index) => (
        <DeviceInfoItem
          key={index}
          label={item.label}
          value={item.value}
          copyLabel={item.copyLabel}
          onCopyValue={onCopyValue}
          styles={styles}
        />
      ))}
    </div>
  );
};

// 系统信息面板
const SystemInfoPanel: React.FC<InfoPanelProps> = ({ device, onCopyValue, styles }) => {
  const { t } = useTranslation();
  const systemInfoItems = [
    {
      label: t('device_overview.android_version'),
      value: device.properties?.androidVersion || t('device_overview.unknown'),
      copyLabel: t('device_overview.android_version')
    },
    {
      label: t('device_overview.sdk_version'),
      value: device.properties?.sdkVersion || t('device_overview.unknown'),
      copyLabel: t('device_overview.sdk_version')
    },
    {
      label: t('device_overview.security_patch'),
      value: device.properties?.securityPatchLevel || t('device_overview.unknown'),
      copyLabel: t('device_overview.security_patch')
    },
    {
      label: t('device_overview.build_id'),
      value: device.properties?.buildId || t('device_overview.unknown'),
      copyLabel: t('device_overview.build_id')
    },
    {
      label: t('device_overview.build_date'),
      value: device.properties?.buildDate || t('device_overview.unknown'),
      copyLabel: t('device_overview.build_date')
    },
    {
      label: t('device_overview.build_user'),
      value: device.properties?.buildUser || t('device_overview.unknown'),
      copyLabel: t('device_overview.build_user')
    },
    {
      label: t('device_overview.build_host'),
      value: device.properties?.buildHost || t('device_overview.unknown'),
      copyLabel: t('device_overview.build_host')
    },
    {
      label: t('device_overview.build_display_id'),
      value: device.properties?.buildDisplayId || t('device_overview.unknown'),
      copyLabel: t('device_overview.build_display_id')
    },
    {
      label: "系统 UI 版本",
      value: device.properties?.osVersionName
        ? `${device.properties.osVersionName.startsWith("OS") ? "HyperOS " + device.properties.osVersionName.replace(/^OS/, "") : device.properties.osVersionName}`
        : (device.properties?.miuiVersion || "-"),
      copyLabel: "系统 UI 版本"
    },
    {
      label: t('device_overview.system_version'),
      value: device.properties?.osVersionIncremental || device.properties?.systemVersion || t('device_overview.unknown'),
      copyLabel: t('device_overview.system_version')
    }
  ];

  return (
    <div className={mergeClasses(styles.infoGrid, styles.noSelect)}>
      {systemInfoItems.map((item, index) => (
        <DeviceInfoItem
          key={index}
          label={item.label}
          value={item.value}
          copyLabel={item.copyLabel}
          onCopyValue={onCopyValue}
          styles={styles}
        />
      ))}
    </div>
  );
};

// 安全信息面板
const SecurityInfoPanel: React.FC<InfoPanelProps> = ({ device, onCopyValue, styles }) => {
  const { t } = useTranslation();
  const securityInfoItems = [
    {
      label: t('device_overview.bootloader_status'),
      value: String(device.properties?.bootloaderLocked) === "false" ? t('device_overview.unlocked') :
        String(device.properties?.bootloaderLocked) === "true" ? t('device_overview.locked') : t('device_overview.unknown'),
      copyLabel: t('device_overview.bootloader_status')
    },
    {
      label: t('device_overview.verified_boot'),
      value: device.properties?.verifiedBootState || t('device_overview.unknown'),
      copyLabel: t('device_overview.verified_boot')
    },
    {
      label: t('device_overview.integrity_verity'),
      value: device.properties?.verityMode || t('device_overview.unknown'),
      copyLabel: t('device_overview.integrity_verity')
    },
    {
      label: t('device_overview.debug_mode'),
      value: String(device.properties?.debuggable) === "true" ? t('device_overview.enabled') :
        String(device.properties?.debuggable) === "false" ? t('device_overview.disabled') : t('device_overview.unknown'),
      copyLabel: t('device_overview.debug_mode')
    },
    {
      label: t('device_overview.secure_mode'),
      value: String(device.properties?.secure) === "true" ? t('device_overview.enabled') :
        String(device.properties?.secure) === "false" ? t('device_overview.disabled') : t('device_overview.unknown'),
      copyLabel: t('device_overview.secure_mode')
    },
    {
      label: t('device_overview.adb_secure'),
      value: String(device.properties?.adbSecure) === "true" ? t('device_overview.enabled') :
        String(device.properties?.adbSecure) === "false" ? t('device_overview.disabled') : t('device_overview.unknown'),
      copyLabel: t('device_overview.adb_secure')
    },
    {
      label: t('device_overview.security_patch'),
      value: device.properties?.securityPatchLevel || t('device_overview.unknown'),
      copyLabel: t('device_overview.security_patch')
    },
    {
      label: t('device_overview.build_user'),
      value: device.properties?.buildUser || t('device_overview.unknown'),
      copyLabel: t('device_overview.build_user')
    },
    {
      label: t('device_overview.build_host'),
      value: device.properties?.buildHost || t('device_overview.unknown'),
      copyLabel: t('device_overview.build_host')
    }
  ];

  return (
    <div className={mergeClasses(styles.infoGrid, styles.noSelect)}>
      {securityInfoItems.map((item, index) => (
        <DeviceInfoItem
          key={index}
          label={item.label}
          value={item.value}
          copyLabel={item.copyLabel}
          onCopyValue={onCopyValue}
          styles={styles}
        />
      ))}
    </div>
  );
};

// 网络信息面板
const NetworkInfoPanel: React.FC<InfoPanelProps> = ({ device, onCopyValue, styles }) => {
  const { t } = useTranslation();
  const networkInfoItems = [
    {
      label: t('device_overview.imei'),
      value: device.properties?.imei || t('device_overview.unknown'),
      copyLabel: t('device_overview.imei')
    },
    {
      label: t('device_overview.default_network'),
      value: device.properties?.defaultNetwork || t('device_overview.unknown'),
      copyLabel: t('device_overview.default_network')
    },
    {
      label: t('device_overview.locale'),
      value: device.properties?.locale || t('device_overview.unknown'),
      copyLabel: t('device_overview.locale')
    },
    {
      label: t('device_overview.timezone'),
      value: device.properties?.timezone || t('device_overview.unknown'),
      copyLabel: t('device_overview.timezone')
    },
    {
      label: t('device_overview.first_api'),
      value: device.properties?.firstApiLevel || t('device_overview.unknown'),
      copyLabel: t('device_overview.first_api')
    },
    {
      label: t('device_overview.vndk_version'),
      value: device.properties?.vndkVersion || t('device_overview.unknown'),
      copyLabel: t('device_overview.vndk_version')
    },
    {
      label: t('device_overview.cpu_arch_list'),
      value: device.properties?.cpuAbiList || t('device_overview.unknown'),
      copyLabel: t('device_overview.cpu_arch_list')
    },
    {
      label: t('device_overview.build_date'),
      value: device.properties?.buildDate || t('device_overview.unknown'),
      copyLabel: t('device_overview.build_date')
    },
    {
      label: t('device_overview.build_user'),
      value: device.properties?.buildUser || t('device_overview.unknown'),
      copyLabel: t('device_overview.build_user')
    }
  ];

  return (
    <div className={mergeClasses(styles.infoGrid, styles.noSelect)}>
      {networkInfoItems.map((item, index) => (
        <DeviceInfoItem
          key={index}
          label={item.label}
          value={item.value}
          copyLabel={item.copyLabel}
          onCopyValue={onCopyValue}
          styles={styles}
        />
      ))}
    </div>
  );
};

// Fastboot 模式基础信息面板
const FastbootBasicInfoPanel: React.FC<InfoPanelProps> = ({ device, onCopyValue, styles }) => {
  const { t } = useTranslation();
  // Fastboot 模式下的基础信息
  const fastbootBasicInfoItems = [
    {
      label: t('device_overview.product_code'),
      value: device.properties?.productName || t('device_overview.unknown'),
      copyLabel: t('device_overview.product_code'),
      description: t('device_overview.product_code_desc')
    },
    {
      label: t('device_overview.serial_number_fb'),
      value: device.serial || t('device_overview.unknown'),
      copyLabel: t('device_overview.serial_number_fb'),
      description: t('device_overview.serial_number_fb_desc')
    },
    {
      label: t('device_overview.boot_method'),
      value: device.properties?.hardware || t('device_overview.unknown'),
      copyLabel: t('device_overview.boot_method'),
      description: t('device_overview.boot_method_desc')
    },
    {
      label: t('device_overview.max_download_size'),
      value: device.properties?.totalMemory || t('device_overview.unknown'),
      copyLabel: t('device_overview.max_download_size'),
      description: t('device_overview.max_download_size_desc')
    },
    {
      label: t('device_overview.parallel_flash'),
      value: device.properties?.parallelDownloadFlash ? t('device_overview.yes') : t('device_overview.no'),
      copyLabel: t('device_overview.parallel_flash'),
      description: t('device_overview.parallel_flash_desc')
    },
    {
      label: t('device_overview.off_mode_charge'),
      value: device.properties?.offModeCharge ? t('device_overview.on') : t('device_overview.off'),
      copyLabel: t('device_overview.off_mode_charge'),
      description: t('device_overview.off_mode_charge_desc')
    }
  ];

  return (
    <div className={styles.noSelect}>
      <div className={styles.infoGrid}>
        {fastbootBasicInfoItems.map((item, index) => (
          <DeviceInfoItem
            key={index}
            label={item.label}
            value={item.value}
            copyLabel={item.copyLabel}
            onCopyValue={onCopyValue}
            styles={styles}
          />
        ))}
      </div>
    </div>
  );
};

// Fastboot 模式安全状态面板
const FastbootSecurityInfoPanel: React.FC<InfoPanelProps> = ({ device, onCopyValue, styles }) => {
  const { t } = useTranslation();
  // Fastboot 模式下的安全状态信息
  const fastbootSecurityInfoItems = [
    {
      label: t('device_overview.fb_unlock_status'),
      value: device.properties?.bootloaderLocked ? t('device_overview.unlocked') : t('device_overview.locked'),
      copyLabel: t('device_overview.fb_unlock_status'),
      description: t('device_overview.fb_unlock_status_desc')
    },
    {
      label: t('device_overview.fb_secure_boot'),
      value: device.properties?.secure ? t('device_overview.enabled') : t('device_overview.disabled'),
      copyLabel: t('device_overview.fb_secure_boot'),
      description: t('device_overview.fb_secure_boot_desc')
    },
    {
      label: t('device_overview.fb_anti_rollback'),
      value: device.properties?.antiRollback ? t('device_overview.enabled') : t('device_overview.disabled'),
      copyLabel: t('device_overview.fb_anti_rollback'),
      description: t('device_overview.fb_anti_rollback_desc')
    },
    {
      label: t('device_overview.fb_current_mode'),
      value: device.properties?.verityMode === "enforcing" ? t('device_overview.fb_verity_mode_user') : t('device_overview.fb_verity_mode_bl'),
      copyLabel: t('device_overview.fb_current_mode'),
      description: t('device_overview.fb_current_mode_desc')
    }
  ];

  return (
    <div className={styles.noSelect}>
      <div className={styles.infoGrid}>
        {fastbootSecurityInfoItems.map((item, index) => (
          <DeviceInfoItem
            key={index}
            label={item.label}
            value={item.value}
            copyLabel={item.copyLabel}
            onCopyValue={onCopyValue}
            styles={styles}
          />
        ))}
      </div>
    </div>
  );
};

// Fastboot 模式 A/B 分区信息面板
const FastbootPartitionInfoPanel: React.FC<InfoPanelProps> = ({ device, onCopyValue, styles }) => {
  const { t } = useTranslation();
  const { deviceService } = useDeviceService();
  const [currentSlot, setCurrentSlot] = useState<string>('');
  const [slotCount, setSlotCount] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isSwitching, setIsSwitching] = useState<boolean>(false);

  // 获取A/B分区信息
  useEffect(() => {
    const fetchPartitionInfo = async () => {
      if (!device || !device.serial) return;

      setIsLoading(true);
      try {
        // 获取当前活跃分区
        const currentSlotResult = await deviceService.getCurrentActiveSlot(device.serial);
        if (currentSlotResult.success && currentSlotResult.output) {
          // 解析输出，格式通常是 "current-slot: a" 或 "current-slot: b"
          const match = currentSlotResult.output.match(/current-slot:\s*([a-b])/i);
          if (match && match[1]) {
            setCurrentSlot(match[1].toUpperCase());
          }
        }

        // 获取分区数量
        const slotInfoResult = await deviceService.getSlotInfo(device.serial);
        if (slotInfoResult.success && slotInfoResult.output) {
          // 解析输出，格式通常是 "slot-count: 2"
          const match = slotInfoResult.output.match(/slot-count:\s*(\d+)/i);
          if (match && match[1]) {
            setSlotCount(match[1]);
          }
        }
      } catch (error) {
        logService.error('获取分区信息失败:', 'DeviceOverviewCard', error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchPartitionInfo();
  }, [device, deviceService]);

  // 切换A/B分区
  const handleSwitchPartition = async (targetSlot: string) => {
    if (!device || !device.serial || currentSlot === targetSlot) return;

    setIsSwitching(true);
    try {
      const result = await deviceService.switchABPartition(device.serial, targetSlot);
      if (result.success) {
        // 切换成功后更新当前分区
        setCurrentSlot(targetSlot.toUpperCase());
        // 可以添加成功提示
      } else {
        // 可以添加失败提示
        logService.error('切换分区失败:', 'DeviceOverviewCard', result.error);
      }
    } catch (error) {
      logService.error('切换分区失败:', 'DeviceOverviewCard', error);
      // 可以添加错误提示
    } finally {
      setIsSwitching(false);
    }
  };

  // Fastboot 模式下的 A/B 分区信息
  const fastbootPartitionInfoItems = [
    {
      label: t('device_overview.fb_slot_count'),
      value: isLoading ? t('device_overview.loading') : (slotCount || t('device_overview.unknown')),
      copyLabel: t('device_overview.fb_slot_count'),
      description: t('device_overview.fb_slot_count_desc')
    },
    {
      label: t('device_overview.fb_active_slot'),
      value: isLoading ? t('device_overview.loading') : (currentSlot || t('device_overview.unknown')),
      copyLabel: t('device_overview.fb_active_slot'),
      description: t('device_overview.fb_active_slot_desc')
    },
  ];

  return (
    <div className={styles.noSelect}>
      <div className={styles.infoGrid}>
        {fastbootPartitionInfoItems.map((item, index) => (
          <DeviceInfoItem
            key={index}
            label={item.label}
            value={item.value}
            copyLabel={item.copyLabel}
            onCopyValue={onCopyValue}
            styles={styles}
          />
        ))}
      </div>

      {slotCount === "2" && currentSlot && (
        <div className="mt-4 flex flex-col items-center justify-center">
          <div className="flex items-center justify-between mb-2">
            <Text className="text-sm font-medium">{t('device_overview.fb_switch_partition')}</Text>
          </div>
          <div className="flex space-x-2 justify-center items-center mt-2">
            <Button
              onClick={() => handleSwitchPartition('a')}
              disabled={isSwitching || currentSlot === 'A'}
              appearance={currentSlot === 'A' ? 'primary' : 'secondary'}
              size="small"
              style={{ minWidth: '80px' }}
            >
              {t('device_overview.fb_partition_a')}
            </Button>
            <Button
              onClick={() => handleSwitchPartition('b')}
              disabled={isSwitching || currentSlot === 'B'}
              appearance={currentSlot === 'B' ? 'primary' : 'secondary'}
              size="small"
              style={{ minWidth: '80px' }}
            >
              {t('device_overview.fb_partition_b')}
            </Button>
          </div>
          {isSwitching && (
            <Text className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              {t('device_overview.fb_switching_wait')}
            </Text>
          )}
        </div>
      )}
    </div>
  );
};

// Fastboot 模式硬件状态面板
const FastbootHardwareInfoPanel: React.FC<InfoPanelProps> = ({ device, onCopyValue, styles }) => {
  const { t } = useTranslation();
  // Fastboot 模式下的硬件状态信息
  const fastbootHardwareInfoItems = [
    {
      label: t('device_overview.fb_hw_version'),
      value: device.properties?.socManufacturer || t('device_overview.unknown'),
      copyLabel: t('device_overview.fb_hw_version'),
      description: t('device_overview.fb_hw_version_desc')
    },
    {
      label: t('device_overview.fb_battery_voltage'),
      value: device.properties?.batteryLevel ? `${device.properties.batteryLevel}%` : t('device_overview.unknown'),
      copyLabel: t('device_overview.fb_battery_voltage'),
      description: t('device_overview.fb_battery_voltage_desc')
    },
    {
      label: t('device_overview.fb_battery_status'),
      value: device.properties?.batteryLevel && device.properties.batteryLevel > 20 ? t('device_overview.fb_battery_full') : t('device_overview.fb_battery_low'),
      copyLabel: t('device_overview.fb_battery_status'),
      description: t('device_overview.fb_battery_status_desc')
    },
    {
      label: t('device_overview.fb_cpuid'),
      value: device.properties?.cpuid || t('device_overview.unknown'),
      copyLabel: t('device_overview.fb_cpuid'),
      description: t('device_overview.fb_cpuid_desc')
    }
  ];

  return (
    <div className={styles.noSelect}>
      <div className={styles.infoGrid}>
        {fastbootHardwareInfoItems.map((item, index) => (
          <DeviceInfoItem
            key={index}
            label={item.label}
            value={item.value}
            copyLabel={item.copyLabel}
            onCopyValue={onCopyValue}
            styles={styles}
          />
        ))}
      </div>
    </div>
  );
};






export default DeviceOverviewCard;
