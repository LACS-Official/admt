import React, { useCallback, useEffect, useState } from "react";
import {
  makeStyles,
  mergeClasses,
  shorthands,
  Text,
  Button,
  Input,
  Spinner,
  Badge,
} from "@fluentui/react-components";
import {
  ArrowClockwise24Regular,
  ArrowLeft24Regular,
  ClipboardLink24Regular,
  ArrowUpload24Regular,
  AlertOn24Regular,
  Dismiss24Regular,
  Link24Regular,
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  COMPANION_SERVICES,
  type CompanionServiceId,
  type DiscoveredDevice,
  discoverCompanionDevices,
  probeHostServices,
  setCompanionHost,
  getCompanionHost,
  bindWithPin,
  clearAllTokens,
  loadToken,
} from "../../services/companionService";
import { useAppStore } from "../../stores/appStore";
import { logService } from "../../services/logService";
import ClipboardSyncTab from "./ClipboardSyncTab";
import FileTransferTab from "./FileTransferTab";
import NotificationBridgeTab from "./NotificationBridgeTab";

type HomeView = "home" | "clipboard" | "files" | "notify";

const useStyles = makeStyles({
  container: {
    display: "flex",
    flexDirection: "column",
    height: "100vh",
    backgroundColor: "var(--colorNeutralBackground3)",
    overflow: "hidden",
  },
  titleBar: {
    height: "42px",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "0 8px 0 16px",
    backgroundColor: "var(--colorNeutralBackground3)",
    userSelect: "none",
    cursor: "default",
    flexShrink: 0,
  },
  title: {
    fontSize: "13px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground1)",
  },
  closeButton: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "32px",
    height: "32px",
    borderRadius: "var(--admt-radius-control)",
    cursor: "pointer",
    color: "var(--colorNeutralForeground2)",
    border: "none",
    backgroundColor: "transparent",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
    },
  },
  scroll: {
    flex: 1,
    overflowY: "auto",
    padding: "0 14px 18px",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  card: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    padding: "14px 16px",
    backgroundColor: "var(--colorNeutralBackground1)",
    borderRadius: "var(--admt-radius-card)",
    boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
    flexShrink: 0,
  },
  cardHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "8px",
  },
  cardTitle: {
    fontSize: "13px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground1)",
  },
  cardStatus: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    maxWidth: "220px",
    textAlign: "right",
  },
  row: {
    display: "flex",
    gap: "8px",
    alignItems: "center",
    flexWrap: "wrap",
  },
  deviceItem: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    padding: "10px 12px",
    borderRadius: "var(--admt-radius-control)",
    border: "1px solid var(--colorNeutralStroke2)",
    cursor: "pointer",
    backgroundColor: "var(--colorNeutralBackground1)",
    transition: "all 0.15s ease",
    "&:hover": {
      ...shorthands.borderColor("var(--colorBrandStroke1)"),
      backgroundColor: "var(--colorBrandBackground2)",
    },
  },
  deviceSelected: {
    ...shorthands.borderColor("var(--colorBrandStroke1)"),
    backgroundColor: "var(--colorBrandBackground2)",
  },
  deviceIp: {
    fontSize: "13px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground1)",
    fontFamily: "monospace",
  },
  chipRow: {
    display: "flex",
    gap: "6px",
    flexWrap: "wrap",
  },
  chip: {
    fontSize: "11px",
    padding: "2px 8px",
    borderRadius: "var(--admt-radius-pill)",
    border: "1px solid var(--colorNeutralStroke2)",
    color: "var(--colorNeutralForeground2)",
    backgroundColor: "var(--colorNeutralBackground1)",
  },
  chipOk: {
    color: "var(--colorPaletteGreenForeground1)",
    ...shorthands.borderColor("var(--colorPaletteGreenForeground2)"),
    backgroundColor: "var(--colorPaletteGreenBackground1)",
  },
  hint: {
    fontSize: "11px",
    lineHeight: "1.6",
    color: "var(--colorNeutralForeground3)",
    whiteSpace: "pre-wrap",
  },
  brandCard: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "8px",
    padding: "22px 16px",
    backgroundColor: "var(--colorNeutralBackground1)",
    borderRadius: "var(--admt-radius-card)",
    boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
    flexShrink: 0,
    cursor: "pointer",
    border: "none",
    width: "100%",
    boxSizing: "border-box",
    transition: "transform 0.15s ease",
    "&:hover": {
      transform: "translateY(-1px)",
    },
  },
  dotsRow: {
    display: "flex",
    gap: "6px",
    alignItems: "center",
  },
  dot: {
    width: "10px",
    height: "10px",
    borderRadius: "50%",
  },
  brandTitle: {
    fontSize: "17px",
    fontWeight: 700,
    color: "var(--colorNeutralForeground1)",
    letterSpacing: "-0.01em",
  },
  brandSubtitle: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground3)",
  },
  tilesGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(4, 1fr)",
    gap: "14px 8px",
    padding: "16px 8px",
    backgroundColor: "var(--colorNeutralBackground1)",
    borderRadius: "var(--admt-radius-card)",
    boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
    flexShrink: 0,
  },
  tile: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "8px",
    cursor: "pointer",
    border: "none",
    background: "transparent",
    padding: "0",
    opacity: 1,
    transition: "transform 0.12s ease",
    "&:hover": {
      transform: "translateY(-2px)",
    },
    "&:disabled": {
      opacity: 0.38,
      cursor: "not-allowed",
      transform: "none",
    },
  },
  tileIcon: {
    width: "52px",
    height: "52px",
    borderRadius: "50%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "var(--colorNeutralBackground3)",
    color: "var(--colorNeutralForeground1)",
  },
  tileLabel: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground2)",
    textAlign: "center",
    lineHeight: 1.3,
  },
  subHeader: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexShrink: 0,
    paddingTop: "2px",
  },
  backButton: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "32px",
    height: "32px",
    borderRadius: "var(--admt-radius-control)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground1)",
    cursor: "pointer",
    color: "var(--colorNeutralForeground1)",
    flexShrink: 0,
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
    },
  },
  empty: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
    textAlign: "center",
    padding: "12px 0",
  },
});

interface TileDef {
  id: HomeView;
  icon: React.ReactElement;
  labelKey: string;
}

export const CompanionWindow: React.FC = () => {
  const { t } = useTranslation();
  const styles = useStyles();
  const setStatusBarMessage = useAppStore((s) => s.setStatusBarMessage);

  const [view, setView] = useState<HomeView>("home");
  const [devices, setDevices] = useState<DiscoveredDevice[]>([]);
  const [scanning, setScanning] = useState(false);
  const [selectedIp, setSelectedIp] = useState("");
  const [pin, setPin] = useState("");
  const [binding, setBinding] = useState(false);
  const [bound, setBound] = useState(false);
  const [services, setServices] = useState<Record<CompanionServiceId, boolean>>({
    clipboard: false,
    files: false,
    notify: false,
  });

  const refreshStatus = useCallback(
    async (host: string) => {
      const probe = await probeHostServices(host);
      setServices(probe);
      const anyToken = (["clipboard", "files", "notify"] as CompanionServiceId[]).some((id) =>
        loadToken(host, id)
      );
      setBound(anyToken);
    },
    []
  );

  const scan = useCallback(async () => {
    setScanning(true);
    try {
      const found = await discoverCompanionDevices();
      setDevices(found);
      if (found.length === 0) {
        setStatusBarMessage({ type: "info", message: t("companion.no_device_found") });
      }
    } catch (error) {
      logService.warn("局域网发现设备失败", "CompanionWindow", error);
      setStatusBarMessage({ type: "error", message: t("companion.err_network") });
    } finally {
      setScanning(false);
    }
  }, [setStatusBarMessage, t]);

  // 打开窗口自动扫描一次；已绑定过的主机直接恢复状态
  useEffect(() => {
    const remembered = getCompanionHost();
    if (remembered) {
      setSelectedIp(remembered);
      refreshStatus(remembered);
    }
    scan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 选中设备变化 → 切换目标主机并探测服务
  useEffect(() => {
    if (!selectedIp) return;
    setCompanionHost(selectedIp);
    refreshStatus(selectedIp);
  }, [selectedIp, refreshStatus]);

  const handleSelectDevice = useCallback((ip: string) => {
    setSelectedIp(ip);
    setPin("");
  }, []);

  const handleBind = useCallback(async () => {
    if (!selectedIp || pin.trim().length < 4) return;
    setBinding(true);
    try {
      setCompanionHost(selectedIp);
      const probe = await probeHostServices(selectedIp);
      setServices(probe);
      let ok = 0;
      let lastError = "";
      for (const id of ["clipboard", "files", "notify"] as CompanionServiceId[]) {
        if (!probe[id]) continue;
        const result = await bindWithPin(id, pin.trim());
        if (result.success) ok += 1;
        else lastError = result.message || "";
      }
      if (ok > 0) {
        setBound(true);
        setPin("");
        setStatusBarMessage({ type: "success", message: t("companion.msg_bind_success") });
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
      logService.warn("互联绑定失败", "CompanionWindow", error);
      setStatusBarMessage({ type: "error", message: t("companion.err_bind_failed") });
    } finally {
      setBinding(false);
    }
  }, [selectedIp, pin, setStatusBarMessage, t]);

  const handleUnbind = useCallback(() => {
    if (selectedIp) clearAllTokens(selectedIp);
    setBound(false);
    setStatusBarMessage({ type: "info", message: t("companion.msg_bind_reset") });
  }, [selectedIp, setStatusBarMessage, t]);

  const hideWindow = useCallback(() => {
    getCurrentWebviewWindow()
      .hide()
      .catch((error) => logService.debug("隐藏互联窗口失败", "CompanionWindow", error));
  }, []);

  const tiles: TileDef[] = [
    {
      id: "clipboard",
      icon: <ClipboardLink24Regular />,
      labelKey: t("companion.services.clipboard"),
    },
    {
      id: "files",
      icon: <ArrowUpload24Regular />,
      labelKey: t("companion.services.files"),
    },
    {
      id: "notify",
      icon: <AlertOn24Regular />,
      labelKey: t("companion.services.notify"),
    },
  ];

  const serviceReady = (id: CompanionServiceId) => bound && services[id];

  const renderHome = () => (
    <>
      {/* 连接卡片 */}
      <div className={styles.card}>
        <div className={styles.cardHeader}>
          <Text className={styles.cardTitle}>{t("companion.connect_title")}</Text>
          <Text className={styles.cardStatus}>
            {bound && selectedIp
              ? t("companion.status_connected", { ip: selectedIp })
              : selectedIp
                ? t("companion.status_connecting")
                : t("companion.status_disconnected")}
          </Text>
        </div>

        {!selectedIp && (
          <>
            <div className={styles.row}>
              <Button
                appearance="primary"
                size="small"
                icon={<ArrowClockwise24Regular />}
                disabled={scanning}
                onClick={scan}
              >
                {scanning ? t("companion.scanning") : t("companion.scan")}
              </Button>
              {scanning && <Spinner size="tiny" />}
            </div>
            {devices.length === 0 && !scanning && (
              <Text className={styles.empty}>{t("companion.no_device_found")}</Text>
            )}
            {devices.map((device) => (
              <div
                key={device.ip}
                className={styles.deviceItem}
                onClick={() => handleSelectDevice(device.ip)}
              >
                <div>
                  {device.name && (
                    <Text className={styles.deviceIp} style={{ fontWeight: 600 }}>
                      {device.name}
                    </Text>
                  )}
                  <Text className={styles.deviceIp}>{device.ip}</Text>
                  <div className={styles.chipRow} style={{ marginTop: "4px" }}>
                    {(["clipboard", "files", "notify"] as CompanionServiceId[])
                      .filter((id) => device.ports.includes(COMPANION_SERVICES[id].port))
                      .map((id) => (
                        <span key={id} className={mergeClasses(styles.chip, styles.chipOk)}>
                          {t(`companion.services.${id}`)}
                        </span>
                      ))}
                    {device.ports.length === 0 && (
                      <span className={styles.chip}>
                        {t("companion.service_off")}
                      </span>
                    )}
                  </div>
                </div>
                <Link24Regular style={{ color: "var(--colorNeutralForeground3)" }} />
              </div>
            ))}
          </>
        )}

        {selectedIp && !bound && (
          <>
            <div className={styles.row}>
              <Input
                value={pin}
                onChange={(_e, data) => setPin(data.value)}
                placeholder={t("companion.pair_code_placeholder")}
                maxLength={16}
                style={{ flex: 1, minWidth: "160px" }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleBind();
                }}
              />
              <Button
                appearance="primary"
                size="small"
                disabled={binding || pin.trim().length < 4}
                onClick={handleBind}
              >
                {binding ? t("companion.binding") : t("companion.bind")}
              </Button>
            </div>
            <Text className={styles.hint}>{t("companion.bind_hint")}</Text>
            <Button size="small" appearance="subtle" onClick={() => setSelectedIp("")}>
              {t("companion.back_to_list")}
            </Button>
          </>
        )}

        {selectedIp && bound && (
          <>
            <div className={styles.chipRow}>
              {(["clipboard", "files", "notify"] as CompanionServiceId[]).map((id) => (
                <Badge
                  key={id}
                  appearance="filled"
                  color={services[id] ? "success" : "informative"}
                  size="small"
                >
                  {t(`companion.services.${id}`)}
                  {services[id] ? "" : ` · ${t("companion.service_off")}`}
                </Badge>
              ))}
            </div>
            <div className={styles.row}>
              <Button size="small" onClick={() => refreshStatus(selectedIp)}>
                {t("common.refresh")}
              </Button>
              <Button size="small" appearance="subtle" onClick={handleUnbind}>
                {t("companion.unbind")}
              </Button>
            </div>
          </>
        )}
      </div>

      {/* 品牌卡片 */}
      <button type="button" className={styles.brandCard} onClick={() => setView("home")}>
        <div className={styles.dotsRow}>
          <span className={styles.dot} style={{ backgroundColor: "#8B5CF6" }} />
          <span className={styles.dot} style={{ backgroundColor: "#22C55E" }} />
          <span className={styles.dot} style={{ backgroundColor: "#FACC15" }} />
          <span className={styles.dot} style={{ backgroundColor: "#F87171" }} />
        </div>
        <Text className={styles.brandTitle}>{t("companion.brand_title")}</Text>
        <Text className={styles.brandSubtitle}>{t("companion.brand_subtitle")}</Text>
      </button>

      {/* 功能磁贴 */}
      <div className={styles.tilesGrid}>
        {tiles.map((tile) => (
          <button
            key={tile.id}
            type="button"
            className={styles.tile}
            disabled={!serviceReady(tile.id as CompanionServiceId)}
            onClick={() => setView(tile.id)}
            title={
              serviceReady(tile.id as CompanionServiceId)
                ? tile.labelKey
                : t("companion.need_connect")
            }
          >
            <span className={styles.tileIcon}>{tile.icon}</span>
            <Text className={styles.tileLabel}>{tile.labelKey}</Text>
          </button>
        ))}
        {/* 占位磁贴保持 4 列网格观感 */}
        <span />
      </div>

      <Text className={styles.hint}>{t("companion.window_hint")}</Text>
    </>
  );

  const renderSub = () => {
    const label = tiles.find((tile) => tile.id === view)?.labelKey || "";
    return (
      <>
        <div className={styles.subHeader}>
          <button type="button" className={styles.backButton} onClick={() => setView("home")}>
            <ArrowLeft24Regular />
          </button>
          <Text className={styles.cardTitle}>{label}</Text>
        </div>
        <div className={styles.card}>
          {view === "clipboard" && <ClipboardSyncTab ready={serviceReady("clipboard")} />}
          {view === "files" && <FileTransferTab ready={serviceReady("files")} />}
          {view === "notify" && <NotificationBridgeTab ready={serviceReady("notify")} />}
        </div>
      </>
    );
  };

  return (
    <div className={styles.container}>
      <div className={styles.titleBar} data-tauri-drag-region>
        <Text className={styles.title} data-tauri-drag-region>
          {t("companion.window_title")}
        </Text>
        <button type="button" className={styles.closeButton} onClick={hideWindow} title={t("common.close", "关闭")}>
          <Dismiss24Regular />
        </button>
      </div>
      <div className={styles.scroll}>{view === "home" ? renderHome() : renderSub()}</div>
    </div>
  );
};

export default CompanionWindow;
