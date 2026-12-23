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
  getCompanionHost,
  type CompanionNotification,
} from "../../services/companionService";
import { useAppStore } from "../../stores/appStore";
import { logService } from "../../services/logService";

/** 本地「清空」记录：手机端没有清空接口，已清空的通知按 id 记在本地，轮询不再显示回来 */
const DISMISSED_PREFIX = "admt_companion_dismissed_notify_";
const DISMISSED_MAX = 200;

function dismissedKey(): string {
  return `${DISMISSED_PREFIX}${getCompanionHost() || "default"}`;
}

function loadDismissedIds(): Set<number> {
  try {
    const raw = localStorage.getItem(dismissedKey());
    const arr = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.filter((id): id is number => typeof id === "number" && Number.isFinite(id)));
  } catch {
    return new Set();
  }
}

function saveDismissedIds(ids: Set<number>): void {
  try {
    const arr = Array.from(ids).slice(-DISMISSED_MAX);
    localStorage.setItem(dismissedKey(), JSON.stringify(arr));
  } catch {
    /* 忽略存储失败 */
  }
}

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
  const seededRef = useRef(false);

  const refresh = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    try {
      const list = await listNotifications();
      const currentIds = new Set(list.map((n) => n.id));
      // 已清空 id 只保留手机端仍在列表里的，避免本地记录越积越多
      const dismissed = loadDismissedIds();
      for (const id of Array.from(dismissed)) {
        if (!currentIds.has(id)) dismissed.delete(id);
      }
      saveDismissedIds(dismissed);

      const visible = list.filter((n) => !dismissed.has(n.id));
      const fresh = visible.filter((n) => !seenIds.current.has(n.id));
      if (!seededRef.current) {
        // 首次拉取仅建立基线，不把历史通知全部当成新通知提示
        seededRef.current = true;
      } else if (autoRef.current && fresh.length > 0) {
        setStatusBarMessage({
          type: "info",
          message: t("companion.msg_notify_new", { count: fresh.length }),
        });
      }
      visible.forEach((n) => seenIds.current.add(n.id));
      for (const id of Array.from(seenIds.current)) {
        if (!currentIds.has(id)) seenIds.current.delete(id);
      }
      setItems(visible);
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
              const dismissed = loadDismissedIds();
              items.forEach((n) => dismissed.add(n.id));
              saveDismissedIds(dismissed);
              setItems([]);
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
