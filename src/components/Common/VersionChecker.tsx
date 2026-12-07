import React, { useState, useEffect } from 'react';
import {
  checkForUpdates,
  downloadAndInstallUpdate,
  UpdateDownloadProgress,
  VersionCheckResult,
} from '../../services/versionService';
import { useAppStore } from "../../stores/appStore";
import { getChangelogByVersion, type ChangelogEntry } from "../../services/changelogService";
import { logService } from "../../services/logService";
import { ChangelogSections } from "./ChangelogDialog";
import { getVersion } from '@tauri-apps/api/app';
import {
  Dialog,
  DialogSurface,
  DialogTitle,
  DialogBody,
  DialogContent,
  DialogActions,
  MessageBar,
  MessageBarBody,
  Text,
  Button,
  ProgressBar,
} from "@fluentui/react-components";
import {
  CheckmarkCircle24Regular,
  ErrorCircle24Regular,
  ArrowUpload24Regular,
} from "@fluentui/react-icons";

interface VersionCheckerProps {
  onCheckUpdate?: () => void;
  onUpdateFound?: (result: VersionCheckResult) => void;
  onNoUpdate?: (currentVersion: string) => void;
  onError?: (error: string) => void;
  downloadUrl?: string;
  showStatusMessage?: boolean;
  autoCheck?: boolean; // 是否自动检查更新
  triggerCheck?: boolean; // 外部触发检查更新
}

const VersionChecker: React.FC<VersionCheckerProps> = ({
  onCheckUpdate,
  onUpdateFound,
  onNoUpdate,
  onError,
  downloadUrl = "https://admt.lacs.cc/download",
  showStatusMessage = true,
  autoCheck = false,
  triggerCheck = false,
}) => {
  const { setStatusBarMessage, config } = useAppStore();
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateDialogOpen, setUpdateDialogOpen] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<VersionCheckResult | null>(null);
  const [updateChangelog, setUpdateChangelog] = useState<ChangelogEntry | undefined>(undefined);
  const [updateMessage, setUpdateMessage] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<UpdateDownloadProgress | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  // 组件挂载时自动检查更新（受「软件设置 → 自动检查更新」门控）
  useEffect(() => {
    if (!autoCheck) return;
    const skipped = () => {
      // 跳过检查时放行启动流程（StartupFlow 等待 onNoUpdate 才进主页面）
      getVersion()
        .then((v) => onNoUpdate?.(v))
        .catch(() => onNoUpdate?.('current'));
    };
    if (!config.autoCheckUpdate || config.updateCheckInterval === 'manual') {
      skipped();
      return;
    }
    if (config.updateCheckInterval === 'daily') {
      // 每日一次：距上次检查不足 24 小时则跳过
      const last = Number(localStorage.getItem('admt-last-update-check') || 0);
      if (Date.now() - last < 24 * 60 * 60 * 1000) {
        skipped();
        return;
      }
    }
    localStorage.setItem('admt-last-update-check', String(Date.now()));
    handleCheckUpdate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCheck]);

  // 外部触发检查更新
  useEffect(() => {
    if (triggerCheck) {
      handleCheckUpdate();
    }
  }, [triggerCheck]);

  // 打开链接的通用函数
  const openUrl = (url: string) => {
    import('@tauri-apps/plugin-shell').then(({ open }) => {
      open(url).catch((error) => {
        logService.error('Failed to open URL:', 'VersionChecker', error);
        // 如果 Tauri shell 插件不可用，使用 window.open
        window.open(url, '_blank');
      });
    }).catch(() => {
      // 如果 Tauri shell 插件不可用，使用 window.open
      window.open(url, '_blank');
    });
  };

  const handleCheckUpdate = async () => {
    if (isCheckingUpdate) return; // 防止重复点击
    
    if (onCheckUpdate) {
      onCheckUpdate();
    }
    
    try {
      setIsCheckingUpdate(true);
      setUpdateMessage(null);
      
      // 调用版本检查服务
      const result = await checkForUpdates();
      
      if (result.hasUpdate) {
        // 优先使用打包进应用的更新日志，后端 releaseNotes 为空时也能展示本次改动
        setUpdateChangelog(getChangelogByVersion(result.currentVersion));
        // 显示更新对话框
        setUpdateInfo(result);
        setUpdateDialogOpen(true);
        
        if (onUpdateFound) {
          onUpdateFound(result);
        }
      } else {
        // 显示已是最新版本提示
        if (showStatusMessage) {
          setStatusBarMessage({
            type: "success",
            message: "当前版本是最新版",
          });
        }
        
        if (onNoUpdate) {
          onNoUpdate(result.currentVersion);
        }
        
        // 3秒后自动清除提示
        setTimeout(() => setUpdateMessage(null), 3000);
      }
    } catch (error) {
      // 显示错误提示
      const errorMessage = error instanceof Error ? error.message : '版本检查失败，请稍后重试';
      
      // 检查是否是 429 错误
      if (errorMessage.includes('429 Too Many Requests')) {
        // 显示 429 错误提示
        if (showStatusMessage) {
          setStatusBarMessage({
            type: "error",
            message: "版本检查请求过于频繁，请稍后再试",
          });
        }
        
        // 显示错误对话框
        setUpdateMessage({
          type: 'error',
          message: '版本检查请求过于频繁，请稍后再试'
        });
        
        // 3秒后退出应用
        setTimeout(() => {
          // 使用 Tauri 的退出功能
          import('@tauri-apps/plugin-process').then(({ exit }) => {
            exit(0);
          }).catch(() => {
            // 如果 Tauri API 不可用，使用 window.close
            window.close();
          });
        }, 3000);
      } else {
        // 其他错误处理
        if (showStatusMessage) {
          setUpdateMessage({
            type: 'error',
            message: errorMessage
          });
        }
        
        // 显示错误对话框
        setUpdateDialogOpen(true);
        
        if (onError) {
          onError(errorMessage);
        }
        
        // 不再自动清除错误提示，保持对话框打开状态
        // setTimeout(() => setUpdateMessage(null), 5000);
      }
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  const handleDownloadUpdate = async () => {
    // 标记正在下载更新
    setIsDownloading(true);
    setDownloadError(null);
    setDownloadProgress(null);

    try {
      // 应用内更新：检查 → 下载（带进度）→ 安装 → 重启
      const started = await downloadAndInstallUpdate((p) => setDownloadProgress(p));
      if (started) {
        // downloadAndInstallUpdate 成功后会自动 relaunch，此处不会继续执行
        return;
      }
      // 上游无更新包（latest.json 未产出）：提示后允许转官网
      setDownloadError('应用内更新包暂不可用，可前往官网下载');
    } catch (error) {
      logService.warn('应用内更新失败:', 'VersionChecker', error);
      setDownloadError(
        error instanceof Error ? error.message : '下载安装失败，请重试或前往官网下载',
      );
    } finally {
      setIsDownloading(false);
    }
  };

  /** 失败后回退官网下载 */
  const handleFallbackWebsite = () => {
    if (updateInfo?.updateInfo?.downloadUrl) {
      openUrl(updateInfo.updateInfo.downloadUrl);
    } else {
      openUrl(downloadUrl);
    }
  };

  // 如果有更新对话框需要显示，则始终显示对话框，不返回null
  if (updateDialogOpen) {
    // 如果是错误状态，显示错误对话框
    if (updateMessage && updateMessage.type === 'error' && !updateInfo) {
      return (
        <>
          {/* 错误对话框 */}
          <Dialog open={updateDialogOpen} onOpenChange={(_e, data) => {
            // 阻止用户通过其他方式关闭对话框，必须点击"重试"按钮
            if (!data.open) {
              // 如果用户尝试通过其他方式关闭，重新打开对话框
              setTimeout(() => setUpdateDialogOpen(true), 0);
            } else {
              setUpdateDialogOpen(data.open);
            }
          }}>
            <DialogSurface>
              <DialogBody>
                <DialogTitle>版本检查失败</DialogTitle>
                <DialogContent>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <Text>
                      请检查网络连接后重试
                    </Text>
                    <Text size={300} style={{ color: 'var(--colorNeutralForeground2)', textAlign: 'center' }}>
                      请点击"重试"按钮重新检查版本，或检查网络连接后重试。
                    </Text>
                  </div>
                </DialogContent>
                <DialogActions>
                  <Button 
                    appearance="primary" 
                    onClick={handleCheckUpdate}
                    disabled={isCheckingUpdate}
                  >
                    {isCheckingUpdate ? '检查中...' : '重试'}
                  </Button>
                </DialogActions>
              </DialogBody>
            </DialogSurface>
          </Dialog>
        </>
      );
    }
    
    // 如果是更新状态，显示更新对话框
    return (
      <>
        {/* 更新对话框 */}
        <Dialog open={updateDialogOpen} onOpenChange={(_e, data) => {
        // 如果正在下载更新，允许关闭对话框
        if (isDownloading) {
          setUpdateDialogOpen(data.open);
          return;
        }
        
        // 阻止用户通过其他方式关闭对话框，必须点击"立即更新"按钮
        if (!data.open && updateInfo) {
          // 如果用户尝试通过其他方式关闭，重新打开对话框
          setTimeout(() => setUpdateDialogOpen(true), 0);
        } else {
          setUpdateDialogOpen(data.open);
        }
      }}>
          <DialogSurface style={{ width: '560px', maxWidth: '92vw' }}>
            <DialogBody>
              <DialogTitle>重要更新可用</DialogTitle>
              <DialogContent>
                {updateInfo && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text weight="semibold">当前版本：</Text>
                      <Text>{updateInfo.localVersion}</Text>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text weight="semibold">最新版本：</Text>
                      <Text color="brand">{updateInfo.currentVersion}</Text>
                    </div>
                    <div style={{
                      backgroundColor: 'var(--colorNeutralBackground2)',
                      padding: '12px',
                      borderRadius: 'var(--admt-radius-control)',
                      marginTop: '8px',
                      maxHeight: '220px',
                      overflowY: 'auto',
                    }}>
                      {updateChangelog ? (
                        <ChangelogSections entry={updateChangelog} compact />
                      ) : (
                        <Text size={300} style={{ color: 'var(--colorNeutralForeground2)' }}>
                          {updateInfo.updateInfo?.updateLog || '请在下载页面查看相关内容'}
                        </Text>
                      )}
                    </div>
                    <Text size={300} style={{ color: 'var(--colorNeutralForeground2)', textAlign: 'center' }}>
                      {isDownloading
                        ? '正在下载并安装更新，完成后应用将自动重启。'
                        : downloadError
                          ? '更新未能完成，可重试或前往官网手动下载。'
                          : '此更新包含重要修复和改进，点击"立即更新"后将自动下载安装并重启应用。'}
                    </Text>
                    {downloadError && !isDownloading && (
                      <Text size={200} style={{ color: 'var(--colorStatusDangerForeground1)', textAlign: 'center' }}>
                        {downloadError}
                      </Text>
                    )}
                    {isDownloading && (
                      <div>
                        <ProgressBar
                          value={downloadProgress?.percent != null ? downloadProgress.percent / 100 : undefined}
                          thickness="large"
                        />
                        <Text size={200} style={{ color: 'var(--colorNeutralForeground2)', marginTop: '6px', display: 'block', textAlign: 'center' }}>
                          {downloadProgress?.percent != null
                            ? `已下载 ${downloadProgress.percent}%`
                            : '正在下载...'}
                        </Text>
                      </div>
                    )}
                  </div>
                )}
              </DialogContent>
              <DialogActions>
                {downloadError && !isDownloading && (
                  <Button appearance="secondary" onClick={handleFallbackWebsite}>
                    前往官网下载
                  </Button>
                )}
                <Button
                  appearance="primary"
                  onClick={handleDownloadUpdate}
                  disabled={isDownloading}
                  icon={isDownloading ? undefined : <ArrowUpload24Regular />}
                >
                  {isDownloading ? '更新中...' : downloadError ? '重试' : '立即更新'}
                </Button>
              </DialogActions>
            </DialogBody>
          </DialogSurface>
        </Dialog>
      </>
    );
  }

  // 如果没有更新对话框需要显示，则显示状态消息
  return (
    <>
      {/* 显示更新检查结果信息 */}
      {updateMessage && showStatusMessage && (
        <MessageBar 
          intent={updateMessage.type === 'error' ? 'error' : updateMessage.type === 'success' ? 'success' : 'info'}
          style={{ marginTop: '16px' }}
        >
          <MessageBarBody>
            {updateMessage.type === 'success' && <CheckmarkCircle24Regular style={{ marginRight: '8px' }} />}
            {updateMessage.type === 'error' && <ErrorCircle24Regular style={{ marginRight: '8px' }} />}
            {updateMessage.message}
          </MessageBarBody>
        </MessageBar>
      )}
    </>
  );
};

export default VersionChecker;