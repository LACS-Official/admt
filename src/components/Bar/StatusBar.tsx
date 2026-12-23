import React, { useState, useEffect, useRef } from "react";
import { invoke } from '@tauri-apps/api/core';
import {makeStyles, mergeClasses, shorthands, Text, Spinner, Menu, MenuTrigger, MenuList, MenuItem, MenuPopover, Tooltip} from "@fluentui/react-components";
import {
  Checkmark24Regular,
  Warning24Regular,
  ErrorCircle24Regular,
  Info24Regular,
  Dismiss24Regular,
  Copy24Regular,
  Checkmark24Filled,
  QuestionCircle24Regular,
  Star20Filled,
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import AppTour from "../Common/AppTour";
import { useAppStore, StatusBarMessage } from "../../stores/appStore";

import { NotificationMessage } from "../../types/app";
import { logService } from '../../services/logService';


const useStyles = makeStyles({
  statusBar: {
    height: "48px", // 与标题栏同高
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "var(--colorNeutralBackground2)",
    borderTop: "1px solid var(--colorNeutralStroke2)",
    paddingLeft: "16px",
    paddingRight: "16px",
    fontSize: "12px",
    position: "relative",
    overflow: "hidden",
    transition: "all 0.3s ease-in-out",
  },
  // 默认内容样式
  defaultContent: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
    height: "100%",
    opacity: "1",
    transform: "translateY(0)",
    transition: "opacity 0.3s ease-in-out, transform 0.3s ease-in-out",
    zIndex: "1",
  },
  defaultContentHidden: {
    opacity: "0",
    transform: "translateY(-10px)",
    pointerEvents: "none",
  },
  leftSection: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    flex: "1",
    minWidth: "0",
  },
  githubStarButton: {
    display: "inline-flex",
    alignItems: "center",
    gap: "5px",
    padding: "3px 10px",
    borderRadius: "var(--admt-radius-pill)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground1)",
    color: "var(--colorNeutralForeground1)",
    fontSize: "11px",
    fontWeight: "500",
    cursor: "pointer",
    transition: "all 0.18s ease",
    userSelect: "none",
    boxShadow: "0 1px 2px rgba(0, 0, 0, 0.03)",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
      border: "1px solid var(--colorBrandStroke1)",
      color: "var(--colorBrandForeground1)",
      transform: "translateY(-1px)",
      boxShadow: "0 2px 6px rgba(0, 0, 0, 0.06)",
    },
    "&:active": {
      transform: "translateY(0)",
    },
  },
  centerSection: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flex: "2",
    minWidth: "0",
    fontSize: "12px",
    color: "var(--colorNeutralForeground2)",
    // 响应式设计
    "@media (max-width: 1024px)": {
      fontSize: "11px",
    },
    "@media (max-width: 800px)": {
      display: "none", // 小屏幕时隐藏中间内容
    },
  },
  rightSection: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    flex: "1",
    justifyContent: "flex-end",
    minWidth: "0",
  },
  statusItem: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
  },
  spinner: {
    width: "14px",
    height: "14px",
  },
  // 通知内容样式
  notificationContent: {
    position: "absolute",
    top: "0",
    left: "0",
    right: "0",
    height: "100%",
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: "12px",
    paddingLeft: "16px",
    paddingRight: "16px",
    opacity: "0",
    transform: "translateY(10px)",
    transition: "opacity 0.3s ease-in-out, transform 0.3s ease-in-out, background-color 0.3s ease-in-out",
    zIndex: "20",
    borderRadius: "0",
    // 默认背景色，防止透明
    backgroundColor: "var(--colorNeutralBackground2)",
  },
  notificationVisible: {
    opacity: "1",
    transform: "translateY(0)",
  },
  notificationIcon: {
    flexShrink: "0",
    width: "18px",
    height: "18px",
  },
  notificationText: {
    flex: "1",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: "12px",
    fontWeight: "500",
    // 响应式设计
    "@media (max-width: 1024px)": {
      fontSize: "11px",
    },
    "@media (max-width: 800px)": {
      fontSize: "10px",
    },
  },
  // 通知类型颜色
  notificationSuccess: {
    backgroundColor: "var(--colorSuccessBackground2)",
    color: "var(--colorSuccessForeground2)",
  },
  notificationWarning: {
    backgroundColor: "var(--colorWarningBackground2)",
    color: "var(--colorWarningForeground2)",
  },
  notificationError: {
    backgroundColor: "var(--colorErrorBackground2)",
    color: "var(--colorErrorForeground2)",
  },
  notificationInfo: {
    backgroundColor: "var(--colorInformationBackground2)",
    color: "var(--colorInformationForeground2)",
  },
  downloadPill: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "3px 10px",
    borderRadius: "var(--admt-radius-pill)",
    backgroundColor: "var(--colorNeutralBackground1)",
    border: "1px solid var(--colorNeutralStroke2)",
    boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
    fontSize: "11px",
    cursor: "pointer",
    transition: "all 0.2s cubic-bezier(0.16, 1, 0.3, 1)",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
      ...shorthands.borderColor("var(--colorBrandStroke1)"),
    },
  },
  downloadIconWrap: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "var(--colorBrandForeground1)",
    fontSize: "14px",
  },
  downloadInfoWrap: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    minWidth: "120px",
    maxWidth: "180px",
  },
  downloadTitleRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    fontSize: "11px",
  },
  downloadFileName: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    maxWidth: "100px",
    fontWeight: "500",
    color: "var(--colorNeutralForeground1)",
  },
  downloadPercent: {
    fontSize: "10px",
    color: "var(--colorBrandForeground1)",
    fontWeight: "600",
    marginLeft: "4px",
  },
  downloadTrack: {
    width: "100%",
    height: "3px",
    borderRadius: "var(--admt-radius-pill)",
    backgroundColor: "var(--colorNeutralStroke2)",
    overflow: "hidden",
  },
  downloadBar: {
    height: "100%",
    borderRadius: "var(--admt-radius-pill)",
    backgroundColor: "var(--colorBrandBackground)",
    transition: "width 0.3s cubic-bezier(0.25, 1, 0.5, 1)",
  },
  pageHintTag: {
    padding: "1px 6px",
    borderRadius: "var(--admt-radius-pill)",
    fontSize: "10px",
    fontWeight: "600",
    backgroundColor: "rgba(0,0,0,0.06)",
    marginRight: "6px",
  },
});

const StatusBar: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();
  const { isLoading, notifications, removeNotification, statusBarMessage, clearStatusBarMessage, config, globalDownload, setCurrentView, envStatus } = useAppStore();

  // 环境检测状态（adb/fastboot 工具链）
  const envIssue = !!envStatus && (envStatus.adb !== 'ok' || envStatus.fastboot !== 'ok');
  const envBadTools = envStatus
    ? [envStatus.adb !== 'ok' ? t('env.adb') : null, envStatus.fastboot !== 'ok' ? t('env.fastboot') : null].filter(Boolean) as string[]
    : [];
  
  // 引导状态
  const [runTour, setRunTour] = useState<boolean | undefined>(undefined);
  const [tourMode, setTourMode] = useState<'concise' | 'detailed'>('detailed');

  const handleTourStart = (mode: 'concise' | 'detailed') => {
      setTourMode(mode);
      setRunTour(true);
  };

  const handleTourEnd = () => {
      setRunTour(false);
  };

  // 音效文件路径映射
  const soundFiles = {
    info: 'notification-010-352755.mp3',
    warning: 'warning-notification-call-184996.mp3',
    error: 'error-08-206492.mp3',
    success: 'sucess_01.mp3'
  };

  // 播放音效函数
  const playSound = async (type: 'info' | 'warning' | 'error' | 'success') => {
    if (!config.soundEnabled) return;
    
    try {
      // 直接使用Tauri的read_resource_file命令读取文件内容并创建Blob URL
      const soundFile = soundFiles[type];
      
      try {
        // 使用invoke调用后端命令读取文件
        const rawData = await invoke('read_resource_file', {
          path: `music/${soundFile}`
        });

        // 确保数据存在
        if (!rawData) {
          logService.error(`获取${type}音效文件数据为空`, 'StatusBar');
          return;
        }
        
        // 将数据转换为ArrayBuffer
        let arrayBuffer: ArrayBuffer;
        
        // 处理不同类型的数据返回
        if (Array.isArray(rawData)) {
          // 如果是普通数组，创建Uint8Array并转换为ArrayBuffer
          const uint8Array = new Uint8Array(rawData);
          arrayBuffer = uint8Array.buffer;
        } else if (rawData instanceof ArrayBuffer) {
          // 如果已经是ArrayBuffer，直接使用
          arrayBuffer = rawData;
        } else {
          // 尝试其他转换方式
          logService.error(`无法识别的${type}音效数据类型`, 'StatusBar');
          return;
        }

        // 创建Blob对象和Blob URL
        const blob = new Blob([arrayBuffer], { type: 'audio/mpeg' });
        const blobUrl = URL.createObjectURL(blob);
        
        // 创建并播放音频
        const audio = new Audio(blobUrl);
        audio.volume = 0.5;
        
        // 设置事件监听器
        audio.addEventListener('ended', () => {
          URL.revokeObjectURL(blobUrl); // 清理资源
        });
        
        audio.addEventListener('error', (error) => {
          logService.error(`${type}音效播放出错:`, 'StatusBar', error);
          URL.revokeObjectURL(blobUrl); // 清理资源
        });
        
        // 尝试播放；被自动播放策略拒绝等情况需立即释放 Blob URL
        try {
          await audio.play();
        } catch (playError) {
          URL.revokeObjectURL(blobUrl);
          throw playError;
        }
      } catch (error) {
        logService.error(`读取或播放${type}音效失败:`, 'StatusBar', error);
        
        // 添加更多的错误处理和日志记录
        try {
          // 尝试获取资源路径作为备选方案
          const resourcePath = await invoke('get_resource_path', {
            path: `music/${soundFile}`
          }) as string;
          logService.debug(`备选路径: ${resourcePath}`, 'StatusBar');
        } catch (pathError) {
          logService.error(`获取${type}音效资源路径失败:`, 'StatusBar', pathError);
        }
      }
    } catch (error) {
      logService.error(`创建${type}音效失败:`, 'StatusBar', error);
    }
  };


  const [currentNotification, setCurrentNotification] = useState<NotificationMessage | null>(null);
  const [isNotificationVisible, setIsNotificationVisible] = useState(false);
  const [progressWidth, setProgressWidth] = useState(100);
  // 用 ref 镜像“当前通知”与定时器句柄：effect 内 setCurrentNotification 会触发重渲染，
  // 若把 currentNotification 放进依赖，cleanup 会立刻清掉刚创建的定时器导致通知卡死。
  const currentNotificationRef = useRef<NotificationMessage | null>(null);
  const notificationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [copiedNotificationId, setCopiedNotificationId] = useState<string | null>(null);
  const [isStatusBarMessageCopied, setIsStatusBarMessageCopied] = useState(false);

  // 监听状态栏消息变化，播放对应音效
  useEffect(() => {
    if (statusBarMessage && config.soundEnabled) {
      (async () => {
        await playSound(statusBarMessage.type as 'info' | 'warning' | 'error' | 'success');
      })();
    }
  }, [statusBarMessage, config.soundEnabled])

  // 复制状态栏消息内容
  const handleCopyStatusBarMessage = async () => {
    try {
      await navigator.clipboard.writeText(statusBarMessage?.message || '');
      setIsStatusBarMessageCopied(true);
      
      // 1秒后重置按钮状态
      setTimeout(() => {
        setIsStatusBarMessageCopied(false);
      }, 1000);
    } catch (err) {
      logService.error('复制失败:', 'StatusBar', err);
    }
  };

  // 复制通知内容
  const handleCopyNotification = async (notification: NotificationMessage) => {
    try {
      const textToCopy = `${notification.title}: ${notification.message}`;
      await navigator.clipboard.writeText(textToCopy);
      setCopiedNotificationId(notification.id);
      
      // 1秒后重置按钮状态
      setTimeout(() => {
        setCopiedNotificationId(null);
      }, 1000);
    } catch (err) {
      logService.error('复制失败:', 'StatusBar', err);
    }
  };

  // 手动关闭通知
  const handleCloseNotification = () => {
    if (currentNotification) {
      // 清理定时器
      if (notificationTimerRef.current) {
        clearTimeout(notificationTimerRef.current);
        notificationTimerRef.current = null;
      }
      if (progressTimerRef.current) {
        clearInterval(progressTimerRef.current);
        progressTimerRef.current = null;
      }

      // 隐藏通知
      setIsNotificationVisible(false);
      setTimeout(() => {
        currentNotificationRef.current = null;
        setCurrentNotification(null);
        removeNotification(currentNotification.id);
        setProgressWidth(100);
      }, 300);
    }
  };

  // 处理通知显示逻辑
  // 门禁用 currentNotificationRef 而非 state：effect 内会 setCurrentNotification，
  // 若依赖 state 本身，重渲染触发 cleanup 会把刚创建的定时器清掉，通知将永远不显示/卡住。
  useEffect(() => {
    if (notifications.length > 0 && !currentNotificationRef.current) {
      const latestNotification = notifications[notifications.length - 1];
      currentNotificationRef.current = latestNotification;
      setCurrentNotification(latestNotification);
      setProgressWidth(100);

      // 播放通知音效
      playSound(latestNotification.type);

      // 延迟显示通知，确保DOM更新完成
      const showTimer = setTimeout(() => {
        setIsNotificationVisible(true);
      }, 50);

      // 3秒后自动隐藏通知
      const hideTimer = setTimeout(() => {
        setIsNotificationVisible(false);
        // 等待动画完成后清理状态
        setTimeout(() => {
          currentNotificationRef.current = null;
          setCurrentNotification(null);
          removeNotification(latestNotification.id);
          setProgressWidth(100);
          notificationTimerRef.current = null;
          progressTimerRef.current = null;
        }, 300);
      }, 3000);
      notificationTimerRef.current = hideTimer;

      // 进度条动画 - 每100ms更新一次
      const progressInterval = setInterval(() => {
        setProgressWidth(prev => {
          const newWidth = prev - (100 / 30); // 3秒 = 3000ms, 每100ms减少3.33%
          return newWidth <= 0 ? 0 : newWidth;
        });
      }, 100);
      progressTimerRef.current = progressInterval;

      return () => {
        clearTimeout(showTimer);
        clearTimeout(hideTimer);
        clearInterval(progressInterval);
        notificationTimerRef.current = null;
        progressTimerRef.current = null;
      };
    }
  }, [notifications, removeNotification]);

  // 清理已经不存在的通知
  useEffect(() => {
    if (currentNotificationRef.current && !notifications.find(n => n.id === currentNotificationRef.current?.id)) {
      // 清理定时器
      if (notificationTimerRef.current) {
        clearTimeout(notificationTimerRef.current);
        notificationTimerRef.current = null;
      }
      if (progressTimerRef.current) {
        clearInterval(progressTimerRef.current);
        progressTimerRef.current = null;
      }

      currentNotificationRef.current = null;
      setCurrentNotification(null);
      setIsNotificationVisible(false);
      setProgressWidth(100);
    }
  }, [notifications]);

  // 获取通知图标
  const getNotificationIcon = (type: NotificationMessage['type']) => {
    switch (type) {
      case "success":
        return <Checkmark24Regular className={styles.notificationIcon} />;
      case "warning":
        return <Warning24Regular className={styles.notificationIcon} />;
      case "error":
        return <ErrorCircle24Regular className={styles.notificationIcon} />;
      case "info":
      default:
        return <Info24Regular className={styles.notificationIcon} />;
    }
  };


  // 获取状态栏消息的图标
  const getStatusBarMessageIcon = (type: StatusBarMessage['type']) => {
    switch (type) {
      case "success":
        return <Checkmark24Regular />;
      case "warning":
        return <Warning24Regular />;
      case "error":
        return <ErrorCircle24Regular />;
      case "info":
      default:
        return <Info24Regular />;
    }
  };

  // 获取状态栏消息的颜色（符合 Apple 极简与设计规范，深浅模式柔和自适应）
  const getStatusBarMessageColor = (type: StatusBarMessage['type']) => {
    switch (type) {
      case "success":
        return {
          backgroundColor: "var(--colorSuccessBackground2, rgba(16, 124, 65, 0.1))",
          color: "var(--colorSuccessForeground2, var(--colorPaletteGreenForeground1))",
          borderTop: "1px solid var(--colorNeutralStroke2)"
        };
      case "warning":
        return {
          backgroundColor: "var(--colorWarningBackground2, rgba(234, 134, 0, 0.12))",
          color: "var(--colorWarningForeground2, var(--colorPaletteRedForeground1))",
          borderTop: "1px solid var(--colorNeutralStroke2)"
        };
      case "error":
        return {
          backgroundColor: "var(--colorErrorBackground2, rgba(216, 59, 1, 0.12))",
          color: "var(--colorErrorForeground2, var(--colorPaletteRedForeground1))",
          borderTop: "1px solid var(--colorNeutralStroke2)"
        };
      case "info":
      default:
        return {
          backgroundColor: "var(--colorInformationBackground2, rgba(0, 113, 227, 0.08))",
          color: "var(--colorInformationForeground2, var(--colorBrandForeground1))",
          borderTop: "1px solid var(--colorNeutralStroke2)"
        };
    }
  };

  const handleOpenGithubStar = async () => {
    const url = "https://github.com/LACS-Official/admt";
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(url);
    } catch {
      try {
        const { open } = await import("@tauri-apps/plugin-shell");
        await open(url);
      } catch {
        window.open(url, "_blank");
      }
    }
  };

  return (
    <div className={mergeClasses(styles.statusBar, "admt-statusbar")} id="tour-status-bar">
      {/* 默认内容 */}
      <div className={mergeClasses(
        styles.defaultContent, 
        ((currentNotification && isNotificationVisible) || statusBarMessage) && styles.defaultContentHidden
      )}>
        {/* 左侧状态信息 */}
        <div className={styles.leftSection}>
          <Tooltip content="前往 GitHub 为玩机管家点亮 Star 支持开源" relationship="label" positioning="above">
            <button
              type="button"
              className={styles.githubStarButton}
              onClick={handleOpenGithubStar}
            >
              <Star20Filled style={{ color: "var(--colorNeutralForeground2)", fontSize: "14px" }} />
              <span>Star 本项目</span>
            </button>
          </Tooltip>

          {isLoading && (
            <div className={styles.statusItem}>
              <Spinner size="extra-small" className={styles.spinner} />
              <span className="text-200">处理中...</span>
            </div>
          )}
        </div>

        {/* 中间区域 - 弹性占位，保持左右分布 */}
        <div className={styles.centerSection} />

        {/* 右侧状态信息 */}
        <div className={styles.rightSection}>
          {/* 全局下载任务动态指示微胶囊 */}
          {globalDownload && (
            <div 
              className={styles.downloadPill}
              onClick={() => setCurrentView("online-resources", { activeTab: "downloads" })}
              title="点击查看下载管理"
            >
              <div className={styles.downloadIconWrap}>
                {globalDownload.status === 'downloading' ? (
                  <Spinner size="extra-tiny" />
                ) : globalDownload.status === 'completed' ? (
                  <Checkmark24Filled style={{ color: "var(--colorPaletteGreenForeground1)", fontSize: "14px" }} />
                ) : (
                  <Dismiss24Regular style={{ color: "var(--colorPaletteRedForeground1)", fontSize: "14px" }} />
                )}
              </div>
              <div className={styles.downloadInfoWrap}>
                <div className={styles.downloadTitleRow}>
                  <span className={styles.downloadFileName} title={globalDownload.fileName}>
                    {globalDownload.status === 'completed' ? '下载完成' : globalDownload.status === 'failed' ? '下载失败' : globalDownload.fileName}
                  </span>
                  <span className={styles.downloadPercent}>
                    {globalDownload.status === 'completed' ? '100%' : `${globalDownload.progress}%`}
                  </span>
                </div>
                {globalDownload.status === 'downloading' && (
                  <div className={styles.downloadTrack}>
                    <div
                      className={styles.downloadBar}
                      style={{ width: `${Math.max(4, Math.min(100, globalDownload.progress))}%` }}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 引导按钮 */}
          <Menu>
            <MenuTrigger disableButtonEnhancement>
              <button
                style={{
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  padding: "4px",
                  borderRadius: "var(--admt-radius-fine)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: 0.7,
                  transition: "opacity 0.2s ease",
                  color: "inherit",
                  marginRight: "8px"
                }}
                onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
                onMouseLeave={(e) => (e.currentTarget.style.opacity = "0.7")}
                title={t('tour.start_tour', '应用操作引导')}
              >
                <QuestionCircle24Regular style={{ fontSize: "16px" }} />
              </button>
            </MenuTrigger>
            <MenuPopover>
              <MenuList>
                <div style={{ padding: '8px 12px', fontWeight: 600, fontSize: '12px', color: 'var(--colorNeutralForeground2)' }}>
                  {t('tour.mode_choice_title')}
                </div>
                <MenuItem onClick={() => handleTourStart('concise')}>
                  {t('tour.mode_concise')}
                </MenuItem>
                <MenuItem onClick={() => handleTourStart('detailed')}>
                  {t('tour.mode_detailed')}
                </MenuItem>
              </MenuList>
            </MenuPopover>
          </Menu>

          {/* 环境检测状态指示器（常驻） */}
          {envStatus && (
            <Tooltip
              content={envIssue ? t('env.tooltip_issue', { tools: envBadTools.join('、') }) : t('env.tooltip_ok')}
              relationship="label"
              positioning="above"
            >
              <span
                title={envIssue ? t('env.tooltip_issue', { tools: envBadTools.join('、') }) : t('env.tooltip_ok')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '2px 10px',
                  borderRadius: 'var(--admt-radius-pill)',
                  fontSize: '12px',
                  fontWeight: 500,
                  cursor: 'default',
                  color: envIssue ? 'var(--colorErrorForeground2, var(--colorPaletteRedForeground1))' : 'var(--colorSuccessForeground2, var(--colorPaletteGreenForeground1))',
                  backgroundColor: envIssue
                    ? 'var(--colorErrorBackground2, rgba(216, 59, 1, 0.12))'
                    : 'var(--colorSuccessBackground2, rgba(16, 124, 65, 0.1))',
                }}
              >
                {envIssue ? <Warning24Regular style={{ fontSize: '14px' }} /> : <Checkmark24Filled style={{ fontSize: '14px' }} />}
                <span>{envIssue ? t('env.status_issue') : t('env.status_ok')}</span>
              </span>
            </Tooltip>
          )}

          {/* 可以添加其他状态信息 */}
        </div>
      </div>

      <AppTour runTour={runTour} mode={tourMode} onTourEnd={handleTourEnd} />

      {/* 状态栏消息 - 优先级高于通知 */}
      {statusBarMessage && (
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: "100%",
            zIndex: 25, // 比通知更高的层级
            display: "flex",
            alignItems: "center",
            paddingLeft: "16px",
            paddingRight: "16px",
            gap: "12px",
            ...getStatusBarMessageColor(statusBarMessage.type),
            opacity: 1,
            transform: "translateY(0)",
            transition: "opacity 0.3s ease-in-out, transform 0.3s ease-in-out",
          }}
        >
          {statusBarMessage.icon || getStatusBarMessageIcon(statusBarMessage.type)}
          {statusBarMessage.source && (
            <span className={styles.pageHintTag}>
              {statusBarMessage.type === 'warning' ? '高危提示' : statusBarMessage.type === 'error' ? '错误' : '提示'}
            </span>
          )}
          <Text size={200} style={{ flex: 1, fontWeight: "500", color: "inherit" }}>
            {statusBarMessage.message}
          </Text>
          {/* 复制按钮 */}
          <button
            onClick={handleCopyStatusBarMessage}
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              padding: "4px",
              borderRadius: "var(--admt-radius-fine)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              opacity: 0.7,
              transition: "opacity 0.2s ease",
              marginRight: "4px",
              color: "inherit",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
            onMouseLeave={(e) => (e.currentTarget.style.opacity = "0.7")}
            title="复制消息内容"
          >
            {isStatusBarMessageCopied ? (
              <Checkmark24Filled style={{ fontSize: "16px" }} />
            ) : (
              <Copy24Regular style={{ fontSize: "16px" }} />
            )}
          </button>
          
          {/* 关闭按钮 */}
          <button
            onClick={() => clearStatusBarMessage(statusBarMessage.source)}
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              padding: "4px",
              borderRadius: "var(--admt-radius-fine)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              opacity: 0.7,
              transition: "opacity 0.2s ease",
              color: "inherit",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
            onMouseLeave={(e) => (e.currentTarget.style.opacity = "0.7")}
            title="关闭提示"
          >
            <Dismiss24Regular style={{ fontSize: "16px" }} />
          </button>
        </div>
      )}

      {/* 通知内容 */}
      {currentNotification && !statusBarMessage && (
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: "100%",
            zIndex: 20,
            display: "flex",
            alignItems: "center",
            paddingLeft: "16px",
            paddingRight: "16px",
            gap: "12px",
            backgroundColor: currentNotification.type === "success" ? "var(--colorPaletteGreenBackground2)" :
                           currentNotification.type === "error" ? "var(--colorPaletteRedBackground2)" :
                           currentNotification.type === "warning" ? "var(--colorPaletteYellowBackground2)" : "var(--colorPaletteBlueBackground2)",
            color: currentNotification.type === "success" ? "var(--colorPaletteGreenForeground1)" :
                   currentNotification.type === "error" ? "var(--colorPaletteRedForeground1)" :
                   currentNotification.type === "warning" ? "var(--colorPaletteYellowForeground1)" : "var(--colorPaletteBlueForeground1)",
            opacity: isNotificationVisible ? 1 : 0,
            transform: isNotificationVisible ? "translateY(0)" : "translateY(10px)",
            transition: "opacity 0.3s ease-in-out, transform 0.3s ease-in-out",
          }}
        >
          {getNotificationIcon(currentNotification.type)}
          <span style={{
            flex: 1,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            fontSize: "12px",
            fontWeight: "500"
          }}>
            {currentNotification.title}: {currentNotification.message}
          </span>

          {/* 复制按钮 */}
          <button
            onClick={() => handleCopyNotification(currentNotification)}
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              padding: "8px",
              borderRadius: "var(--admt-radius-fine)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              minWidth: "44px",
              minHeight: "44px",
              color: "inherit",
              transition: "background-color 0.2s ease-in-out",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "rgba(0, 0, 0, 0.1)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "transparent";
            }}
            title="复制通知内容"
          >
            {copiedNotificationId === currentNotification.id ? (
              <Checkmark24Filled />
            ) : (
              <Copy24Regular />
            )}
          </button>
          
          {/* 关闭按钮 */}
          <button
            onClick={handleCloseNotification}
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              padding: "8px",
              borderRadius: "var(--admt-radius-fine)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              minWidth: "44px",
              minHeight: "44px",
              color: "inherit",
              transition: "background-color 0.2s ease-in-out",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "rgba(0, 0, 0, 0.1)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "transparent";
            }}
          >
            <Dismiss24Regular />
          </button>

          {/* 进度条 */}
          <div style={{
            position: "absolute",
            bottom: 0,
            left: 0,
            height: "3px",
            width: `${progressWidth}%`,
            backgroundColor: currentNotification.type === "success" ? "var(--colorPaletteGreenForeground1)" :
                           currentNotification.type === "error" ? "var(--colorPaletteRedForeground1)" :
                           currentNotification.type === "warning" ? "var(--colorPaletteYellowForeground1)" : "var(--colorBrandForeground1)",
            transition: "width 0.1s linear",
            zIndex: 21,
          }} />
        </div>
      )}
    </div>
  );
};

export default StatusBar;
