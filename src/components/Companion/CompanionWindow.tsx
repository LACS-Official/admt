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
  Switch,
  TabList,
  Tab,
  Menu,
  MenuTrigger,
  MenuPopover,
  MenuList,
  MenuItem,
  MenuButton,
  MenuDivider,
} from "@fluentui/react-components";
import {
  ArrowClockwise24Regular,
  ArrowLeft24Regular,
  ClipboardLink24Regular,
  ArrowUpload24Regular,
  AlertOn24Regular,
  Dismiss24Regular,
  Link24Regular,
  Phone24Regular,
  MoreHorizontal24Regular,
  Settings24Regular,
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getCurrentWindow, currentMonitor, primaryMonitor } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { LogicalSize, PhysicalPosition } from "@tauri-apps/api/dpi";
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
  getClipboardText,
  setClipboardText,
} from "../../services/companionService";
import {
  getLastPhoneText,
  getLastPushedText,
  isClipboardAutoSyncEnabled,
  resetClipboardSyncState,
  setLastPhoneText,
  setLastPushedText,
} from "../../services/companionClipboardSync";
import { useAppStore } from "../../stores/appStore";
import { useCompanionTransfer } from "../../stores/companionTransferStore";
import { logService } from "../../services/logService";
import ClipboardSyncTab from "./ClipboardSyncTab";
import FileTransferTab from "./FileTransferTab";
import NotificationBridgeTab from "./NotificationBridgeTab";

/** 把键盘事件映射为 Tauri 全局快捷键字符串（必须含修饰键），无效返回 null */
function hotkeyComboFromEvent(e: KeyboardEvent): string | null {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push("Ctrl");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  if (e.metaKey) mods.push("Super");
  if (mods.length === 0) return null;
  const k = e.key;
  if (["Control", "Alt", "Shift", "Meta", "OS"].includes(k)) return null; // 仅按下修饰键，等待主键
  const named: Record<string, string> = {
    " ": "Space", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
    Enter: "Enter", Tab: "Tab", Backspace: "Backspace", Delete: "Delete", Insert: "Insert",
    Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown",
  };
  let base: string;
  if (named[k]) base = named[k];
  else if (/^[a-zA-Z]$/.test(k)) base = k.toUpperCase();
  else if (/^[0-9]$/.test(k)) base = k;
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(k)) base = k;
  else base = k;
  return `${mods.join("+")}+${base}`;
}

type HomeView = "home" | "clipboard" | "files" | "notify" | "settings";

const LS = {
  corner: "admt_companion_corner",
  ontop: "admt_companion_ontop",
  drag: "admt_companion_drag",
  preset: "admt_companion_size_preset",
};
const SIZE_PRESETS: Record<string, [number, number]> = {
  small: [340, 260],
  medium: [380, 290],
  large: [460, 360],
};
const readBool = (k: string, def: boolean): boolean => {
  const v = localStorage.getItem(k);
  return v === null ? def : v === "1";
};
const readStr = (k: string, def: string): string => localStorage.getItem(k) || def;

/** 按停靠角落把窗口移动到屏幕对应位置（基于当前显示器工作区，物理像素）。 */
async function applyCorner(corner: string): Promise<void> {
  const win = getCurrentWindow();
  const monitor = (await currentMonitor()) || (await primaryMonitor());
  if (!monitor) return;
  const wa = monitor.workArea;
  const size = await win.outerSize();
  const m = 16;
  const x =
    corner === "br" || corner === "tr"
      ? wa.position.x + wa.size.width - size.width - m
      : wa.position.x + m;
  const y =
    corner === "tl" || corner === "tr"
      ? wa.position.y + m
      : wa.position.y + wa.size.height - size.height - m;
  await win.setPosition(new PhysicalPosition(Math.round(x), Math.round(y)));
}

const useStyles = makeStyles({
  container: {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    height: "100vh",
    backgroundColor: "var(--colorNeutralBackground3)",
    overflow: "hidden",
  },
  titleBar: {
    height: "40px",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "0 8px 0 14px",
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
    padding: "0 12px 14px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  card: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    padding: "12px 14px",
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
    gap: "6px",
    padding: "14px 14px",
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
    fontSize: "15px",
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
    gap: "10px 8px",
    padding: "12px 8px",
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
    width: "44px",
    height: "44px",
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
  deviceCard: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    padding: "12px 14px",
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground1)",
  },
  deviceIconCircle: {
    width: "44px",
    height: "44px",
    borderRadius: "50%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    color: "var(--colorBrandForeground1)",
    background:
      "linear-gradient(160deg, var(--colorBrandBackground2) 0%, var(--colorPaletteYellowBackground1) 100%)",
    border: "1px solid var(--colorNeutralStroke2)",
  },
  deviceIcon: {
    width: "22px",
    height: "22px",
  },
  deviceMeta: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    minWidth: "0",
    gap: "2px",
  },
  deviceName: {
    fontSize: "13px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground1)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  deviceSub: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground3)",
    fontFamily: "monospace",
  },
  moreBtn: {
    width: "32px",
    height: "32px",
    minWidth: "32px",
    borderRadius: "50%",
    padding: "0",
    flexShrink: 0,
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
  const [manualIp, setManualIp] = useState("");
  const [pin, setPin] = useState("");
  const [binding, setBinding] = useState(false);
  const [bound, setBound] = useState(false);
  const [services, setServices] = useState<Record<CompanionServiceId, boolean>>({
    clipboard: false,
    files: false,
    notify: false,
  });

  // 悬浮窗设置（持久化 + 实时应用）
  const [settingsTab, setSettingsTab] = useState<"layout" | "general">("layout");
  const [sizePreset, setSizePreset] = useState<string>(() => readStr(LS.preset, "medium"));
  const [corner, setCorner] = useState<string>(() => readStr(LS.corner, "br"));
  const [alwaysOnTop, setAlwaysOnTop] = useState<boolean>(() => readBool(LS.ontop, true));
  const [dragEnabled, setDragEnabled] = useState<boolean>(() => readBool(LS.drag, true));
  const [dragOver, setDragOver] = useState(false);
  const [hotkey, setHotkey] = useState("");
  const [hotkeyRecording, setHotkeyRecording] = useState(false);
  const [hotkeyMsg, setHotkeyMsg] = useState("");
  const [hotkeyMsgOk, setHotkeyMsgOk] = useState(true);

  // 尺寸变化 → 应用并落盘，随后重新贴角
  useEffect(() => {
    const [w, h] = SIZE_PRESETS[sizePreset] || SIZE_PRESETS.medium;
    getCurrentWebviewWindow()
      .setSize(new LogicalSize(w, h))
      .catch((e) => logService.debug("设置互联窗口尺寸失败", "CompanionWindow", e));
    localStorage.setItem(LS.preset, sizePreset);
    const timer = window.setTimeout(() => {
      applyCorner(corner).catch(() => {});
    }, 80);
    return () => window.clearTimeout(timer);
  }, [sizePreset, corner]);

  // 置顶开关
  useEffect(() => {
    getCurrentWebviewWindow()
      .setAlwaysOnTop(alwaysOnTop)
      .catch((e) => logService.debug("设置置顶失败", "CompanionWindow", e));
    localStorage.setItem(LS.ontop, alwaysOnTop ? "1" : "0");
  }, [alwaysOnTop]);

  // 拖拽快传开关
  useEffect(() => {
    localStorage.setItem(LS.drag, dragEnabled ? "1" : "0");
  }, [dragEnabled]);

  // 停靠角落
  useEffect(() => {
    localStorage.setItem(LS.corner, corner);
    applyCorner(corner).catch(() => {});
  }, [corner]);

  // 拖入文件 → 快传到手机
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    getCurrentWebviewWindow()
      .onDragDropEvent((event) => {
        const payload = event.payload as { type: string; paths?: string[] };
        if (payload.type === "enter" || payload.type === "over") {
          setDragOver(true);
          return;
        }
        if (payload.type === "leave") {
          setDragOver(false);
          return;
        }
        if (payload.type === "drop") {
          setDragOver(false);
          if (!dragEnabled) return;
          const paths = payload.paths || [];
          if (paths.length === 0) return;
          if (!(bound && services.files && loadToken(getCompanionHost(), "files"))) {
            setStatusBarMessage({ type: "info", message: "请先在文件快传绑定手机并开启服务，再拖入文件" });
            return;
          }
          (async () => {
            useCompanionTransfer.getState().enqueuePaths(paths);
            setStatusBarMessage({
              type: "info",
              message: `已加入传输队列：${paths.length} 项（在「文件快传」查看进度/重试）`,
            });
          })();
        }
      })
      .then((fn) => {
        if (disposed) { fn(); return; }
        unlisten = fn;
      })
      .catch((e) => logService.debug("注册拖拽事件失败", "CompanionWindow", e));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [dragEnabled, bound, services.files, setStatusBarMessage]);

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
    resetClipboardSyncState();
    setSelectedIp(ip);
    setPin("");
  }, []);

  // 手动输入 IP 直连：当自动发现（子网不同 / 手机休眠 / 防火墙拦广播）漏掉旧版安卓端时的兜底入口
  const handleManualConnect = useCallback(() => {
    const ip = manualIp.trim();
    const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    const valid = !!m && m.slice(1).every((seg) => Number(seg) <= 255);
    if (!valid) {
      setStatusBarMessage({ type: "error", message: t("companion.err_invalid_ip") });
      return;
    }
    setSelectedIp(ip);
    setPin("");
  }, [manualIp, setStatusBarMessage, t]);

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
    resetClipboardSyncState();
    setBound(false);
    setStatusBarMessage({ type: "info", message: t("companion.msg_bind_reset") });
  }, [selectedIp, setStatusBarMessage, t]);

  // 手机端刷新配对码/更换 token 后旧 token 失效：自动回到待配对，重新输入配对码即可
  useEffect(() => {
    const onAuthExpired = () => {
      const host = getCompanionHost();
      if (host) clearAllTokens(host);
      resetClipboardSyncState();
      setBound(false);
      setStatusBarMessage({ type: "info", message: t("companion.err_unauthorized") });
    };
    window.addEventListener("admt-companion-auth-expired", onAuthExpired);
    return () => window.removeEventListener("admt-companion-auth-expired", onAuthExpired);
  }, [setStatusBarMessage, t]);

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

  // 每个服务独立判断是否已配对：手机上后开启的服务不会因为其它服务有 token 就误判为可用
  const tokenReady = (id: CompanionServiceId) => !!selectedIp && !!loadToken(selectedIp, id);
  const serviceReady = (id: CompanionServiceId) => bound && services[id] && tokenReady(id);
  const anyServiceReady = (["clipboard", "files", "notify"] as CompanionServiceId[]).some((id) =>
    serviceReady(id)
  );
  const pendingBind = bound && (["clipboard", "files", "notify"] as CompanionServiceId[]).some(
    (id) => services[id] && !tokenReady(id)
  );
  const clipboardReady = serviceReady("clipboard");
  const selectedDeviceName = devices.find((d) => d.ip === selectedIp)?.name || "";

  // 剪贴板自动同步挂在窗口层：即使离开剪贴板子页或悬浮窗隐藏也持续工作
  useEffect(() => {
    if (!clipboardReady) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;

    const pushPcToPhone = async (text: string) => {
      if (disposed || !text || !text.trim()) return;
      if (!isClipboardAutoSyncEnabled()) return;
      if (text === getLastPushedText() || text === getLastPhoneText()) return;
      try {
        await setClipboardText(text);
        setLastPushedText(text);
      } catch (error) {
        logService.debug("自动同步电脑剪贴板失败", "CompanionWindow", error);
      }
    };

    const pullPhoneToPc = async () => {
      if (disposed || !isClipboardAutoSyncEnabled()) return;
      try {
        const text = await getClipboardText();
        if (text === getLastPhoneText()) return;
        setLastPhoneText(text);
        if (!text || text === getLastPushedText()) return;
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          /* 窗口无焦点/权限时忽略 */
        }
      } catch (error) {
        logService.debug("自动拉取手机剪贴板失败", "CompanionWindow", error);
      }
    };

    listen<string>("companion://pc-clipboard-changed", (event) => {
      void pushPcToPhone(event.payload);
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {
        /* 事件不可用时自动同步降级为手动 */
      });

    const timer = window.setInterval(() => {
      void pullPhoneToPc();
    }, 3000);
    void pullPhoneToPc();

    return () => {
      disposed = true;
      window.clearInterval(timer);
      unlisten?.();
    };
  }, [clipboardReady]);

  const renderHome = () => (
    <>
      {/* 设备互联中心卡片：设备连接信息按单个移动端展示 */}
      <div className={styles.card}>
        <div className={styles.cardHeader}>
          <Text className={styles.cardTitle}>{t("companion.brand_title")}</Text>
          <Text className={styles.cardStatus}>
            {anyServiceReady && selectedIp
              ? t("companion.status_connected", { ip: selectedIp })
              : selectedIp
                ? t("companion.status_connecting")
                : t("companion.status_disconnected")}
          </Text>
        </div>

        {selectedIp ? (
          <>
            <div className={styles.deviceCard}>
              <div className={styles.deviceIconCircle}>
                <Phone24Regular className={styles.deviceIcon} />
              </div>
              <div className={styles.deviceMeta}>
                <Text className={styles.deviceName}>{selectedDeviceName || selectedIp}</Text>
                <Text className={styles.deviceSub}>
                  {selectedIp}
                  {bound ? "" : ` · ${t("companion.status_connecting")}`}
                </Text>
              </div>
              <Menu>
                <MenuTrigger>
                  <MenuButton
                    className={styles.moreBtn}
                    appearance="subtle"
                    icon={<MoreHorizontal24Regular />}
                    aria-label={t("companion.connect_title")}
                  />
                </MenuTrigger>
                <MenuPopover>
                  <MenuList>
                    <MenuItem
                      icon={<ArrowClockwise24Regular />}
                      onClick={() => refreshStatus(selectedIp)}
                    >
                      {t("common.refresh")}
                    </MenuItem>
                    <MenuItem icon={<ArrowClockwise24Regular />} onClick={scan}>
                      {scanning ? t("companion.scanning") : t("companion.scan")}
                    </MenuItem>
                    {bound && <MenuItem onClick={handleUnbind}>{t("companion.unbind")}</MenuItem>}
                    <MenuDivider />
                    <MenuItem onClick={() => setSelectedIp("")}>
                      {t("companion.back_to_list")}
                    </MenuItem>
                  </MenuList>
                </MenuPopover>
              </Menu>
            </div>

            {bound && (
              <div className={styles.chipRow}>
                {(["clipboard", "files", "notify"] as CompanionServiceId[]).map((id) => {
                  const on = services[id];
                  const paired = tokenReady(id);
                  return (
                    <Badge
                      key={id}
                      appearance="filled"
                      color={on && paired ? "success" : on ? "warning" : "informative"}
                      size="small"
                    >
                      {t(`companion.services.${id}`)}
                      {on
                        ? paired
                          ? ""
                          : ` · ${t("companion.service_unbound")}`
                        : ` · ${t("companion.service_off")}`}
                    </Badge>
                  );
                })}
              </div>
            )}
            {(!bound || pendingBind) && (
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
              </>
            )}
          </>
        ) : (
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
            <div className={styles.row}>
              <Input
                value={manualIp}
                onChange={(_e, data) => setManualIp(data.value)}
                placeholder={t("companion.manual_ip_placeholder")}
                style={{ flex: 1, minWidth: "150px" }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleManualConnect();
                }}
              />
              <Button size="small" appearance="secondary" onClick={handleManualConnect}>
                {t("companion.manual_connect")}
              </Button>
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
      </div>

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

  // 读取当前全局快捷键（持久化在 Rust 侧 app_config_dir/companion.json）
  useEffect(() => {
    invoke<string>("get_companion_hotkey")
      .then((h) => setHotkey(h ?? ""))
      .catch(() => setHotkey(""));
  }, []);

  const applyHotkey = async (combo: string) => {
    setHotkeyMsg("");
    try {
      const eff = await invoke<string>("set_companion_hotkey", { hotkey: combo });
      setHotkey(eff ?? "");
      setHotkeyMsgOk(true);
      setHotkeyMsg(eff ? `已设置：${eff}` : "已禁用快捷键");
    } catch (err) {
      logService.debug("设置全局快捷键失败", "CompanionWindow", err);
      setHotkeyMsgOk(false);
      setHotkeyMsg(typeof err === "string" ? err : "设置失败，请换一个组合键");
    }
  };

  // 录制态：捕获按键组合
  useEffect(() => {
    if (!hotkeyRecording) return;
    const handler = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && e.key === "Escape") {
        setHotkeyRecording(false);
        return;
      }
      const combo = hotkeyComboFromEvent(e);
      if (!combo) return;
      setHotkeyRecording(false);
      void applyHotkey(combo);
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [hotkeyRecording]);

  const renderSettings = () => (
    <>
      <div className={styles.subHeader}>
        <button type="button" className={styles.backButton} onClick={() => setView("home")}>
          <ArrowLeft24Regular />
        </button>
        <Text className={styles.cardTitle}>设置</Text>
      </div>
      <div className={styles.card}>
        <TabList
          selectedValue={settingsTab}
          onTabSelect={(_e, data) => setSettingsTab(data.value as "layout" | "general")}
        >
          <Tab value="layout">位置与大小</Tab>
          <Tab value="general">常规</Tab>
        </TabList>

        {settingsTab === "layout" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 12 }}>
            <div>
              <Text className={styles.cardTitle}>窗口大小</Text>
              <div className={styles.row} style={{ marginTop: 6 }}>
                {(["small", "medium", "large"] as const).map((s) => (
                  <Button
                    key={s}
                    size="small"
                    appearance={sizePreset === s ? "primary" : "secondary"}
                    onClick={() => setSizePreset(s)}
                  >
                    {s === "small" ? "小" : s === "medium" ? "中" : "大"}
                  </Button>
                ))}
              </div>
            </div>
            <div>
              <Text className={styles.cardTitle}>停靠位置</Text>
              <div className={styles.row} style={{ marginTop: 6 }}>
                {([["br", "右下"], ["bl", "左下"], ["tr", "右上"], ["tl", "左上"]] as const).map(
                  ([c, label]) => (
                    <Button
                      key={c}
                      size="small"
                      appearance={corner === c ? "primary" : "secondary"}
                      onClick={() => setCorner(c)}
                    >
                      {label}
                    </Button>
                  )
                )}
              </div>
            </div>
          </div>
        )}

        {settingsTab === "general" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 12 }}>
            <div className={styles.row}>
              <Text style={{ flex: 1 }}>窗口置顶</Text>
              <Switch checked={alwaysOnTop} onChange={(_e, data) => setAlwaysOnTop(data.checked)} />
            </div>
            <div className={styles.row}>
              <Text style={{ flex: 1 }}>拖入文件即快传到手机</Text>
              <Switch checked={dragEnabled} onChange={(_e, data) => setDragEnabled(data.checked)} />
            </div>
            <div>
              <Text style={{ flex: 1 }}>全局呼出快捷键</Text>
              <div className={styles.row} style={{ marginTop: 6, gap: 6 }}>
                <Input
                  readOnly
                  size="small"
                  style={{ width: 150 }}
                  value={hotkeyRecording ? "按下组合键…" : hotkey || "未设置（已禁用）"}
                />
                <Button
                  size="small"
                  appearance={hotkeyRecording ? "primary" : "secondary"}
                  onClick={() => {
                    setHotkeyMsg("");
                    setHotkeyRecording((v) => !v);
                  }}
                >
                  {hotkeyRecording ? "取消" : "修改"}
                </Button>
                {hotkey ? (
                  <Button size="small" appearance="secondary" onClick={() => void applyHotkey("")}>
                    禁用
                  </Button>
                ) : null}
              </div>
              <Text className={styles.hint} style={{ marginTop: 6 }}>
                {hotkeyRecording
                  ? "请按下如 Alt+Shift+D 的组合（须含 Ctrl/Alt/Shift/Super）；按 Esc 取消。"
                  : "修改后立即生效并持久化；若与系统/其它程序冲突会提示并保持原键。"}
              </Text>
              {hotkeyMsg ? (
                <Text
                  className={styles.hint}
                  style={{
                    marginTop: 4,
                    color: hotkeyMsgOk
                      ? "var(--colorPaletteGreenForeground1)"
                      : "var(--colorPaletteRedForeground1)",
                  }}
                >
                  {hotkeyMsg}
                </Text>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </>
  );

  return (
    <div className={mergeClasses(styles.container, "admt-window-shell")}>
      <div className={mergeClasses(styles.titleBar, "admt-window-titlebar")} data-tauri-drag-region>
        <Text className={styles.title} data-tauri-drag-region>
          {t("companion.window_title")}
        </Text>
        <div style={{ display: "flex", gap: 2 }}>
          <button
            type="button"
            className={styles.closeButton}
            onClick={() => setView("settings")}
            title="设置"
          >
            <Settings24Regular />
          </button>
          <button type="button" className={styles.closeButton} onClick={hideWindow} title={t("common.close", "关闭")}>
            <Dismiss24Regular />
          </button>
        </div>
      </div>
      <div className={styles.scroll}>
        {view === "home" ? renderHome() : view === "settings" ? renderSettings() : renderSub()}
      </div>
      {dragOver && dragEnabled && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "rgba(0,120,212,0.12)",
            border: "2px dashed var(--colorBrandStroke1)",
            borderRadius: "var(--admt-radius-card)",
            pointerEvents: "none",
            zIndex: 10,
          }}
        >
          <Text style={{ fontSize: 14, fontWeight: 600, color: "var(--colorBrandForeground1)" }}>
            松开即快传到手机
          </Text>
        </div>
      )}
    </div>
  );
};

export default CompanionWindow;
