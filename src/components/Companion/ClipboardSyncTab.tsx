import React, { useCallback, useEffect, useState } from "react";
import {
  makeStyles,
  Text,
  Button,
  Textarea,
  Spinner,
} from "@fluentui/react-components";
import {
  ArrowClockwise20Regular,
  ArrowSync20Regular,
  Copy20Regular,
  Send20Regular,
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import {
  getClipboardText,
  setClipboardText,
  companionErrorMessage,
} from "../../services/companionService";
import { useAppStore } from "../../stores/appStore";
import { logService } from "../../services/logService";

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

  const refresh = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    try {
      const text = await getClipboardText();
      setPhoneText(text);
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

  const pushToPhone = useCallback(async () => {
    if (!ready || !sendText.trim()) return;
    setPushing(true);
    try {
      await setClipboardText(sendText);
      setStatusBarMessage({ type: "success", message: t("companion.msg_clipboard_sent") });
      setSendText("");
      refresh();
    } catch (error) {
      logService.warn("发送剪贴板失败", "ClipboardSyncTab", error);
      setStatusBarMessage({ type: "error", message: t("companion.err_clipboard_write") });
    } finally {
      setPushing(false);
    }
  }, [ready, sendText, refresh, setStatusBarMessage, t]);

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
    </div>
  );
};

export default ClipboardSyncTab;
