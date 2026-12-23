import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  makeStyles,
  mergeClasses,
  Text,
  Button,
  Select,
  Input,
  Tooltip,
  Switch,
  Dialog,
  DialogSurface,
  DialogBody,
  DialogTitle,
  DialogContent,
  DialogActions,
} from "@fluentui/react-components";
import {Delete24Regular, ArrowDownload24Regular, ArrowClockwise24Regular, Copy20Regular, Checkmark20Regular, Search20Regular, Dismiss20Regular, Pin20Regular, PinOff20Regular, ChevronRight16Regular, ChevronDown16Regular, DocumentBulletList24Regular, TextAlignLeft20Regular, Folder24Regular, Settings20Regular, ErrorCircle20Regular, Warning20Regular, Info20Regular, Bug20Regular} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { StructuredLogEntry, LogLevel, LogCategory, LogFilter } from "../../services/logTypes";
import logService from "../../services/logService";
import { useAppStore } from "../../stores/appStore";
import { LogRecordingLevel } from "../../types/app";

const useStyles = makeStyles({
  container: {
    display: "flex",
    flexDirection: "column",
    height: "100%",
    width: "100%",
    boxSizing: "border-box",
    padding: "16px 20px",
    gap: "12px",
    backgroundColor: "var(--colorNeutralBackground1)",
    overflow: "hidden",
  },
  // Top Header Area
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "nowrap",
    gap: "12px",
    flexShrink: 0,
  },
  headerLeft: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },
  title: {
    fontSize: "16px",
    fontWeight: "600",
    color: "var(--colorNeutralForeground1)",
    letterSpacing: "-0.01em",
  },
  liveIndicator: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "3px 8px",
    borderRadius: "var(--admt-radius-pill)",
    backgroundColor: "rgba(16, 185, 129, 0.08)",
    border: "1px solid rgba(16, 185, 129, 0.2)",
    fontSize: "11px",
    fontWeight: "500",
    color: "var(--colorPaletteGreenForeground1)",
  },
  liveDot: {
    width: "6px",
    height: "6px",
    borderRadius: "50%",
    backgroundColor: "var(--colorPaletteGreenForeground1)",
    boxShadow: "0 0 0 2px rgba(16, 185, 129, 0.25)",
  },
  countBadge: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
    padding: "2px 8px",
    borderRadius: "var(--admt-radius-fine)",
    backgroundColor: "var(--colorNeutralBackground3)",
  },
  retentionHint: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
    padding: "2px 8px",
    borderRadius: "var(--admt-radius-fine)",
    backgroundColor: "var(--colorNeutralBackground3)",
    border: "1px solid var(--colorNeutralStroke2)",
  },
  toolbarActions: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
  },
  actionBtn: {
    minWidth: "32px",
    height: "32px",
    padding: "0 8px",
    borderRadius: "var(--admt-radius-control)",
    color: "var(--colorNeutralForeground2)",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground3)",
      color: "var(--colorNeutralForeground1)",
    },
  },
  actionBtnActive: {
    backgroundColor: "rgba(0, 113, 227, 0.12)",
    color: "var(--colorBrandForeground1)",
    "&:hover": {
      backgroundColor: "rgba(0, 113, 227, 0.18)",
      color: "var(--colorBrandForeground1)",
    },
  },

  // Control & Filter Bar
  filterCard: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "8px 12px",
    backgroundColor: "var(--colorNeutralBackground2)",
    borderRadius: "var(--admt-radius-panel)",
    border: "1px solid var(--colorNeutralStroke2)",
    flexShrink: 0,
    flexWrap: "wrap",
  },
  levelTabs: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    backgroundColor: "var(--colorNeutralBackground3)",
    padding: "3px",
    borderRadius: "var(--admt-radius-control)",
  },
  levelTabItem: {
    display: "inline-flex",
    alignItems: "center",
    gap: "5px",
    padding: "4px 10px",
    borderRadius: "var(--admt-radius-fine)",
    fontSize: "12px",
    fontWeight: "500",
    cursor: "pointer",
    userSelect: "none",
    color: "var(--colorNeutralForeground2)",
    transition: "all 0.15s ease",
    "&:hover": {
      color: "var(--colorNeutralForeground1)",
      backgroundColor: "var(--colorNeutralBackground1)",
    },
  },
  levelTabItemActive: {
    backgroundColor: "var(--colorNeutralBackground1)",
    color: "var(--colorNeutralForeground1)",
    boxShadow: "0 1px 3px rgba(0, 0, 0, 0.08)",
  },
  levelTabItemUnrecorded: {
    opacity: 0.65,
  },
  levelTabCount: {
    fontSize: "11px",
    opacity: 0.75,
    padding: "0 4px",
    borderRadius: "var(--admt-radius-fine)",
  },
  levelTabCountAlert: {
    backgroundColor: "rgba(220, 38, 38, 0.15)",
    color: "var(--colorPaletteRedForeground1)",
    fontWeight: "600",
    opacity: 1,
  },
  levelTabCountWarn: {
    backgroundColor: "rgba(217, 119, 6, 0.15)",
    color: "var(--colorPaletteOrangeForeground1)",
    fontWeight: "600",
    opacity: 1,
  },
  filterInputs: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    flex: 1,
    minWidth: 0,
    flexWrap: "wrap",
    justifyContent: "flex-end",
  },
  searchInput: {
    flex: "1 1 200px",
    maxWidth: "320px",
    height: "30px",
    fontSize: "12px",
    borderRadius: "var(--admt-radius-control)",
  },
  categorySelect: {
    height: "30px",
    fontSize: "12px",
    minWidth: "110px",
    borderRadius: "var(--admt-radius-control)",
  },
  deviceInput: {
    width: "120px",
    height: "30px",
    fontSize: "12px",
    borderRadius: "var(--admt-radius-control)",
  },

  // Log Stream Container
  streamBox: {
    flex: "1 1 0",
    minHeight: 0,
    overflowY: "auto",
    overflowX: "auto",
    backgroundColor: "var(--colorNeutralBackground2)",
    borderRadius: "var(--admt-radius-panel)",
    border: "1px solid var(--colorNeutralStroke2)",
    padding: "8px",
    fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, 'Cascadia Code', monospace",
    fontSize: "12px",
    lineHeight: "1.5",
  },
  logList: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    minWidth: "100%",
  },
  logRow: {
    display: "flex",
    flexDirection: "column",
    padding: "4px 8px",
    borderRadius: "var(--admt-radius-fine)",
    transition: "background-color 0.1s ease",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground3)",
    },
  },
  logRowMain: {
    display: "flex",
    alignItems: "flex-start",
    gap: "8px",
    minWidth: "100%",
  },
  logTime: {
    color: "var(--colorNeutralForeground3)",
    fontSize: "11px",
    fontVariantNumeric: "tabular-nums",
    flexShrink: 0,
    userSelect: "text",
    lineHeight: "20px",
  },
  levelPill: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "1px 6px",
    borderRadius: "var(--admt-radius-fine)",
    fontSize: "10px",
    fontWeight: "700",
    letterSpacing: "0.02em",
    flexShrink: 0,
    lineHeight: "16px",
    textTransform: "uppercase",
  },
  levelPillFatal: {
    backgroundColor: "rgba(220, 38, 38, 0.15)",
    color: "var(--colorPaletteRedForeground1)",
    border: "1px solid rgba(220, 38, 38, 0.3)",
  },
  levelPillError: {
    backgroundColor: "rgba(239, 68, 68, 0.12)",
    color: "var(--colorPaletteRedForeground1)",
  },
  levelPillWarning: {
    backgroundColor: "rgba(245, 158, 11, 0.12)",
    color: "var(--colorPaletteOrangeForeground1)",
  },
  levelPillInfo: {
    backgroundColor: "rgba(0, 113, 227, 0.1)",
    color: "var(--colorBrandForeground1)",
  },
  levelPillDebug: {
    backgroundColor: "rgba(139, 92, 246, 0.1)",
    color: "var(--colorPalettePurpleForeground1)",
  },
  sourceTag: {
    color: "var(--colorNeutralForeground3)",
    fontSize: "11px",
    fontWeight: "600",
    flexShrink: 0,
    userSelect: "text",
    lineHeight: "20px",
  },
  messageText: {
    flex: "1 1 auto",
    wordBreak: "break-word",
    color: "var(--colorNeutralForeground1)",
    userSelect: "text",
    lineHeight: "20px",
  },
  messageNoWrap: {
    whiteSpace: "pre",
    wordBreak: "normal",
  },
  highlight: {
    backgroundColor: "rgba(234, 179, 8, 0.35)",
    color: "inherit",
    borderRadius: "var(--admt-radius-fine)",
    padding: "0 2px",
  },
  rowActions: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    marginLeft: "auto",
    opacity: 0.15,
    flexShrink: 0,
    transition: "opacity 0.15s ease",
    ".logRow:hover &": {
      opacity: 1,
    },
  },
  rowCopyBtn: {
    padding: "2px 4px",
    height: "20px",
    minWidth: "20px",
    borderRadius: "var(--admt-radius-fine)",
    fontSize: "11px",
    cursor: "pointer",
    color: "var(--colorNeutralForeground3)",
    "&:hover": {
      color: "var(--colorNeutralForeground1)",
      backgroundColor: "var(--colorNeutralBackground1)",
    },
  },
  contextToggleBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: "3px",
    padding: "1px 6px",
    borderRadius: "var(--admt-radius-fine)",
    fontSize: "10px",
    fontWeight: "600",
    backgroundColor: "var(--colorNeutralBackground3)",
    color: "var(--colorNeutralForeground2)",
    cursor: "pointer",
    border: "1px solid var(--colorNeutralStroke3)",
    lineHeight: "16px",
    marginTop: "2px",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1)",
      color: "var(--colorNeutralForeground1)",
    },
  },
  contextBox: {
    marginTop: "4px",
    marginLeft: "24px",
    padding: "8px 12px",
    borderRadius: "var(--admt-radius-fine)",
    backgroundColor: "var(--colorNeutralBackground1)",
    border: "1px solid var(--colorNeutralStroke3)",
    fontSize: "11px",
    color: "var(--colorNeutralForeground2)",
    overflowX: "auto",
    whiteSpace: "pre-wrap",
    wordBreak: "break-all",
  },

  // Empty state
  emptyContainer: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    height: "100%",
    minHeight: "260px",
    gap: "12px",
    color: "var(--colorNeutralForeground3)",
  },
  emptyIcon: {
    fontSize: "40px",
    opacity: 0.5,
  },
  emptyTitle: {
    fontSize: "14px",
    fontWeight: "500",
    color: "var(--colorNeutralForeground2)",
  },
  emptySubtitle: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
  },

  // Log recording settings dialog
  dialogSurface: {
    maxWidth: "520px",
    width: "100%",
    borderRadius: "var(--admt-radius-card)",
    padding: "20px 24px",
  },
  dialogContent: {
    display: "flex",
    flexDirection: "column",
    marginTop: "8px",
    gap: "4px",
  },
  settingsRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "16px",
    padding: "10px 0",
    borderBottom: "1px solid var(--colorNeutralStroke2)",
    "&:last-of-type": {
      borderBottom: "none",
    },
  },
  settingsInfo: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    minWidth: 0,
    flex: 1,
  },
  settingsTitle: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    fontWeight: 600,
    fontSize: "13px",
    color: "var(--colorNeutralForeground1)",
  },
  settingsDesc: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground2)",
    lineHeight: "1.4",
  },
  settingsSelect: {
    minWidth: "150px",
  },
  settingsHint: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "8px 10px",
    borderRadius: "var(--admt-radius-control)",
    backgroundColor: "var(--colorNeutralBackground2)",
    border: "1px solid var(--colorNeutralStroke2)",
    marginTop: "4px",
  },
});

export interface LogsPanelProps {
  onClose?: () => void;
}

export const LogsPanel: React.FC<LogsPanelProps> = ({ onClose }) => {
  const styles = useStyles();
  const { t } = useTranslation();

  const recordingLevels = useAppStore((state) => state.config.logRecordingLevels ?? ["error", "warning", "info"]);
  const retentionDays = useAppStore((state) => state.config.logRetentionDays ?? 7);
  const updateConfig = useAppStore((state) => state.updateConfig);
  const [logs, setLogs] = useState<StructuredLogEntry[]>([]);
  const [levelFilter, setLevelFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [searchFilter, setSearchFilter] = useState<string>("");
  const [deviceFilter, setDeviceFilter] = useState<string>("");
  const [autoScroll, setAutoScroll] = useState<boolean>(true);
  const [wrapLines, setWrapLines] = useState<boolean>(true);
  const [expandedContexts, setExpandedContexts] = useState<Record<string, boolean>>({});
  const [isCopiedAll, setIsCopiedAll] = useState<boolean>(false);
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [logSettingsStatus, setLogSettingsStatus] = useState<string | null>(null);

  const logContentRef = useRef<HTMLDivElement>(null);

  // Subscribe to log service
  useEffect(() => {
    const unsubscribe = logService.subscribe((updatedLogs) => {
      setLogs(updatedLogs);
    });

    logService.info('LogsPanel 视图已加载', 'LogsPanel', { category: 'system' });

    return () => {
      unsubscribe();
    };
  }, []);

  // Compute log counts by level for segmented pills
  const counts = useMemo(() => {
    const res = {
      all: logs.length,
      info: 0,
      warning: 0,
      error: 0,
      fatal: 0,
      debug: 0,
    };
    for (const log of logs) {
      if (log.level in res) {
        res[log.level as keyof typeof res]++;
      }
    }
    return res;
  }, [logs]);

  // Filter logs
  const filteredLogs = useMemo(() => {
    const searchLower = searchFilter.trim().toLowerCase();
    const deviceLower = deviceFilter.trim().toLowerCase();

    return logs.filter((log) => {
      if (levelFilter !== "all" && log.level !== levelFilter) return false;
      if (categoryFilter !== "all" && log.category !== categoryFilter) return false;
      if (deviceLower && (!log.context?.deviceId || !String(log.context.deviceId).toLowerCase().includes(deviceLower))) {
        return false;
      }
      if (searchLower) {
        const msgMatch = log.message.toLowerCase().includes(searchLower);
        const srcMatch = log.source.toLowerCase().includes(searchLower);
        const catMatch = log.category.toLowerCase().includes(searchLower);
        const ctxMatch = log.context ? JSON.stringify(log.context).toLowerCase().includes(searchLower) : false;
        if (!msgMatch && !srcMatch && !catMatch && !ctxMatch) return false;
      }
      return true;
    });
  }, [logs, levelFilter, categoryFilter, searchFilter, deviceFilter]);

  // Auto scroll to bottom
  useEffect(() => {
    if (autoScroll && logContentRef.current) {
      logContentRef.current.scrollTop = logContentRef.current.scrollHeight;
    }
  }, [filteredLogs, autoScroll]);

  // Actions
  const handleClearLogs = useCallback(() => {
    logService.clearLogs();
  }, []);

  const handleLoadHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    try {
      const imported = await logService.refreshFromBackend(500);
      if (imported === 0) {
        logService.logInfo("没有可载入的历史日志", "LogsPanel");
      }
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  const handleOpenLogDir = useCallback(async () => {
    const dir = await logService.getPluginLogDirectory();
    if (!dir) return;
    try {
      await invoke("open_folder", { path: dir });
      logService.logInfo("已打开日志目录", "LogsPanel", { path: dir });
    } catch (error) {
      logService.logError("打开日志目录失败", "LogsPanel", {
        error: error instanceof Error ? error.message : String(error),
        path: dir,
      });
    }
  }, []);

  const handleLogRetentionChange = useCallback(async (value: string) => {
    const days = Number(value);
    updateConfig({ logRetentionDays: days });
    try {
      const removed = await logService.applyLogRetention(days);
      setLogSettingsStatus(days === 0
        ? t("settings.log_retention_applied", "日志保留策略已更新")
        : t("settings.log_retention_cleanup_done", "已清理 {{count}} 个过期日志文件", { count: removed }));
    } catch (error) {
      setLogSettingsStatus(String(error));
    }
  }, [t, updateConfig]);

  const handleToggleLogLevel = useCallback((level: LogRecordingLevel, checked: boolean) => {
    const current: LogRecordingLevel[] =
      useAppStore.getState().config.logRecordingLevels ?? ["error", "warning", "info"];
    let next: LogRecordingLevel[];
    if (checked) {
      next = current.includes(level) ? current : [...current, level];
    } else {
      next = current.filter((l) => l !== level);
    }
    updateConfig({ logRecordingLevels: next });
    logService.applyRecordedLevelsFilter();
    setLogSettingsStatus(t("logs_panel.settings_saved", "日志记录设置已更新"));
  }, [t, updateConfig]);

  const handleExportLogs = useCallback(() => {
    try {
      const filter: LogFilter = {
        level: levelFilter !== "all" ? (levelFilter as LogLevel) : undefined,
        category: categoryFilter !== "all" ? (categoryFilter as LogCategory) : undefined,
        search: searchFilter || undefined,
        deviceId: deviceFilter || undefined,
      };

      const logContent = logService.exportLogs(filter);
      const blob = new Blob([logContent], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `admt-log-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.log`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (error) {
      logService.error("导出日志失败:", 'LogsPanel', error);
    }
  }, [levelFilter, categoryFilter, searchFilter, deviceFilter]);

  const handleCopyAll = useCallback(async () => {
    if (filteredLogs.length === 0) return;
    const content = filteredLogs.map((log) => {
      const time = new Date(log.timestamp).toLocaleTimeString();
      const ctx = log.context && Object.keys(log.context).length > 0 ? ` ${JSON.stringify(log.context)}` : "";
      return `[${time}] [${log.level.toUpperCase()}] [${log.source}] ${log.message}${ctx}`;
    }).join('\n');

    try {
      await navigator.clipboard.writeText(content);
      setIsCopiedAll(true);
      setTimeout(() => setIsCopiedAll(false), 2000);
    } catch (e) {
      logService.error("复制日志失败:", 'LogsPanel', e);
    }
  }, [filteredLogs]);

  const handleCopyRow = useCallback(async (log: StructuredLogEntry, e: React.MouseEvent) => {
    e.stopPropagation();
    const time = new Date(log.timestamp).toLocaleTimeString();
    const ctx = log.context && Object.keys(log.context).length > 0 ? ` ${JSON.stringify(log.context)}` : "";
    const text = `[${time}] [${log.level.toUpperCase()}] [${log.source}] ${log.message}${ctx}`;

    try {
      await navigator.clipboard.writeText(text);
      setCopiedRowId(log.id);
      setTimeout(() => setCopiedRowId(null), 1500);
    } catch (err) {
      logService.error("复制行失败:", 'LogsPanel', err);
    }
  }, []);

  const toggleContext = useCallback((id: string) => {
    setExpandedContexts((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  // Highlight search keywords
  const renderHighlightedMessage = (text: string) => {
    if (!searchFilter.trim()) return text;
    const query = searchFilter.trim();
    const parts = text.split(new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
    return (
      <>
        {parts.map((part, i) =>
          part.toLowerCase() === query.toLowerCase() ? (
            <mark key={i} className={styles.highlight}>
              {part}
            </mark>
          ) : (
            part
          )
        )}
      </>
    );
  };

  const getLevelPillClass = (level: LogLevel) => {
    switch (level) {
      case "fatal":
        return styles.levelPillFatal;
      case "error":
        return styles.levelPillError;
      case "warning":
        return styles.levelPillWarning;
      case "info":
        return styles.levelPillInfo;
      case "debug":
        return styles.levelPillDebug;
      default:
        return styles.levelPillInfo;
    }
  };

  return (
    <div className={mergeClasses(styles.container, "admt-window-flat")}>
      {/* 顶部标题栏与快捷工具 */}
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          <Text className={styles.title}>{t('logs_panel.title', '软件日志管理')}</Text>
          <div className={styles.liveIndicator}>
            <span className={styles.liveDot} />
            <span>实时监听</span>
          </div>
          <span className={styles.countBadge}>
            {filteredLogs.length === logs.length
              ? `共 ${logs.length} 条`
              : `筛选 ${filteredLogs.length} / 共 ${logs.length} 条`}
          </span>
          <Text className={styles.retentionHint}>
            {retentionDays === 0
              ? t('logs_panel.retention_permanent', '日志永久保留')
              : t('logs_panel.retention_hint', '自动保留 {{days}} 天', { days: retentionDays })}
          </Text>
        </div>

        <div className={styles.toolbarActions}>
          <Tooltip content={t("logs_panel.log_settings", "日志记录设置")} relationship="label">
            <Button
              appearance="subtle"
              icon={<Settings20Regular />}
              className={mergeClasses(styles.actionBtn, settingsOpen && styles.actionBtnActive)}
              onClick={() => { setLogSettingsStatus(null); setSettingsOpen(true); }}
            />
          </Tooltip>

          <Tooltip content={autoScroll ? "已启用自动滚动" : "已暂停自动滚动"} relationship="label">
            <Button
              appearance="subtle"
              icon={autoScroll ? <Pin20Regular /> : <PinOff20Regular />}
              className={mergeClasses(styles.actionBtn, autoScroll && styles.actionBtnActive)}
              onClick={() => setAutoScroll(!autoScroll)}
            />
          </Tooltip>

          <Tooltip content={wrapLines ? "已开启自动换行" : "已开启单行横向滚动"} relationship="label">
            <Button
              appearance="subtle"
              icon={<TextAlignLeft20Regular />}
              className={mergeClasses(styles.actionBtn, wrapLines && styles.actionBtnActive)}
              onClick={() => setWrapLines(!wrapLines)}
            />
          </Tooltip>

          <Tooltip content={isCopiedAll ? "已复制所有日志" : "复制当前筛选日志"} relationship="label">
            <Button
              appearance="subtle"
              icon={isCopiedAll ? <Checkmark20Regular style={{ color: "var(--colorPaletteGreenForeground1)" }} /> : <Copy20Regular />}
              className={styles.actionBtn}
              onClick={handleCopyAll}
              disabled={filteredLogs.length === 0}
            />
          </Tooltip>

          <Tooltip content="导出日志为文件" relationship="label">
            <Button
              appearance="subtle"
              icon={<ArrowDownload24Regular />}
              className={styles.actionBtn}
              onClick={handleExportLogs}
              disabled={filteredLogs.length === 0}
            />
          </Tooltip>

          <Tooltip content={t('logs_panel.load_history')} relationship="label">
            <Button
              appearance="subtle"
              icon={<ArrowClockwise24Regular />}
              className={styles.actionBtn}
              onClick={handleLoadHistory}
              disabled={isLoadingHistory}
            />
          </Tooltip>

          <Tooltip content={t('logs_panel.open_log_dir')} relationship="label">
            <Button
              appearance="subtle"
              icon={<Folder24Regular />}
              className={styles.actionBtn}
              onClick={handleOpenLogDir}
            />
          </Tooltip>

          <Tooltip content="清空当前日志" relationship="label">
            <Button
              appearance="subtle"
              icon={<Delete24Regular />}
              className={styles.actionBtn}
              onClick={handleClearLogs}
              disabled={logs.length === 0}
            />
          </Tooltip>

          {onClose && (
            <Tooltip content="关闭日志" relationship="label">
              <Button
                appearance="subtle"
                icon={<Dismiss20Regular />}
                className={styles.actionBtn}
                onClick={onClose}
              />
            </Tooltip>
          )}
        </div>
      </div>

      {/* 过滤与搜索控制卡片 */}
      <div className={styles.filterCard}>
        {/* 日志级别分段选择 */}
        <div className={styles.levelTabs}>
          <div
            className={mergeClasses(styles.levelTabItem, levelFilter === "all" && styles.levelTabItemActive)}
            onClick={() => setLevelFilter("all")}
          >
            <span>全部</span>
            <span className={styles.levelTabCount}>{counts.all}</span>
          </div>

          <div
            className={mergeClasses(
              styles.levelTabItem,
              levelFilter === "info" && styles.levelTabItemActive,
              !recordingLevels.includes("info") && styles.levelTabItemUnrecorded
            )}
            onClick={() => setLevelFilter("info")}
            title={!recordingLevels.includes("info") ? "日志设置中未开启记录此级别" : undefined}
          >
            <span>信息</span>
            <span className={styles.levelTabCount}>{counts.info}</span>
          </div>

          <div
            className={mergeClasses(
              styles.levelTabItem,
              levelFilter === "warning" && styles.levelTabItemActive,
              !recordingLevels.includes("warning") && styles.levelTabItemUnrecorded
            )}
            onClick={() => setLevelFilter("warning")}
            title={!recordingLevels.includes("warning") ? "日志设置中未开启记录此级别" : undefined}
          >
            <span>警告</span>
            <span className={mergeClasses(styles.levelTabCount, counts.warning > 0 && styles.levelTabCountWarn)}>
              {counts.warning}
            </span>
          </div>

          <div
            className={mergeClasses(
              styles.levelTabItem,
              levelFilter === "error" && styles.levelTabItemActive,
              !recordingLevels.includes("error") && styles.levelTabItemUnrecorded
            )}
            onClick={() => setLevelFilter("error")}
            title={!recordingLevels.includes("error") ? "日志设置中未开启记录此级别" : undefined}
          >
            <span>错误</span>
            <span className={mergeClasses(styles.levelTabCount, counts.error > 0 && styles.levelTabCountAlert)}>
              {counts.error}
            </span>
          </div>

          <div
            className={mergeClasses(
              styles.levelTabItem,
              levelFilter === "debug" && styles.levelTabItemActive,
              !recordingLevels.includes("debug") && styles.levelTabItemUnrecorded
            )}
            onClick={() => setLevelFilter("debug")}
            title={!recordingLevels.includes("debug") ? "日志设置中未开启记录此级别" : undefined}
          >
            <span>调试</span>
            <span className={styles.levelTabCount}>{counts.debug}</span>
          </div>
        </div>

        {/* 筛选输入区 */}
        <div className={styles.filterInputs}>
          <Input
            placeholder="搜索日志内容 / 来源..."
            value={searchFilter}
            onChange={(_, data) => setSearchFilter(data.value)}
            contentBefore={<Search20Regular />}
            contentAfter={
              searchFilter ? (
                <Button
                  appearance="transparent"
                  size="small"
                  icon={<Dismiss20Regular />}
                  onClick={() => setSearchFilter("")}
                  style={{ minWidth: "20px", padding: 0 }}
                />
              ) : undefined
            }
            className={styles.searchInput}
          />

          <Select
            value={categoryFilter}
            onChange={(_, data) => setCategoryFilter(data.value)}
            className={styles.categorySelect}
          >
            <option value="all">全部分类</option>
            <option value="system">系统</option>
            <option value="device">设备</option>
            <option value="firmware">刷写/固件</option>
            <option value="user">用户</option>
            <option value="network">网络</option>
            <option value="security">安全</option>
            <option value="ai">AI</option>
          </Select>

          <Input
            placeholder="设备筛选..."
            value={deviceFilter}
            onChange={(_, data) => setDeviceFilter(data.value)}
            className={styles.deviceInput}
          />
        </div>
      </div>

      {/* 日志流主区域 */}
      <div className={styles.streamBox} ref={logContentRef}>
        {filteredLogs.length === 0 ? (
          <div className={styles.emptyContainer}>
            <DocumentBulletList24Regular className={styles.emptyIcon} />
            <span className={styles.emptyTitle}>暂无日志记录</span>
            <span className={styles.emptySubtitle}>
              {levelFilter !== "all" && !recordingLevels.includes(levelFilter as any)
                ? `当前日志设置未启用「${levelFilter === "error" ? "错误" : levelFilter === "warning" ? "警告" : levelFilter === "info" ? "信息" : "调试"}」采集，可在「日志记录设置」中开启`
                : logs.length === 0
                ? "系统运行事件将实时输出至此"
                : "没有符合当前筛选条件的日志项"}
            </span>
          </div>
        ) : (
          <div className={styles.logList}>
            {filteredLogs.map((log) => {
              const hasContext = log.context && Object.keys(log.context).length > 0;
              const isExpanded = !!expandedContexts[log.id];
              const isRowCopied = copiedRowId === log.id;

              return (
                <div key={log.id} className={mergeClasses(styles.logRow, "logRow")}>
                  <div className={styles.logRowMain}>
                    <span className={styles.logTime}>
                      {new Date(log.timestamp).toLocaleTimeString("zh-CN", {
                        hour12: false,
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </span>

                    <span className={mergeClasses(styles.levelPill, getLevelPillClass(log.level))}>
                      {log.level}
                    </span>

                    <span className={styles.sourceTag}>[{log.source}]</span>

                    <span className={mergeClasses(styles.messageText, !wrapLines && styles.messageNoWrap)}>
                      {renderHighlightedMessage(log.message)}
                    </span>

                    {hasContext && (
                      <button
                        type="button"
                        className={styles.contextToggleBtn}
                        onClick={() => toggleContext(log.id)}
                        title="查看详细上下文数据"
                      >
                        {isExpanded ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
                        <span>JSON</span>
                      </button>
                    )}

                    <div className={styles.rowActions}>
                      <button
                        type="button"
                        className={styles.rowCopyBtn}
                        onClick={(e) => handleCopyRow(log, e)}
                        title="复制单行"
                      >
                        {isRowCopied ? <Checkmark20Regular style={{ color: "var(--colorPaletteGreenForeground1)" }} /> : <Copy20Regular />}
                      </button>
                    </div>
                  </div>

                  {hasContext && isExpanded && (
                    <div className={styles.contextBox}>
                      {JSON.stringify(log.context, null, 2)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 日志记录设置：保留时长与记录级别（自「基础设置」迁移） */}
      <Dialog open={settingsOpen} onOpenChange={(_, data) => { if (!data.open) setSettingsOpen(false); }}>
        <DialogSurface className={styles.dialogSurface}>
          <DialogBody>
            <DialogTitle>{t("logs_panel.log_settings", "日志记录设置")}</DialogTitle>
            <DialogContent className={styles.dialogContent}>
              <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>
                {t("settings.log_section_desc", "保留时长与记录级别，支持按需多选开启")}
              </Text>

              <div className={styles.settingsRow}>
                <div className={styles.settingsInfo}>
                  <span className={styles.settingsTitle}>
                    <DocumentBulletList24Regular style={{ fontSize: "16px" }} />
                    {t("settings.log_retention", "日志保留时长")}
                  </span>
                  <span className={styles.settingsDesc}>
                    {t("settings.log_retention_desc", "超过设定时长的历史日志将被自动清理，释放磁盘空间")}
                  </span>
                </div>
                <Select
                  size="small"
                  className={styles.settingsSelect}
                  value={String(retentionDays)}
                  onChange={(_, data) => { void handleLogRetentionChange(data.value); }}
                >
                  <option value="7">{t("settings.log_retention_1week", "一周（7 天）")}</option>
                  <option value="14">{t("settings.log_retention_2week", "两周（14 天）")}</option>
                  <option value="21">{t("settings.log_retention_3week", "三周（21 天）")}</option>
                  <option value="28">{t("settings.log_retention_4week", "四周（28 天）")}</option>
                  <option value="0">{t("settings.log_retention_permanent", "永久保留")}</option>
                </Select>
              </div>

              {([
                { level: "error" as LogRecordingLevel, label: "错误 (Error)", icon: <ErrorCircle20Regular /> },
                { level: "warning" as LogRecordingLevel, label: "警告 (Warning)", icon: <Warning20Regular /> },
                { level: "info" as LogRecordingLevel, label: "信息 (Info)", icon: <Info20Regular /> },
                { level: "debug" as LogRecordingLevel, label: "调试 (Debug)", icon: <Bug20Regular /> },
              ]).map(({ level, label, icon }) => (
                <div key={level} className={styles.settingsRow}>
                  <span className={styles.settingsTitle}>
                    {icon}
                    {label}
                  </span>
                  <Switch
                    checked={recordingLevels.includes(level)}
                    onChange={(_, data) => handleToggleLogLevel(level, data.checked === true)}
                  />
                </div>
              ))}

              {logSettingsStatus && (
                <div className={styles.settingsHint}>
                  <Checkmark20Regular style={{ color: "var(--colorPaletteGreenForeground1)", flexShrink: 0 }} />
                  <Text size={200}>{logSettingsStatus}</Text>
                </div>
              )}
            </DialogContent>
            <DialogActions style={{ marginTop: "16px" }}>
              <Button
                appearance="primary"
                style={{ borderRadius: "var(--admt-radius-pill)", padding: "0 16px", height: "32px" }}
                onClick={() => setSettingsOpen(false)}
              >
                {t("common.close", "关闭")}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
};

export default LogsPanel;
