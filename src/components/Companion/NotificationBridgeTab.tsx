import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  makeStyles,
  Text,
  Button,
  Spinner,
  Badge,
  Card,
} from "@fluentui/react-components";
import { ArrowClockwise20Regular, Delete20Regular } from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import {
  listNotifications,
  companionErrorMessage,
  type CompanionNotification,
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
  list: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    maxHeight: "420px",
    overflowY: "auto",
  },
  item: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    padding: "10px 12px",
    backgroundColor: "var(--colorNeutralBackground2)",
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
  },
  itemHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "8px",
  },
  itemTitle: {
    fontSize: "13px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground1)",
  },
  itemTime: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground3)",
    flexShrink: 0,
  },
  itemContent: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground2)",
    lineHeight: 1.5,
    wordBreak: "break-word",
    whiteSpace: "pre-wrap",
  },
  empty: {
    padding: "24px",
    textAlign: "center",
    color: "var(--colorNeutralForeground3)",
    fontSize: "13px",
  },
});

interface Props {
  ready: boolean;
}

export const NotificationBridgeTab: React.FC<Props> = ({ ready }) => {
  const { t } = useTranslation();
  const styles = useStyles();
  const setStatusBarMessage = useAppStore((s) => s.setStatusBarMessage);
  const [items, setItems] = useState<CompanionNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [auto, setAuto] = useState(true);
  const seenIds = useRef<Set<number>>(new Set());
  const autoRef = useRef(true);

  const refresh = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    try {
      const list = await listNotifications();
      setItems(list);
      // 新通知提示
      if (autoRef.current && list.length > 0) {
        const fresh = list.filter((n) => !seenIds.current.has(n.id));
        if (fresh.length > 0 && seenIds.current.size > 0) {
          setStatusBarMessage({
            type: "info",
            message: t("companion.msg_notify_new", { count: fresh.length }),
          });
        }
        fresh.forEach((n) => seenIds.current.add(n.id));
        if (seenIds.current.size === 0) {
          list.forEach((n) => seenIds.current.add(n.id));
        }
      }
    } catch (error) {
      logService.debug("拉取手机通知失败", "NotificationBridgeTab", error);
      const msg = companionErrorMessage(error);
      setStatusBarMessage({
        type: "error",
        message:
          msg === "unauthorized"
            ? t("companion.err_unauthorized")
            : t("companion.err_notify_list"),
      });
    } finally {
      setLoading(false);
    }
  }, [ready, setStatusBarMessage, t]);

  useEffect(() => {
    if (!ready) return;
    refresh();
    const timer = window.setInterval(() => {
      if (autoRef.current) refresh();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [ready, refresh]);

  const toggleAuto = useCallback(() => {
    setAuto((prev) => {
      autoRef.current = !prev;
      return !prev;
    });
  }, []);

  return (
    <div className={styles.container}>
      <div className={styles.row}>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <Text className={styles.label}>{t("companion.notify_title")}</Text>
          <Badge appearance="filled" color="informative">
            {items.length}
          </Badge>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Button size="small" onClick={toggleAuto}>
            {auto ? t("companion.notify_pause") : t("companion.notify_resume")}
          </Button>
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
            icon={<Delete20Regular />}
            disabled={items.length === 0}
            onClick={() => {
              setItems([]);
              seenIds.current = new Set();
            }}
          >
            {t("companion.notify_clear")}
          </Button>
        </div>
      </div>

      {!ready ? (
        <div className={styles.empty}>{t("companion.need_connect")}</div>
      ) : loading && items.length === 0 ? (
        <div className={styles.empty}>
          <Spinner label={t("common.loading", "加载中...")} />
        </div>
      ) : items.length === 0 ? (
        <div className={styles.empty}>{t("companion.notify_empty")}</div>
      ) : (
        <div className={styles.list}>
          {items
            .slice()
            .reverse()
            .map((item) => (
              <Card key={item.id} className={styles.item}>
                <div className={styles.itemHeader}>
                  <Text className={styles.itemTitle}>{item.title || t("companion.notify_untitled")}</Text>
                  <Text className={styles.itemTime}>{item.time}</Text>
                </div>
                <Text className={styles.itemContent}>{item.content}</Text>
              </Card>
            ))}
        </div>
      )}
      <Text className={styles.hint}>{t("companion.notify_hint")}</Text>
    </div>
  );
};

export default NotificationBridgeTab;
