import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  makeStyles,
  Text,
  Button,
  Spinner,
  Table,
  TableHeader,
  TableRow,
  TableHeaderCell,
  TableBody,
  TableCell,
  TableCellLayout,
} from "@fluentui/react-components";
import {
  ArrowClockwise20Regular,
  ArrowDownload20Regular,
  ArrowUpload20Regular,
} from "@fluentui/react-icons";
import { open as openDialog, confirm as confirmDialog } from "@tauri-apps/plugin-dialog";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { useTranslation } from "react-i18next";
import {
  listSharedFiles,
  downloadSharedFile,
  listPendingPushes,
  acceptPushFile,
  rejectPush,
  companionErrorMessage,
  appendTransferHistory,
  clearTransferHistory,
  getTransferHistory,
  type CompanionSharedFile,
  type TransferHistoryEntry,
} from "../../services/companionService";
import { useAppStore } from "../../stores/appStore";
import { logService } from "../../services/logService";
import { useCompanionTransfer, type TransferItem } from "../../stores/companionTransferStore";

const useStyles = makeStyles({
  container: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  row: {
    display: "flex",
    gap: "8px",
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  label: {
    fontSize: "13px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground1)",
  },
  hint: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
    lineHeight: 1.5,
  },
  empty: {
    padding: "24px",
    textAlign: "center",
    color: "var(--colorNeutralForeground3)",
    fontSize: "13px",
  },
  queue: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    padding: "10px 12px",
    borderRadius: "var(--admt-radius-card)",
    background: "var(--colorNeutralBackground2)",
    border: "1px solid var(--colorNeutralStroke2)",
  },
  queueItem: {
    display: "flex",
    flexDirection: "column",
    gap: "3px",
  },
  queueTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "8px",
  },
  queueName: {
    fontSize: "13px",
    fontWeight: 600,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  queueStatus: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
    flexShrink: 0,
  },
  barTrack: {
    height: "6px",
    borderRadius: "var(--admt-radius-fine)",
    background: "var(--colorNeutralStroke2)",
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    background: "var(--colorBrandBackground)",
    transition: "width 0.2s ease",
  },
  queueMeta: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "8px",
  },
});

const fmtSize = (n: number): string => {
  if (!n || n <= 0) return "";
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let i = -1;
  do {
    n /= 1024;
    i += 1;
  } while (n >= 1024 && i < units.length - 1);
  return `${n.toFixed(1)} ${units[i]}`;
};

const statusLabel = (it: TransferItem): string =>
  it.status === "zipping"
    ? "压缩中…"
    : it.status === "uploading"
    ? "传输中…"
    : it.status === "queued"
    ? "等待中"
    : it.status === "done"
    ? "已完成"
    : "失败";

const queuePct = (it: TransferItem): string => {
  if (it.status === "done") return "100%";
  if (it.total > 0) {
    const pct = Math.min(100, Math.round((it.sent / it.total) * 100));
    // 上传刚开始回调 sent=0 时保留 6% 起步值，避免进度条从 6% 回退到 0%
    return `${it.status === "uploading" ? Math.max(6, pct) : pct}%`;
  }
  if (it.status === "zipping" || it.status === "uploading") return "6%";
  return "0%";
};

interface Props {
  ready: boolean;
}

export const FileTransferTab: React.FC<Props> = ({ ready }) => {
  const { t } = useTranslation();
  const styles = useStyles();
  const setStatusBarMessage = useAppStore((s) => s.setStatusBarMessage);
  const [files, setFiles] = useState<CompanionSharedFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const items = useCompanionTransfer((s) => s.items);
  const enqueuePaths = useCompanionTransfer((s) => s.enqueuePaths);
  const retryItem = useCompanionTransfer((s) => s.retry);
  const removeItem = useCompanionTransfer((s) => s.remove);
  const clearFinished = useCompanionTransfer((s) => s.clearFinished);
  const [history, setHistory] = useState<TransferHistoryEntry[]>(() => getTransferHistory());
  const refreshHistory = useCallback(() => setHistory(getTransferHistory()), []);

  // 系统通知权限（接收手机文件后弹通知）
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let granted = await isPermissionGranted();
        if (!granted) granted = (await requestPermission()) === "granted";
        if (!granted && !cancelled) {
          logService.debug("系统通知权限被拒绝", "FileTransferTab");
        }
      } catch {
        /* 通知不可用时忽略 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    try {
      const list = await listSharedFiles();
      setFiles(list);
    } catch (error) {
      logService.debug("获取手机共享文件失败", "FileTransferTab", error);
      const msg = companionErrorMessage(error);
      setStatusBarMessage({
        type: "error",
        message:
          msg === "unauthorized"
            ? t("companion.err_unauthorized")
            : t("companion.err_files_list"),
      });
    } finally {
      setLoading(false);
    }
  }, [ready, setStatusBarMessage, t]);

  useEffect(() => {
    if (!ready) return;
    refresh();
    const timer = window.setInterval(refresh, 5000);
    return () => window.clearInterval(timer);
  }, [ready, refresh]);

  // 手机推送到电脑：轮询待确认列表，逐条弹原生确认框，用户选择后才下载/回执
  const seenPushes = useRef<Set<string>>(new Set());
  const pushQueue = useRef<CompanionSharedFile[]>([]);
  const processing = useRef(false);

  const processPushQueue = useCallback(async () => {
    if (processing.current) return;
    processing.current = true;
    try {
      while (pushQueue.current.length > 0) {
        const offer = pushQueue.current.shift();
        if (!offer) break;
        const message = `手机想要发送文件给你：\n${offer.name}（${offer.size}）\n\n点「确定」接收并保存，点「取消」拒收。`;
        let accept = false;
        try {
          accept = await confirmDialog(message, {
            title: "文件快传 · 接收确认",
          });
        } catch {
          accept = false;
        }
        try {
          if (accept) {
            const dest = await acceptPushFile(offer.id, offer.name);
            setStatusBarMessage({ type: "success", message: `已接收并保存到 ${dest}` });
            appendTransferHistory({ name: offer.name, sizeStr: offer.size, direction: "recv", status: "done" });
            refreshHistory();
            try {
              sendNotification({
                title: "文件快传 · 已接收",
                body: `${offer.name} 已保存到 文档/ADMT/companion`,
              });
            } catch {
              /* 忽略通知失败 */
            }
            refresh();
          } else {
            await rejectPush(offer.id);
            appendTransferHistory({ name: offer.name, sizeStr: offer.size, direction: "recv", status: "rejected" });
            refreshHistory();
          }
        } catch (error) {
          logService.warn("处理推送失败", "FileTransferTab", error);
          setStatusBarMessage({ type: "error", message: "接收失败" });
          appendTransferHistory({
            name: offer.name,
            sizeStr: offer.size,
            direction: "recv",
            status: `failed:${error instanceof Error ? error.message : String(error)}`,
          });
          refreshHistory();
        }
      }
    } finally {
      processing.current = false;
    }
  }, [refresh, refreshHistory, setStatusBarMessage]);

  const pollPushes = useCallback(async () => {
    if (!ready) return;
    try {
      const list = await listPendingPushes();
      for (const offer of list) {
        if (!seenPushes.current.has(offer.id)) {
          seenPushes.current.add(offer.id);
          pushQueue.current.push(offer);
        }
      }
      if (pushQueue.current.length > 0) void processPushQueue();
    } catch (error) {
      logService.debug("轮询推送失败", "FileTransferTab", error);
    }
  }, [ready, processPushQueue]);

  useEffect(() => {
    if (!ready) return;
    pollPushes();
    const timer = window.setInterval(pollPushes, 5000);
    return () => window.clearInterval(timer);
  }, [ready, pollPushes]);

  const download = useCallback(
    async (file: CompanionSharedFile) => {
      setBusyId(file.id);
      try {
        const dest = await downloadSharedFile(file.id, file.name);
        setStatusBarMessage({
          type: "success",
          message: t("companion.msg_file_downloaded", { name: file.name, path: dest }),
        });
        appendTransferHistory({ name: file.name, sizeStr: file.size, direction: "recv", status: "done" });
        refreshHistory();
      } catch (error) {
        logService.warn("下载手机文件失败", "FileTransferTab", error);
        setStatusBarMessage({ type: "error", message: t("companion.err_file_download") });
      } finally {
        setBusyId(null);
      }
    },
    [setStatusBarMessage, t, refreshHistory]
  );

  const upload = useCallback(async () => {
    const picked = await openDialog({
      multiple: true,
      title: t("companion.file_pick_title"),
    });
    if (!picked) return;
    const paths = Array.isArray(picked) ? picked : [picked];
    enqueuePaths(paths);
  }, [enqueuePaths, t]);

  // 队列出现完成项时刷新手机共享文件列表与传输历史，并发系统通知
  const doneCount = items.filter((i) => i.status === "done").length;
  const prevDoneRef = useRef(0);
  useEffect(() => {
    if (doneCount > prevDoneRef.current) {
      const lastDone = items.filter((i) => i.status === "done").slice(-1)[0];
      if (lastDone) {
        try {
          sendNotification({ title: "文件快传 · 已传到手机", body: lastDone.name });
        } catch {
          /* 忽略通知失败 */
        }
      }
      refresh();
      refreshHistory();
    }
    if (doneCount < prevDoneRef.current) refreshHistory(); // 移除/清除后也同步
    prevDoneRef.current = doneCount;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doneCount]);

  // 队列出现失败项时同步历史（store 已记录失败原因）
  const errorCount = items.filter((i) => i.status === "error").length;
  useEffect(() => {
    refreshHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errorCount]);

  return (
    <div className={styles.container}>
      <div className={styles.row}>
        <Text className={styles.label}>{t("companion.files_from_phone")}</Text>
        <div style={{ display: "flex", gap: 8 }}>
          <Button
            size="small"
            icon={<ArrowClockwise20Regular />}
            disabled={!ready || loading}
            onClick={refresh}
          >
            {t("common.refresh", "刷新")}
          </Button>
          <Button
            size="small"
            appearance="primary"
            icon={<ArrowUpload20Regular />}
            disabled={!ready}
            onClick={upload}
          >
            {t("companion.files_upload")}
          </Button>
        </div>
      </div>

      {items.length > 0 && (
        <div className={styles.queue}>
          <div className={styles.row}>
            <Text className={styles.label}>
              传输队列（{items.filter((i) => i.status === "done").length}/{items.length}）
            </Text>
            <Button size="small" appearance="subtle" onClick={clearFinished}>
              {t("companion.queue_clear", "清除已完成")}
            </Button>
          </div>
          {items.map((it) => (
            <div key={it.id} className={styles.queueItem}>
              <div className={styles.queueTop}>
                <Text className={styles.queueName} title={it.sourcePath}>
                  {it.name}
                </Text>
                <Text className={styles.queueStatus}>{statusLabel(it)}</Text>
              </div>
              <div className={styles.barTrack}>
                <div className={styles.barFill} style={{ width: queuePct(it) }} />
              </div>
              <div className={styles.queueMeta}>
                <Text className={styles.hint}>
                  {it.total > 0
                    ? `${fmtSize(it.sent)} / ${fmtSize(it.total)}`
                    : it.error || "准备中…"}
                </Text>
                <div style={{ display: "flex", gap: 6 }}>
                  {it.status === "error" && (
                    <Button size="small" onClick={() => retryItem(it.id)}>
                      {t("companion.queue_retry", "重试")}
                    </Button>
                  )}
                  {(it.status === "done" || it.status === "error") && (
                    <Button size="small" appearance="subtle" onClick={() => removeItem(it.id)}>
                      {t("companion.queue_remove", "移除")}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {loading && files.length === 0 ? (
        <div className={styles.empty}>
          <Spinner label={t("common.loading", "加载中...")} />
        </div>
      ) : files.length === 0 ? (
        <div className={styles.empty}>
          {ready ? t("companion.files_empty") : t("companion.need_connect")}
        </div>
      ) : (
        <Table aria-label={t("companion.files_from_phone")}>
          <TableHeader>
            <TableRow>
              <TableHeaderCell>{t("companion.files_name")}</TableHeaderCell>
              <TableHeaderCell>{t("companion.files_size")}</TableHeaderCell>
              <TableHeaderCell>{t("companion.files_action")}</TableHeaderCell>
            </TableRow>
          </TableHeader>
          <TableBody>
            {files.map((file) => (
              <TableRow key={file.id}>
                <TableCell>
                  <TableCellLayout truncate title={file.name}>
                    {file.name}
                  </TableCellLayout>
                </TableCell>
                <TableCell>{file.size}</TableCell>
                <TableCell>
                  <Button
                    size="small"
                    icon={<ArrowDownload20Regular />}
                    disabled={busyId !== null}
                    onClick={() => download(file)}
                  >
                    {busyId === file.id ? <Spinner size="tiny" /> : t("companion.files_download")}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {history.length > 0 && (
        <div className={styles.queue}>
          <div className={styles.row}>
            <Text className={styles.label}>{t("companion.history_title")} ({history.length})</Text>
            <Button
              size="small"
              appearance="subtle"
              onClick={() => {
                clearTransferHistory();
                refreshHistory();
              }}
            >
              {t("companion.history_clear")}
            </Button>
          </div>
          {history.slice(0, 8).map((h) => (
            <div key={h.id} className={styles.queueTop}>
              <Text className={styles.queueName} title={h.name}>
                {h.direction === "send" ? "↑" : "↓"} {h.name}
              </Text>
              <Text className={styles.queueStatus}>
                {h.sizeStr && h.sizeStr !== "-" ? `${h.sizeStr} · ` : ""}
                {h.status.startsWith("failed")
                  ? t("companion.history_status_failed")
                  : h.status === "rejected"
                  ? t("companion.history_status_rejected")
                  : h.status === "done"
                  ? h.direction === "send"
                    ? t("companion.history_status_sent")
                    : t("companion.history_status_received")
                  : h.status}
                {` · ${h.time}`}
              </Text>
            </div>
          ))}
        </div>
      )}
      <Text className={styles.hint}>{t("companion.files_hint")}</Text>
    </div>
  );
};

export default FileTransferTab;
