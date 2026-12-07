import React, { useCallback, useEffect, useState } from "react";
import {
  makeStyles,
  Text,
  Button,
  Input,
  Spinner,
  Badge,
  TabList,
  Tab,
  SelectTabEvent,
  SelectTabData,
} from "@fluentui/react-components";
import {
  ArrowClockwise24Regular,
  PhoneDesktop24Regular,
  Link24Regular,
  ClipboardLink24Regular,
  ArrowUpload24Regular,
  AlertOn24Regular,
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import { useDeviceStore } from "../../stores/deviceStore";
import { useAppStore } from "../../stores/appStore";
import {
  COMPANION_PACKAGE,
  COMPANION_SERVICES,
  type CompanionServiceId,
  isCompanionInstalled,
  launchCompanionTool,
  prepareCompanionConnection,
  bindWithPin,
  verifyPinFallback,
  probeCompanionService,
  setCompanionDevice,
  clearToken,
  loadToken,
  removeCompanionForwards,
} from "../../services/companionService";
import { logService } from "../../services/logService";
import ClipboardSyncTab from "./ClipboardSyncTab";
import FileTransferTab from "./FileTransferTab";
import NotificationBridgeTab from "./NotificationBridgeTab";

const useStyles = makeStyles({
  container: {
    display: "flex",
    flexDirection: "column",
    height: "100%",
    width: "100%",
    boxSizing: "border-box",
    gap: "12px",
    overflow: "hidden",
  },
  headerRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "12px",
    flexShrink: 0,
  },
  titleArea: {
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
  subtitle: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
  },
  card: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    padding: "14px 16px",
    backgroundColor: "var(--colorNeutralBackground2)",
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    flexShrink: 0,
  },
  cardTitle: {
    fontSize: "13px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground1)",
  },
  row: {
    display: "flex",
    gap: "8px",
    alignItems: "center",
    flexWrap: "wrap",
  },
  statusGrid: {
    display: "flex",
    gap: "8px",
    flexWrap: "wrap",
  },
  statusChip: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    padding: "4px 10px",
    borderRadius: "var(--admt-radius-pill)",
    border: "1px solid var(--colorNeutralStroke2)",
    fontSize: "12px",
    color: "var(--colorNeutralForeground2)",
    backgroundColor: "var(--colorNeutralBackground1)",
    cursor: "pointer",
    userSelect: "none",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
    },
  },
  hint: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
    lineHeight: 1.5,
  },
  content: {
    flex: 1,
    overflowY: "auto",
    minHeight: 0,
    padding: "4px 2px",
  },
  empty: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    height: "100%",
    gap: "10px",
    color: "var(--colorNeutralForeground3)",
    fontSize: "13px",
    textAlign: "center",
    padding: "24px",
  },
  pinInput: {
    maxWidth: "160px",
  },
});

type TabValue = "clipboard" | "files" | "notify";

export const CompanionPanel: React.FC = () => {
  const { t } = useTranslation();
  const styles = useStyles();
  const selectedDevice = useDeviceStore((s) => s.selectedDevice);
  const setStatusBarMessage = useAppStore((s) => s.setStatusBarMessage);
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [pin, setPin] = useState("");
  const [binding, setBinding] = useState(false);
  const [serviceReady, setServiceReady] = useState<Record<CompanionServiceId, boolean>>({
    clipboard: false,
    files: false,
    notify: false,
  });
  const [bound, setBound] = useState(false);
  const [tab, setTab] = useState<TabValue>("clipboard");

  const serial = selectedDevice?.serial;

  const refreshStatus = useCallback(async () => {
    if (!serial) {
      setInstalled(null);
      setServiceReady({ clipboard: false, files: false, notify: false });
      setBound(false);
      return;
    }
    setChecking(true);
    try {
      setCompanionDevice(serial);
      const status = await prepareCompanionConnection(serial);
      setInstalled(status.installed);
      setServiceReady(status.services);
      const anyToken = (["clipboard", "files", "notify"] as CompanionServiceId[]).some(
        (id) => loadToken(serial, id)
      );
      setBound(anyToken);
    } catch (error) {
      logService.warn("刷新互联状态失败", "CompanionPanel", error);
    } finally {
      setChecking(false);
    }
  }, [serial]);

  useEffect(() => {
    refreshStatus();
    return () => {
      if (serial) {
        removeCompanionForwards(serial).catch(() => undefined);
      }
    };
  }, [serial, refreshStatus]);

  const handleBind = useCallback(async () => {
    if (!serial || pin.trim().length < 4) return;
    setBinding(true);
    try {
      // 任一服务绑通即可，token 各服务独立但 PIN 相同，统一绑三份
      let ok = false;
      let lastError = "";
      for (const id of ["clipboard", "files", "notify"] as CompanionServiceId[]) {
        if (!serviceReady[id]) continue;
        let result = await bindWithPin(id, serial, pin);
        if (!result.success) {
          result = await verifyPinFallback(id, serial, pin);
        }
        if (result.success) {
          ok = true;
        } else {
          lastError = result.message || "";
        }
      }
      if (ok) {
        setBound(true);
        setStatusBarMessage({ type: "success", message: t("companion.msg_bind_success") });
        setPin("");
        refreshStatus();
      } else {
        setStatusBarMessage({
          type: "error",
          message:
            lastError === "network_error"
              ? t("companion.err_network")
              : t("companion.err_bind_failed"),
        });
      }
    } catch (error) {
      logService.warn("互联绑定失败", "CompanionPanel", error);
      setStatusBarMessage({ type: "error", message: t("companion.err_bind_failed") });
    } finally {
      setBinding(false);
    }
  }, [serial, pin, serviceReady, refreshStatus, setStatusBarMessage, t]);

  const handleLaunch = useCallback(
    async (id: CompanionServiceId) => {
      if (!serial) return;
      const ok = await launchCompanionTool(serial, id);
      if (ok) {
        setStatusBarMessage({
          type: "info",
          message: t("companion.msg_tool_launched"),
        });
        // 给手机端一点启动时间，再探测
        window.setTimeout(() => {
          probeCompanionService(id).then((up) => {
            setServiceReady((prev) => ({ ...prev, [id]: up }));
          });
        }, 1500);
      } else {
        setStatusBarMessage({ type: "error", message: t("companion.err_launch_failed") });
      }
    },
    [serial, setStatusBarMessage, t]
  );

  const handleResetBind = useCallback(() => {
    if (!serial) return;
    (["clipboard", "files", "notify"] as CompanionServiceId[]).forEach((id) =>
      clearToken(serial, id)
    );
    setBound(false);
    setStatusBarMessage({ type: "info", message: t("companion.msg_bind_reset") });
  }, [serial, setStatusBarMessage, t]);

  const onTabSelect = useCallback((_e: SelectTabEvent, data: SelectTabData) => {
    if (data.value) setTab(data.value as TabValue);
  }, []);

  const anyServiceReady = serviceReady.clipboard || serviceReady.files || serviceReady.notify;
  const activeReady = serviceReady[tab] && bound;

  if (!serial) {
    return (
      <div className={styles.container}>
        <div className={styles.empty}>
          <PhoneDesktop24Regular style={{ fontSize: 40, opacity: 0.5 }} />
          <Text>{t("companion.no_device")}</Text>
          <Text className={styles.hint}>{t("companion.no_device_hint")}</Text>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.headerRow}>
        <div className={styles.titleArea}>
          <PhoneDesktop24Regular style={{ fontSize: 24, color: "var(--colorBrandForeground1)" }} />
          <div>
            <Text className={styles.title}>{t("companion.title")}</Text>
            <div>
              <Text className={styles.subtitle}>{t("companion.subtitle")}</Text>
            </div>
          </div>
        </div>
        <Button
          icon={<ArrowClockwise24Regular />}
          disabled={checking}
          onClick={refreshStatus}
        >
          {checking ? <Spinner size="tiny" /> : t("companion.refresh_status")}
        </Button>
      </div>

      {/* 连接中心 */}
      <div className={styles.card}>
        <Text className={styles.cardTitle}>{t("companion.connection_center")}</Text>

        {installed === false ? (
          <>
            <Text className={styles.hint}>
              {t("companion.not_installed", { pkg: COMPANION_PACKAGE })}
            </Text>
            <div className={styles.row}>
              <Button onClick={refreshStatus}>{t("companion.recheck")}</Button>
            </div>
          </>
        ) : (
          <>
            <div className={styles.statusGrid}>
              <Badge appearance="filled" color={installed ? "success" : "informative"}>
                {installed ? t("companion.app_installed") : t("companion.app_checking")}
              </Badge>
              <Badge appearance="filled" color={bound ? "success" : "warning"}>
                {bound ? t("companion.bound") : t("companion.not_bound")}
              </Badge>
              {(["clipboard", "files", "notify"] as CompanionServiceId[]).map((id) => (
                <span
                  key={id}
                  className={styles.statusChip}
                  title={t("companion.click_to_launch")}
                  onClick={() => handleLaunch(id)}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: "50%",
                      backgroundColor: serviceReady[id]
                        ? "var(--colorPaletteGreenForeground1)"
                        : "var(--colorNeutralForeground4)",
                    }}
                  />
                  {t(`companion.services.${COMPANION_SERVICES[id].labelKey}`)}
                  {serviceReady[id] ? "" : ` · ${t("companion.service_off")}`}
                </span>
              ))}
            </div>

            <div className={styles.row}>
              <Input
                className={styles.pinInput}
                value={pin}
                maxLength={6}
                placeholder={t("companion.pin_placeholder")}
                onChange={(_, data) => setPin(data.value.replace(/\D/g, ""))}
              />
              <Button
                appearance="primary"
                icon={<Link24Regular />}
                disabled={pin.trim().length !== 6 || binding || !anyServiceReady}
                onClick={handleBind}
              >
                {binding ? <Spinner size="tiny" /> : t("companion.bind")}
              </Button>
              {bound && (
                <Button onClick={handleResetBind}>{t("companion.unbind")}</Button>
              )}
            </div>
            <Text className={styles.hint}>{t("companion.bind_hint")}</Text>
          </>
        )}
      </div>

      {/* 能力区 */}
      <div className={styles.row} style={{ flexShrink: 0 }}>
        <TabList selectedValue={tab} onTabSelect={onTabSelect}>
          <Tab icon={<ClipboardLink24Regular />} value="clipboard">
            {t("companion.services.clipboard")}
          </Tab>
          <Tab icon={<ArrowUpload24Regular />} value="files">
            {t("companion.services.files")}
          </Tab>
          <Tab icon={<AlertOn24Regular />} value="notify">
            {t("companion.services.notify")}
          </Tab>
        </TabList>
      </div>

      <div className={styles.content}>
        {tab === "clipboard" && <ClipboardSyncTab ready={activeReady} />}
        {tab === "files" && <FileTransferTab ready={activeReady} />}
        {tab === "notify" && <NotificationBridgeTab ready={activeReady} />}
      </div>
    </div>
  );
};

export default CompanionPanel;
