import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  makeStyles,
  Text,
  Button,
  Textarea,
  Spinner,
  Switch,
} from "@fluentui/react-components";
import {
  ArrowClockwise20Regular,
  ArrowSync20Regular,
  Copy20Regular,
  Send20Regular,
  History20Regular,
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import {
  getClipboardHistory,
  getClipboardText,
  setClipboardText,
  companionErrorMessage,
  type ClipHistoryEntry,
} from "../../services/companionService";
import { useAppStore } from "../../stores/appStore";
import { logService } from "../../services/logService";

const AUTO_KEY = "admt_companion_clipboard_auto";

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
  actions: {
    display: "flex",
    gap: "8px",
    flexWrap: "wrap",
  },
  historyBox: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    maxHeight: "180px",
    overflowY: "auto",
  },
  historyItem: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "6px 8px",
    borderRadius: "var(--admt-radius-control)",
    cursor: "pointer",
    background: "var(--colorNeutralBackground2)",
    selectors: {
      "&:hover": { background: "var(--colorNeutralBackground3)" },
    },
  },
  historyText: {
    flex: "1",
    fontSize: "12px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  historyMeta: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground3)",
    whiteSpace: "nowrap",
  },
});

interface Props {
  ready: boolean;
}

export const ClipboardSyncTab: React.FC<Props> = ({ ready }) => {
  const { t } = useTranslation();
  const styles = useStyles();
  const setStatusBarMessage = useAppStore((s) => s.setStatusBarMessage);
  const [phoneText, setPhoneText] = useState("");
  const [sendText, setSendText] = useState("");
  const [loading, setLoading] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [history, setHistory] = useState<ClipHistoryEntry[]>([]);
  const [autoSync, setAutoSync] = useState(() => {
    try {
      return localStorage.getItem(AUTO_KEY) === "1";
    } catch {
      return false;
    }
  });
  // 防回环：lastPushed = 我们推给手机的最后文本；lastPhoneText = 手机侧最新文本
  const lastPushedRef = useRef("");
  const lastPhoneTextRef = useRef("");
  const autoSyncRef = useRef(autoSync);
  const readyRef = useRef(ready);
  autoSyncRef.current = autoSync;
  readyRef.current = ready;

  const toggleAuto = useCallback((v: boolean) => {
    setAutoSync(v);
    try {
      localStorage.setItem(AUTO_KEY, v ? "1" : "0");
    } catch {
      /* 忽略存储失败 */
    }
  }, []);

  const pushSilent = useCallback(async (text: string): Promise<boolean> => {
    try {
      await setClipboardText(text);
      lastPushedRef.current = text;
      return true;
    } catch (error) {
      logService.debug("自动同步剪贴板失败", "ClipboardSyncTab", error);
      return false;
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    try {
      const [text, hist] = await Promise.all([
        getClipboardText(),
        getClipboardHistory().catch(() => [] as ClipHistoryEntry[]),
      ]);
      setPhoneText(text);
      setHistory(hist);
      if (text && text !== lastPhoneTextRef.current) {
        lastPhoneTextRef.current = text;
        // 自动模式：手机侧新文本回填电脑剪贴板（事件回环由 lastPhoneTextRef 拦截）
        if (autoSyncRef.current && text !== lastPushedRef.current) {
          try {
            await navigator.clipboard.writeText(text);
          } catch {
            /* 无焦点/权限时忽略 */
          }
        }
      }
    } catch (error) {
      const msg = companionErrorMessage(error);
      logService.debug("读取手机剪贴板失败", "ClipboardSyncTab", error);
      setStatusBarMessage({
        type: "error",
        message:
          msg === "unauthorized"
            ? t("companion.err_unauthorized")
            : t("companion.err_clipboard_read"),
      });
    } finally {
      setLoading(false);
    }
  }, [ready, setStatusBarMessage, t]);

  // 就绪后拉一次，之后轮询
  useEffect(() => {
    if (!ready) return;
    refresh();
    const timer = window.setInterval(refresh, 3000);
    return () => window.clearInterval(timer);
  }, [ready, refresh]);

  // 电脑剪贴板变更 → 自动推送手机（Rust 轮询事件）
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    listen<string>("companion://pc-clipboard-changed", (event) => {
      const text = event.payload;
      if (!autoSyncRef.current || !readyRef.current || !text.trim()) return;
      if (text === lastPushedRef.current || text === lastPhoneTextRef.current) return;
      void pushSilent(text);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    }).catch(() => {
      /* 事件不可用时自动同步降级为手动 */
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [pushSilent]);

  const restoreHistoryItem = useCallback(
    async (item: ClipHistoryEntry) => {
      try {
        await navigator.clipboard.writeText(item.text);
      } catch {
        /* 忽略 */
      }
      const ok = await pushSilent(item.text);
      if (ok) {
        lastPhoneTextRef.current = item.text;
        setPhoneText(item.text);
        setStatusBarMessage({ type: "success", message: t("companion.msg_clipboard_sent") });
      } else {
        setStatusBarMessage({ type: "error", message: t("companion.err_clipboard_write") });
      }
    },
    [pushSilent, setStatusBarMessage, t]
  );

  const pushToPhone = useCallback(async () => {
    if (!ready || !sendText.trim()) return;
    setPushing(true);
    const ok = await pushSilent(sendText);
    if (ok) {
      lastPhoneTextRef.current = sendText;
      setStatusBarMessage({ type: "success", message: t("companion.msg_clipboard_sent") });
      setSendText("");
      refresh();
    } else {
      logService.warn("发送剪贴板失败", "ClipboardSyncTab", "manual push failed");
      setStatusBarMessage({ type: "error", message: t("companion.err_clipboard_write") });
    }
    setPushing(false);
  }, [ready, sendText, refresh, setStatusBarMessage, t, pushSilent]);

  const copyToPc = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(phoneText);
      setStatusBarMessage({ type: "success", message: t("companion.msg_clipboard_copied") });
    } catch (error) {
      logService.warn("复制到系统剪贴板失败", "ClipboardSyncTab", error);
      setStatusBarMessage({ type: "error", message: t("companion.err_clipboard_write") });
    }
  }, [phoneText, setStatusBarMessage, t]);

  return (
    <div className={styles.container}>
      <div className={styles.row}>
        <Text className={styles.label}>{t("companion.clipboard_from_phone")}</Text>
        <Button
          size="small"
          icon={<ArrowClockwise20Regular />}
          disabled={!ready || loading}
          onClick={refresh}
        >
          {t("common.refresh", "刷新")}
        </Button>
      </div>
      <Textarea
        value={phoneText}
        readOnly
        rows={4}
        placeholder={ready ? t("companion.clipboard_waiting") : t("companion.need_connect")}
      />
      <div className={styles.actions}>
        <Button
          icon={<Copy20Regular />}
          disabled={!phoneText}
          onClick={copyToPc}
        >
          {t("companion.clipboard_copy_pc")}
        </Button>
        {loading && <Spinner size="tiny" />}
      </div>

      <Text className={styles.label}>{t("companion.clipboard_to_phone")}</Text>
      <Textarea
        value={sendText}
        rows={4}
        placeholder={t("companion.clipboard_input_hint")}
        onChange={(_, data) => setSendText(data.value)}
      />
      <div className={styles.actions}>
        <Button
          appearance="primary"
          icon={<Send20Regular />}
          disabled={!ready || pushing || !sendText.trim()}
          onClick={pushToPhone}
        >
          {t("companion.clipboard_send")}
        </Button>
        <Button
          icon={<ArrowSync20Regular />}
          disabled={!ready}
          onClick={refresh}
        >
          {t("companion.clipboard_sync_now")}
        </Button>
      </div>
      <Text className={styles.hint}>{t("companion.clipboard_hint")}</Text>

      <div className={styles.row}>
        <Switch
          checked={autoSync}
          onChange={(_, data) => toggleAuto(data.checked)}
          label={t("companion.clipboard_auto", "电脑剪贴板自动同步")}
        />
      </div>
      <Text className={styles.hint}>{t("companion.clipboard_auto_hint")}</Text>

      {history.length > 0 && (
        <>
          <div className={styles.row}>
            <History20Regular />
            <Text className={styles.label}>
              {t("companion.clipboard_history")} ({history.length})
            </Text>
          </div>
          <div className={styles.historyBox}>
            {history.slice(0, 20).map((item, idx) => (
              <div
                key={`${item.id}_${idx}`}
                className={styles.historyItem}
                title={item.text}
                onClick={() => void restoreHistoryItem(item)}
              >
                <span className={styles.historyText}>{item.text}</span>
                <span className={styles.historyMeta}>
                  {item.source} · {item.time}
                </span>
              </div>
            ))}
          </div>
          <Text className={styles.hint}>{t("companion.clipboard_history_hint")}</Text>
        </>
      )}
    </div>
  );
};

export default ClipboardSyncTab;
