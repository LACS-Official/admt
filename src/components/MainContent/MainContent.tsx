import React, { useEffect, useRef, useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  makeStyles,
  shorthands,
  mergeClasses,
  TabList,
  Tab,
  SelectTabEvent,
  SelectTabData,
  Text,
  Badge,
  Dialog,
  DialogSurface,
  DialogBody,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  tokens,
  Spinner,
  Tooltip,
} from "@fluentui/react-components";
import {Code24Regular, Settings24Regular, CloudArrowUp24Regular, CloudArrowDown24Regular, Home24Regular, Dismiss24Regular, Notepad24Regular, Flash24Regular, Bot24Regular, PanelLeftContract24Regular, PanelLeftExpand24Regular, Prompt24Regular, PhoneDesktop24Regular} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
// import DeviceSelectionDialog from "./DeviceSelectionDialog";
import { getDeviceIcon } from "../../assets/icons";
import UnlinkIcon from "../../assets/icons/devices/Unlink.gif";
import { useAppStore } from "../../stores/appStore";
import { useDeviceStore } from "../../stores/deviceStore";
import { useThemeStore } from "../../stores/themeStore";
import { useCompanionStore } from "../../stores/companionStore";
import { useDeviceService } from "../../services/deviceService";
import { AppView } from "../../types/app";
import HomePage from "../Home/HomePage";
import VersionChecker from "../Common/VersionChecker";
import EnvCheckBanner from "../Common/EnvCheckBanner";
import { DeviceSelectionModal } from "../Modals/DeviceSelectionModal";
import AutoMirrorManager from "../Common/AutoMirrorManager";
import { systemTrayManager } from "../../services/systemTrayManager";
import { systemTrayService } from "../../services/systemTrayService";
import { logService } from '../../services/logService';
import { toggleCompanionWindow } from '../../services/companionService';
import { openAIChatWindow, openCommandLineWindow, openSettingsWindow } from '../../services/windowManagerService';


// 动态懒加载非首屏重型子面板，降低首屏体积并提升启动性能
const AdbZonePanel = React.lazy(() => import("../AdbTools/AdbZonePanel"));
const FlashZonePanel = React.lazy(() => import("../FlashZone/FlashZonePanel"));
const RootPanel = React.lazy(() => import("../Root/RootPanel"));
const OnlineZonePanel = React.lazy(() => import("../OnlineResources/OnlineZonePanel"));
const LogsPanel = React.lazy(() => import("../Others/LogsPanel"));
const WirelessDebuggingPanel = React.lazy(() => import("../AdbTools/WirelessDebuggingPanel"));

const PanelFallback: React.FC = () => (
  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", width: "100%", minHeight: "200px" }}>
    <Spinner size="medium" />
  </div>
);

const useStyles = makeStyles({
  container: {
    flex: 1,
    display: "flex",
    flexDirection: "row",
    overflow: "hidden",
    minHeight: 0, // flex 子项收缩，避免叠加标题栏/状态栏后底部被裁切
    // 外壳底色统一落在容器上：内容区左上/左下圆角外的缺口会露出同一层底色，
    // 让侧栏到内容区的交界在顶部和底部形成圆角过渡（材质模式下由 --admt-glass-chrome 覆盖）
    backgroundColor: "var(--colorNeutralBackground2)",
  },
  sidebar: {
    width: "var(--admt-sidebar-width, 180px)", 
    minWidth: "var(--admt-sidebar-width, 180px)",
    maxWidth: "var(--admt-sidebar-width, 180px)",
    // 背景交给外层容器，避免侧栏自身色块与内容区圆角缺口产生接缝
    backgroundColor: "transparent",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    position: "relative",
    zIndex: 10,
    transition: "width 0.2s cubic-bezier(0.16, 1, 0.3, 1), min-width 0.2s cubic-bezier(0.16, 1, 0.3, 1)",
    flexShrink: 0,
  },
  sidebarCollapsed: {
    width: "60px",
    minWidth: "60px",
    maxWidth: "60px",
  },
  sidebarHeaderBar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "10px 12px 6px 14px",
    boxSizing: "border-box",
  },
  sidebarHeaderBarCollapsed: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "10px 0 6px 0",
    boxSizing: "border-box",
  },
  sidebarBrandWrap: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
  },
  sidebarBrandName: {
    fontSize: "11px",
    fontWeight: "600",
    letterSpacing: "0.04em",
    color: "var(--colorNeutralForeground3)",
    textTransform: "uppercase",
    userSelect: "none",
  },
  sidebarCollapseBtn: {
    background: "transparent",
    border: "none",
    padding: "4px",
    borderRadius: "var(--admt-radius-fine)",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "var(--colorNeutralForeground3)",
    transition: "all 0.15s ease",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
      color: "var(--colorNeutralForeground1)",
    },
  },
  tabListCollapsed: {
    padding: "6px 0 10px 0",
    alignItems: "center",
  },
  tabCollapsed: {
    width: "44px",
    minWidth: "44px",
    maxWidth: "44px",
    height: "40px",
    minHeight: "40px",
    padding: "0",
    justifyContent: "center",
    "& .fui-Tab__icon": {
      marginRight: "0 !important",
      fontSize: "20px",
    },
  },
  deviceInfoCollapsed: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "8px 0",
    borderBottom: "1px solid var(--colorNeutralStroke3)",
    margin: "0 8px 6px 8px",
  },
  deviceIconSectionCollapsed: {
    position: "relative",
    width: "36px",
    height: "36px",
    borderRadius: "var(--admt-radius-control)",
    backgroundColor: "var(--colorNeutralBackground1)",
    border: "1px solid var(--colorNeutralStroke2)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    transition: "all 0.15s ease",
    "&:hover": {
      border: "1px solid var(--colorBrandStroke1)",
      backgroundColor: "var(--colorNeutralBackground1Hover)",
      transform: "scale(1.05)",
    },
  },
  deviceIconImageCollapsed: {
    width: "22px",
    height: "22px",
    objectFit: "contain",
  },
  deviceStatusDot: {
    position: "absolute",
    bottom: "-2px",
    right: "-2px",
    width: "8px",
    height: "8px",
    borderRadius: "50%",
    border: "2px solid var(--colorNeutralBackground2)",
  },
  deviceInfo: {
    padding: tokens.spacingHorizontalXS, // 增加内边距
    borderBottom: "1px solid var(--colorNeutralStroke3)", // 更淡的边框
    // 不再使用 backdrop-filter：侧栏材质本身已是半透明，卡片再叠一层模糊会把
    // 侧栏底色重复绘制一遍，在毛玻璃/亚克力下形成更亮的圆角色块，与侧栏背景不协调
    overflow: "hidden",
    minHeight: "auto",
    position: "relative",
    boxSizing: "border-box",
    margin: tokens.spacingHorizontalS, // 添加外边距
    borderRadius: "var(--admt-radius-control)", // 添加圆角
  },
  deviceInfoOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0, 0, 0, 0.4)", // 半透明背景
    backdropFilter: "blur(2px)", // 模糊效果
    zIndex: 100, // 确保在最上层
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    opacity: 0,
    transition: "all 0.2s ease",
    cursor: "pointer",
    borderRadius: "var(--admt-radius-control)",

    "&:hover": {
      opacity: 1,
    },
  },
  deviceInfoOverlayText: {
    color: "white",
    fontSize: "13px",
    fontWeight: "600",
    padding: `${tokens.spacingVerticalSNudge} ${tokens.spacingHorizontalM}`,
    backgroundColor: "rgba(255, 255, 255, 0.15)",
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid rgba(255, 255, 255, 0.3)",
    backdropFilter: "blur(4px)",
    boxShadow: "0 4px 12px rgba(0, 0, 0, 0.2)",
    display: "flex",
    alignItems: "center",
    gap: tokens.spacingHorizontalS,
  },
  deviceInfoContainer: {
    display: "flex",
    flexDirection: "column",
    gap: "2px", // 进一步减少间距
    width: "100%",
    overflow: "hidden",
    boxSizing: "border-box",
  },
  deviceInfoTop: {
    display: "flex",
    alignItems: "flex-start",
    gap: "2px", // 进一步减少间距
    width: "100%",
    overflow: "hidden",
    marginBottom: tokens.spacingVerticalXS, // 减少底部间距
    borderRadius: "var(--admt-radius-control)", // 添加圆角
    padding: tokens.spacingHorizontalXS, // 添加内边距
  },
  deviceSelectorArea: {
    width: "100%",
    marginTop: "2px",
  },
  deviceSelectCard: {
    width: "100%",
    padding: tokens.spacingHorizontalS,
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-control)",
    backgroundColor: "var(--colorNeutralBackground1)",
    cursor: "pointer",
    transition: "all 0.2s ease",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
      border: "1px solid var(--colorNeutralStroke1)",
    },
  },
  deviceSelectCardContent: {
    display: "flex",
    alignItems: "center",
    gap: tokens.spacingHorizontalXS,
    flex: 1,
  },
  deviceSelectCardText: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
  },
  deviceSelectCardTitle: {
    fontSize: "12px",
    fontWeight: "600",
    color: "var(--colorNeutralForeground1)",
  },
  deviceSelectCardSubtitle: {
    fontSize: "10px",
    color: "var(--colorNeutralForeground3)",
  },
  noDeviceCard: {
    width: "100%",
    padding: tokens.spacingHorizontalM,
    border: "1px solid var(--colorNeutralStroke3)",
    borderRadius: "var(--admt-radius-control)",
    backgroundColor: "var(--colorNeutralBackground3)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacingHorizontalS,
    cursor: "not-allowed",
  },
  noDeviceCardText: {
    fontSize: "14px",
    color: "var(--colorNeutralForeground3)",
  },
  deviceIconSection: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "40px",
    height: "auto", // 改为自动高度
    minHeight: "120px", // 设置最小高度以匹配文字信息区域
    flexShrink: 0,
    borderRadius: "var(--admt-radius-fine)",
    // 与侧栏底色保持一体：材质/壁纸模式下不再叠加深色圆角底块，避免设备图周围出现色差
    backgroundColor: "transparent",
    position: "relative",
    overflow: "hidden",
    boxSizing: "border-box",
    marginLeft: tokens.spacingHorizontalXS, // 添加外边距
  },
  deviceSerialSection: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
  },
  deviceSerial: {
    fontSize: "10px",
    color: "var(--colorNeutralForeground3)",
    fontFamily: "monospace",
  },
  deviceSelector: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
  },
  deviceSelectorWrapper: {
    width: "100%",
  },
  deviceSelectDropdown: {
    width: "100%",
    maxWidth: "100%",
    minWidth: "100%",
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    justifyContent: "flex-start",
    gap: tokens.spacingHorizontalXS,
    minHeight: "20px",
    textAlign: "center",
    padding: tokens.spacingHorizontalXS,
    boxSizing: "border-box",
    borderRadius: "var(--admt-radius-control)",
    border: "1px solid var(--colorNeutralStroke2)",
    color: "var(--colorNeutralForeground1)",
    backgroundColor: "var(--colorNeutralBackground1)",
  },
  deviceTextInfo: {
    marginTop: tokens.spacingVerticalS,
    marginLeft: tokens.spacingHorizontalM,
    flex: 1,
    display: "flex",
    flexDirection: "column",
    gap: "2px", // 进一步减少间距
    overflow: "hidden",
    minWidth: 0,
    padding: "0", // 移除内边距
    boxSizing: "border-box",
  },
  deviceNameSection: {
    marginBottom: "4px",
  },
  deviceName: {
    fontSize: "16px", // 进一步减小字体
    fontWeight: "600",
    color: "var (--colorNeutralForeground1)",
    lineHeight: "1.2",
    maxWidth: "100%",
    wordBreak: "break-word",
    overflowWrap: "break-word",
    display: "-webkit-box",
    WebkitLineClamp: 2,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
    marginBottom: "4px", // 移除底部间距
  },
  deviceCodename: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground3)",
    lineHeight: "1.2",
    maxWidth: "100%",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontFamily: "monospace",
    marginBottom: "2px",
  },
  deviceStatusSection: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  },
  statusBadgeRow: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "4px",
    minWidth: 0,
  },
  statusLabel: {
    fontSize: "9px",
    color: "var(--colorNeutralForeground2)",
    minWidth: "24px",
    flexShrink: 0,
  },
  compactBadge: {
    fontSize: "10px",
    padding: "2px 8px",
    minHeight: "20px",
    borderRadius: "var(--admt-radius-pill)",
    fontWeight: "500",
    width: "auto",
    maxWidth: "100%",
    whiteSpace: "nowrap",
  },

  deviceInfoHeader: {
    display: "flex",
    alignItems: "flex-start",
    gap: "12px",
    marginBottom: "0",
  },
  deviceIcon: {
    color: "var(--colorBrandForeground1)",
  },
  deviceIconImage: {
    width: "95px", // 增加宽度以更好地填充容器
    height: "100%", // 高度填充整个容器
    maxHeight: "88px", // 设置最大高度，留出容器内边距空间
    borderRadius: "var(--admt-radius-fine)",
    objectFit: "contain", // 保持图片比例
    flexShrink: 0,
  },

  deviceTitle: {
    fontSize: "13px",
    fontWeight: "600",
    color: "var(--colorNeutralForeground1)",
    lineHeight: "1.2",
  },
  deviceDetails: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  },
  deviceRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    minWidth: 0, // 允许收缩
    overflow: "hidden",
  },
  deviceLabel: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground3)",
    minWidth: "40px",
    flexShrink: 0, // 防止标签被压缩
  },
  deviceValue: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground2)",
    fontWeight: "500",
    flex: 1,
    textAlign: "right",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    minWidth: 0, // 允许收缩
    maxWidth: "120px", // 限制最大宽度
  },
  statusIndicator: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
  },
  noDevice: {
    padding: "12px",
    borderBottom: "1px solid var(--colorNeutralStroke3)",
    backgroundColor: "var(--colorNeutralBackground2)",
    textAlign: "center",
  },
  noDeviceIcon: {
    color: "var(--colorNeutralForeground3)",
    marginBottom: "4px",
  },
  noDeviceText: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground3)",
  },
  // 无设备状态的新样式
  noDeviceBackgroundImage: {
    width: "80px",
    height: "80px",
    objectFit: "contain",
    opacity: 0.6,
  },
  noDeviceMessageSection: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    justifyContent: "center",
    height: "100%",
    minHeight: "80px", // 与图片高度保持一致
  },
  noDeviceTitle: {
    fontSize: "14px",
    fontWeight: "600",
    color: "var(--colorNeutralForeground2)",
    lineHeight: "1.2",
  },
  noDeviceSubtitle: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground3)",
    lineHeight: "1.3",
    wordBreak: "break-word",
  },
  sidebarHeader: {
    padding: "12px 16px 10px",
    borderBottom: "1px solid var(--colorNeutralStroke2)",
    marginBottom: "8px",
    position: "relative",
    backgroundColor: "var(--colorNeutralBackground1)",
    boxSizing: "border-box",
    boxShadow: "0 1px 2px rgba(0, 0, 0, 0.03)",

    // Add a subtle gradient overlay
    "&::after": {
      content: '""',
      position: "absolute",
      bottom: "-8px",
      left: 0,
      right: 0,
      height: "8px",
      background:
        "linear-gradient(to bottom, var(--colorNeutralBackground1), transparent)",
      pointerEvents: "none",
      zIndex: 1,
    },
  },
  tabList: {
    backgroundColor: "transparent",
    padding: "6px 8px 12px",
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    gap: "4px",
    flex: 1,
    overflowY: "auto",
    overflowX: "hidden",
    boxSizing: "border-box",
    scrollBehavior: "smooth",
    scrollPaddingTop: "8px",
    scrollPaddingBottom: "16px",

    // Enhanced scrollbar styling
    "&::-webkit-scrollbar": {
      width: "4px",
    },
    "&::-webkit-scrollbar-track": {
      background: "var(--colorNeutralBackground1)",
      borderRadius: "var(--admt-radius-fine)",
    },
    "&::-webkit-scrollbar-thumb": {
      background: "var(--colorNeutralStroke2)",
      borderRadius: "var(--admt-radius-fine)",
      "&:hover": {
        background: "var(--colorNeutralStroke1)",
      },
    },
  },
  tab: {
    width: "100%",
    justifyContent: "flex-start",
    padding: "8px 12px",
    borderRadius: "var(--admt-radius-control)",
    minHeight: "40px",
    height: "40px",
    maxWidth: "100%",
    fontSize: "14px",
    fontWeight: "500",
    lineHeight: "1.2",
    transition: "background-color 0.15s ease, color 0.15s ease",
    position: "relative",
    backgroundColor: "transparent",
    color: "var(--colorNeutralForeground2)",
    cursor: "pointer",
    overflow: "hidden",
    boxSizing: "border-box",
    border: "none",
    gap: "0",

    // 去掉 Fluent Tab 的选中/待定竖条指示器（侧边栏用扁平列表样式表达选中态）
    "&::before, &::after": {
      display: "none !important",
      content: "none !important",
    },

    // Icon styles：与参考图一致，图标与文字左对齐、行高紧凑
    "& .fui-Tab__icon": {
      color: "var(--colorNeutralForeground3)",
      fontSize: "20px",
      marginRight: "12px",
      transition: "color 0.15s ease",
      flexShrink: 0,
    },

    // Hover state
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
      color: "var(--colorNeutralForeground1)",

      "& .fui-Tab__icon": {
        color: "var(--colorNeutralForeground1)",
      },
    },

    // Selected state：轻量浅底 + 品牌色文字，不再使用描边卡片
    "&[aria-selected='true']": {
      backgroundColor: "var(--colorNeutralBackground1Selected)",
      color: "var(--colorNeutralForeground1)",
      border: "none",
      fontWeight: "600",

      "& .fui-Tab__icon": {
        color: "var(--colorBrandForeground1)",
      },
    },

    // 简化活跃状态
    "&:active": {
      backgroundColor: "var(--colorNeutralBackground1Pressed)",
    },
  },
  toolGroup: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: "6px",
    padding: "10px 8px 12px",
    borderTop: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "transparent",
    boxSizing: "border-box",
  },
  toolItems: {
    display: "contents",
  },
  toolTile: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "4px",
    width: "100%",
    minHeight: "48px",
    padding: "6px 4px",
    borderRadius: "var(--admt-radius-control)",
    border: "none",
    backgroundColor: "transparent",
    color: "var(--colorNeutralForeground3)",
    cursor: "pointer",
    textAlign: "center",
    boxSizing: "border-box",
    transition: "background-color 0.15s ease, color 0.15s ease",
    "& svg": {
      width: "18px",
      height: "18px",
      color: "var(--colorNeutralForeground3)",
      transition: "color 0.15s ease",
    },
    "& .fui-Text": {
      fontSize: "10px",
      lineHeight: "1.2",
      color: "inherit",
      whiteSpace: "nowrap",
      maxWidth: "100%",
      overflow: "hidden",
      textOverflow: "ellipsis",
    },
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
      color: "var(--colorNeutralForeground1)",
      "& svg": {
        color: "var(--colorNeutralForeground1)",
      },
    },
    "&:active": {
      backgroundColor: "var(--colorNeutralBackground1Pressed)",
    },
  },
  toolTileSelected: {
    color: "var(--colorBrandForeground1)",
    fontWeight: "600",
    "& svg": {
      color: "var(--colorBrandForeground1)",
    },
    "&:hover": {
      color: "var(--colorBrandForeground1)",
      "& svg": {
        color: "var(--colorBrandForeground1)",
      },
    },
  },
  toolGroupCollapsed: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "2px",
    padding: "6px 0 10px 0",
  },
  toolItemsCollapsed: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "2px",
  },
  toolTileCollapsed: {
    width: "40px",
    minWidth: "40px",
    maxWidth: "40px",
    height: "34px",
    minHeight: "34px",
    padding: "0",
    gap: "0",
  },
  content: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    backgroundColor: "var(--colorNeutralBackground1)",
    // 与侧栏交界的左上/左下圆角，半径跟随显示设置「圆角风格」（小/标准/大）
    borderTopLeftRadius: "var(--admt-radius-card)",
    borderBottomLeftRadius: "var(--admt-radius-card)",
    // 保留原侧栏右侧 1px 分隔线，改用内阴影绘制，使其沿圆角自然收尾
    boxShadow: "inset 1px 0 0 0 var(--colorNeutralStroke2)",
    position: "relative",

    // 添加微妙的纹理效果
    "&::before": {
      content: '""',
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      background:
        "radial-gradient(circle at 50% 50%, var(--colorNeutralBackground2) 0%, transparent 70%)",
      opacity: 0.3,
      pointerEvents: "none",
    },
  },
  contentBody: {
    flex: 1,
    minHeight: 0,
    position: "relative",
    overflow: "hidden",
  },
  openConsoleButton: {
    // 增加一个明显的样式区分，或者保持 consistency
  }
});

const MainContent: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();
  const currentView = useAppStore((state) => state.currentView);
  const setCurrentView = useAppStore((state) => state.setCurrentView);
  const config = useAppStore((state) => state.config);
  const setStatusBarMessage = useAppStore((state) => state.setStatusBarMessage);
  const isWirelessDebuggingDialogOpen = useAppStore((state) => state.isWirelessDebuggingDialogOpen);
  const setWirelessDebuggingDialogOpen = useAppStore((state) => state.setWirelessDebuggingDialogOpen);
  const setCommandLineModalOpen = useAppStore((state) => state.setCommandLineModalOpen);
  const setLogsModalOpen = useAppStore((state) => state.setLogsModalOpen);
  const setDeviceSelectionModalOpen = useAppStore((state) => state.setDeviceSelectionModalOpen);
  const isSidebarCollapsed = useAppStore((state) => state.isSidebarCollapsed);
  const setSidebarCollapsed = useAppStore((state) => state.setSidebarCollapsed);

  const selectedDevice = useDeviceStore((state) => state.selectedDevice);
  const devices = useDeviceStore((state) => state.devices);
  const selectDevice = useDeviceStore((state) => state.selectDevice);

  const reduceMotion = useThemeStore((state) => state.reduceMotion);
  const showConfetti = useThemeStore((state) => state.showConfetti);

  // 启动时按显示设置「默认折叠侧栏」应用一次；只改折叠状态，不动侧栏结构与导航层级
  const defaultCollapseAppliedRef = useRef(false);
  useEffect(() => {
    if (defaultCollapseAppliedRef.current) return;
    defaultCollapseAppliedRef.current = true;
    if (useThemeStore.getState().defaultCollapseSidebar) {
      setSidebarCollapsed(true);
    }
  }, [setSidebarCollapsed]);

  const tabs = [
    {
      id: "home" as AppView,
      label: t("sidebar.home"),
      icon: <Home24Regular />,
    },
    {
      id: "adb-zone" as AppView,
      label: t("sidebar.system_zone"),
      icon: <Code24Regular />,
    },
    {
      id: "flash-zone" as AppView,
      label: t("sidebar.flash_zone"),
      icon: <CloudArrowUp24Regular />,
    },
    {
      id: "root" as AppView,
      label: t("sidebar.root_zone", "Root 专区"),
      icon: <Flash24Regular />,
    },
    {
      id: "online-resources" as AppView,
      label: t("sidebar.online_resources"),
      icon: <CloudArrowDown24Regular />,
    },
    {
      id: "settings" as AppView,
      label: t("sidebar.settings"),
      icon: <Settings24Regular />,
    },
  ];
  const { startScanning, stopScanning, refreshDeviceInfo } = useDeviceService();
  const prevConnectedCount = useRef<number>(0);
  const isOpeningWindowRef = useRef(false);

  // 版本检查相关状态
  const [triggerVersionCheck, setTriggerVersionCheck] = useState(false);
  const [updateCheckCompleted, setUpdateCheckCompleted] = useState(false);

  // 设备互联中心总开关：关闭时不渲染底部入口（后端同时停用热键与局域网发现）
  const companionEnabled = useCompanionStore((s) => s.enabled);
  const companionLoaded = useCompanionStore((s) => s.loaded);
  const loadCompanionEnabled = useCompanionStore((s) => s.load);
  useEffect(() => {
    loadCompanionEnabled();
  }, [loadCompanionEnabled]);
  const showCompanionEntry = companionLoaded && companionEnabled;

  // 离线弹窗状态
  const [isOfflineDialogOpen, setIsOfflineDialogOpen] = useState(false);

  // 未授权弹窗状态
  const [isUnauthorizedDialogOpen, setIsUnauthorizedDialogOpen] =
    useState(false);

  // 全局设备扫描 - 根据配置控制是否启用和扫描间隔
  useEffect(() => {
    if (config.autoDetectDevices) {
      // startScanning 内部已有 isScanningNow 检查，不会重复启动
      startScanning();
    } else {
      stopScanning();
    }
    // 页面内保持扫描运行，不随 useEffect 清理而停止
  }, [
    config.autoDetectDevices,
    config.scanInterval,
    startScanning,
    stopScanning,
  ]);

  // 监听设备状态变化，检测离线和未授权设备
  useEffect(() => {
    if (selectedDevice) {
      if (selectedDevice.mode === "offline") {
        setIsOfflineDialogOpen(true);
        setStatusBarMessage({
          type: "warning",
          message: t("status.device_offline"),
        });
      } else if (selectedDevice.mode === "unauthorized") {
        setIsUnauthorizedDialogOpen(true);
        setStatusBarMessage({
          type: "warning",
          message: t("status.device_unauthorized"),
        });
      }
    }
  }, [selectedDevice, setStatusBarMessage, t]);

  // 监听设备连接/断开，提示状态栏消息
  useEffect(() => {
    const connectedCount = devices.filter((d) => d.connected).length;
    const prev = prevConnectedCount.current;

    if (prev === 0 && connectedCount > 0) {
      // 首次检测到设备
      setStatusBarMessage({
        type: "success",
        message:
          connectedCount === 1
            ? t("status.device_detected_single")
            : t("status.device_detected_multiple", { count: connectedCount }),
      });
    } else if (prev > 0 && connectedCount === 0) {
      // 所有设备断开
      setStatusBarMessage({
        type: "warning",
        message: t("status.device_disconnected"),
      });
    } else if (connectedCount < prev && connectedCount > 0) {
      // 有设备断开但仍有设备连接
      setStatusBarMessage({
        type: "warning",
        message: t("status.device_disconnected_some"),
      });
    } else if (connectedCount > prev && prev > 0) {
      // 新增设备连接
      setStatusBarMessage({
        type: "success",
        message: t("status.device_new_connected"),
      });
    }

    prevConnectedCount.current = connectedCount;
  }, [devices, setStatusBarMessage, t]);

  // 当选择设备时自动获取设备属性
  useEffect(() => {
    if (
      selectedDevice &&
      selectedDevice.connected &&
      !selectedDevice.properties
    ) {
      setStatusBarMessage({
        type: "info",
        message: t("status.fetching_device_info"),
      });
      refreshDeviceInfo(selectedDevice.serial);
    }
  }, [selectedDevice, refreshDeviceInfo, setStatusBarMessage, t]);

  // 用户行为追踪 - 在MainContent组件挂载时发送使用数据（备用方案）
  useEffect(() => {
    const trackMainContentEntry = async () => {
      // 启动流程已经处理了 trackMainPageEntry
      logService.debug(" MainContent 已挂载", 'MainContent');
    };

    logService.debug(" MainContent useEffect 被触发", 'MainContent');
    trackMainContentEntry();

    // 标记进入主页面
    sessionStorage.setItem("app_entrance_celebration_done", "true");
  }, []);

  // 系统托盘初始化 - 单例模式管理，确保只在应用启动时初始化一次
  useEffect(() => {
    const initializeSystemTray = async () => {
      try {
        await systemTrayService().ensureMainWindowCloseInterceptor();
        // 检查是否已经初始化，避免重复初始化
        if (
          !systemTrayManager.isReady() &&
          !systemTrayManager.isInitializingNow()
        ) {
          await systemTrayManager.initialize({
            systemTrayEnabled: config.systemTrayEnabled,
            minimizeToTrayOnClose: config.minimizeToTrayOnClose,
          });
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        logService.error("系统托盘初始化失败:", 'MainContent', error);
      }
    };

    initializeSystemTray();

    // 清理函数
    return () => {
      // 注意：这里不清理托盘，因为托盘应该在应用生命周期内保持存在
      // 只有在应用退出时才需要清理托盘
    };
  }, [config.systemTrayEnabled, config.minimizeToTrayOnClose]); // 只在组件挂载时执行一次

  // 监听配置变化，更新系统托盘行为
  useEffect(() => {
    const updateTrayConfig = async () => {
      try {
        await systemTrayManager.updateConfig({
          systemTrayEnabled: config.systemTrayEnabled,
          minimizeToTrayOnClose: config.minimizeToTrayOnClose,
        });
      } catch (error) {
        // eslint-disable-next-line no-console
        logService.error("更新系统托盘配置失败:", 'MainContent', error);
      }
    };

    updateTrayConfig();
  }, [config.systemTrayEnabled, config.minimizeToTrayOnClose]);

  // 进入主页面时不再自动触发版本检查，除非确实没有完成（这已经在 StartupFlow 处理）
  useEffect(() => {
    // 这里仅作为兜底，如果因为某些原因 StartupFlow 没完成检查
    if (!updateCheckCompleted) {
      const timer = setTimeout(() => {
        // 如果是生产环境且未完成检查，则触发一次
        // 但建议保持手动触发或依赖 StartupFlow
        // console.log(" 开始自动检测更新...");
        // setTriggerVersionCheck(true);
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [updateCheckCompleted]);

  // 处理版本检查完成
  const handleUpdateCheckComplete = () => {
    // eslint-disable-next-line no-console
    logService.debug(" 版本检查完成", 'MainContent');
    setUpdateCheckCompleted(true);
    setTriggerVersionCheck(false);
  };

  const handleTabSelect = useCallback(
    (_event: SelectTabEvent, data: SelectTabData) => {
      const value = data.value as AppView;
      if (value === "settings") {
        void openSettingsWindow();
        return;
      }
      if (value && value !== currentView) {
        setCurrentView(value);
      }
    },
    [currentView, setCurrentView],
  );

  const openDeviceSelectionWindow = useCallback(() => {
    setDeviceSelectionModalOpen(true);
  }, [setDeviceSelectionModalOpen]);

  const openConsoleWindow = useCallback((tab: 'logs' | 'command-line') => {
    if (tab === 'command-line') {
      void openCommandLineWindow();
    } else {
      setCurrentView('logs');
    }
  }, [setCurrentView]);

  // 旧版本持久化的二级视图（设置 / AI / 命令行）迁移为独立窗口
  const legacyViewRedirectedRef = useRef(false);
  useEffect(() => {
    if (legacyViewRedirectedRef.current) return;
    if (currentView === "settings" || currentView === "ai-chat" || currentView === "command-line") {
      legacyViewRedirectedRef.current = true;
      if (currentView === "settings") void openSettingsWindow();
      else if (currentView === "ai-chat") void openAIChatWindow();
      else void openCommandLineWindow();
      setCurrentView("home");
    }
  }, [currentView, setCurrentView]);

  useEffect(() => {
    let unlisten1: (() => void) | undefined;
    let unlisten2: (() => void) | undefined;
    let unlisten3: (() => void) | undefined;
    let cancelled = false;

    import("@tauri-apps/api/event").then(({ listen }) => {
      if (cancelled) return;

      listen("open-command-line-modal", () => {
        void openCommandLineWindow();
      }).then((fn) => {
        if (cancelled) fn();
        else unlisten1 = fn;
      }).catch((error) => { logService.error("未处理的异步操作失败", "MainContent", error instanceof Error ? error : { error: String(error) }); });

      listen("execute-command-from-ai", () => {
        void openCommandLineWindow();
      }).then((fn) => {
        if (cancelled) fn();
        else unlisten2 = fn;
      }).catch((error) => { logService.error("未处理的异步操作失败", "MainContent", error instanceof Error ? error : { error: String(error) }); });

      listen("open-logs-modal", () => {
        setCurrentView("logs");
      }).then((fn) => {
        if (cancelled) fn();
        else unlisten3 = fn;
      }).catch((error) => { logService.error("未处理的异步操作失败", "MainContent", error instanceof Error ? error : { error: String(error) }); });
    }).catch((error) => { logService.error("未处理的异步操作失败", "MainContent", error instanceof Error ? error : { error: String(error) }); });

    return () => {
      cancelled = true;
      if (unlisten1) unlisten1();
      if (unlisten2) unlisten2();
      if (unlisten3) unlisten3();
    };
  }, [setCurrentView]);

  useEffect(() => {
    (window as any).openDeviceSelectionWindow = openDeviceSelectionWindow;
    (window as any).openConsoleWindow = openConsoleWindow;
    return () => {
      delete (window as any).openDeviceSelectionWindow;
      delete (window as any).openConsoleWindow;
    };
  }, [openDeviceSelectionWindow, openConsoleWindow]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handleDeviceSelect = useCallback((device: any) => {
    selectDevice(device);
  }, [selectDevice]);

  const getDeviceMode = () => {
    switch (selectedDevice.mode) {
      case "sys":
        return t("device_mode.system");
      case "rec":
        return t("device_mode.recovery");
      case "fastboot":
        return t("device_mode.fastboot");
      case "fastbootd":
        return t("device_mode.fastbootd");
      case "sideload":
        return t("device_mode.sideload");
      case "edl":
        return t("device_mode.edl");
      case "unauthorized":
        return t("device_mode.unauthorized");
      case "offline":
        return t("device_mode.offline");
      default:
        return t("device_mode.unknown");
    }
  };

  const isWirelessConnection = () => {
    if (!selectedDevice) return false;
    // 如果序列号包含冒号或点号（IP地址特征），或者是无线调试特定的序列号格式，判定为无线
    return selectedDevice.serial.includes(':') || selectedDevice.serial.includes('.');
  };

  const getDeviceConnectionType = () => {
    if (!selectedDevice) return "";
    return isWirelessConnection() ? t('device_connection.wireless') : t('device_connection.wired');
  };

  const connectedDevices = devices.filter((d) => d.connected);

  // 自动选择第一个设备
  useEffect(() => {
    if (connectedDevices.length > 0 && !selectedDevice) {
      handleDeviceSelect(connectedDevices[0]);
    }
  }, [connectedDevices, selectedDevice, handleDeviceSelect]);

  const getDeviceName = () => {
    if (!selectedDevice) return "";
    if (
      selectedDevice.mode === "fastboot" ||
      selectedDevice.mode === "fastbootd"
    ) {
      return selectedDevice.properties?.productName || selectedDevice.serial;
    }
    return (
      selectedDevice.properties?.marketName ||
      selectedDevice.properties?.model ||
      selectedDevice.serial
    );
  };

  const getDeviceCodeName = () => {
    if (!selectedDevice) return "";
    if (
      selectedDevice.mode === "fastboot" ||
      selectedDevice.mode === "fastbootd"
    ) {
      return selectedDevice.properties?.productName || selectedDevice.serial;
    }
    return selectedDevice.properties?.deviceName || "";
  };

  const renderDeviceInfo = () => {
    if (connectedDevices.length === 0) {
      return (
        <div className={styles.deviceInfo} id="tour-device-info">
        <div
          className={styles.deviceInfoOverlay}
          onClick={openDeviceSelectionWindow}
        >
          <div className={styles.deviceInfoOverlayText}>
            {/* <Swap24Regular /> */}
            选择其他设备
          </div>
        </div>
          <div className={styles.deviceInfoContainer}>
            {/* 上半部分：左侧背景图片 + 右侧无设备提示 */}
            <div className={styles.deviceInfoTop}>
              {/* 左侧：设备状态图片 */}
              <div className={styles.deviceIconSection}>
                <img
                  src={UnlinkIcon}
                  alt="UnlinkIcon"
                  className={styles.deviceIconImage}
                />
              </div>

              {/* 右侧：无设备提示信息 */}
              <div className={styles.deviceTextInfo}>
                <div className={styles.noDeviceMessageSection}>
                  <Text className={styles.noDeviceTitle}>
                    {t("main.no_device_title")}
                  </Text>
                  <Text className={styles.noDeviceSubtitle}>
                    {t("main.no_device_desc")}
                  </Text>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (!selectedDevice) {
      return null;
    }

    const deviceIcon = getDeviceIcon(selectedDevice.mode);

    return (
      <div className={styles.deviceInfo} id="tour-device-info">
        <div
          className={styles.deviceInfoOverlay}
          onClick={openDeviceSelectionWindow}
        >
          <div className={styles.deviceInfoOverlayText}>
            {/* <Swap24Regular /> */}
            选择其他设备
          </div>
        </div>
        <div className={styles.deviceInfoContainer}>
          {/* 上半部分：左侧设备状态图片 + 右侧设备文字信息 */}
          <div className={styles.deviceInfoTop}>
            {/* 左侧：设备状态图片 */}
            <div className={styles.deviceIconSection}>
              <img
                src={deviceIcon}
                alt="Device Icon"
                className={styles.deviceIconImage}
              />
            </div>

            {/* 右侧：设备文字信息 */}
            <div className={styles.deviceTextInfo}>
              {/* 设备名称区域 */}
              <div className={styles.deviceStatusSection}>
                <Text className={styles.deviceName}>{getDeviceName()}</Text>

                {/* 设备代号作为副标题展示，不再占用独立徽章 */}
                {getDeviceCodeName() && (
                  <Text className={styles.deviceCodename}>{getDeviceCodeName()}</Text>
                )}
              </div>

              {/* 状态信息区域 */}
              <div className={styles.statusBadgeRow}>
                {/* 设备模式：中性 chip，避免与连接状态抢视觉 */}
                <Badge
                  appearance="tint"
                  color="subtle"
                  size="medium"
                  className={styles.compactBadge}
                >
                  {getDeviceMode()}
                </Badge>
                <Badge
                  appearance="tint"
                  color={isWirelessConnection() ? "success" : "informative"}
                  size="medium"
                  className={styles.compactBadge}
                >
                  {getDeviceConnectionType()}
                </Badge>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderContent = () => {
    switch (currentView) {
      case "home":
        return <HomePage />;
      case "adb-zone":
        return <AdbZonePanel />;
      case "flash-zone":
        return <FlashZonePanel />;
      case "root":
        return <RootPanel />;
      case "online-resources":
        return <OnlineZonePanel />;
      case "logs":
        return (
          <div style={{ height: "100%", width: "100%", overflow: "hidden" }}>
            <LogsPanel />
          </div>
        );
      default:
        return <HomePage />;
    }
  };

  return (
    <div className={`${styles.container} admt-main-shell startup-optimized`}>
      <div className={mergeClasses(styles.sidebar, isSidebarCollapsed && styles.sidebarCollapsed, "admt-sidebar", "sidebar-enter")}>
        {/* 顶部折叠与品牌微栏 */}
        <div className={isSidebarCollapsed ? styles.sidebarHeaderBarCollapsed : styles.sidebarHeaderBar}>
          {!isSidebarCollapsed && (
            <div className={styles.sidebarBrandWrap}>
              <span className={styles.sidebarBrandName}>{t("sidebar.control_center", "控制中心")}</span>
            </div>
          )}
          <Tooltip content={isSidebarCollapsed ? "展开侧边栏" : "收起侧边栏"} relationship="label" positioning={isSidebarCollapsed ? "after" : "below"}>
            <button
              type="button"
              id="tour-sidebar-collapse"
              className={styles.sidebarCollapseBtn}
              onClick={() => setSidebarCollapsed(!isSidebarCollapsed)}
              aria-label={isSidebarCollapsed ? "展开侧边栏" : "收起侧边栏"}
            >
              {isSidebarCollapsed ? <PanelLeftExpand24Regular /> : <PanelLeftContract24Regular />}
            </button>
          </Tooltip>
        </div>

        {/* 设备信息区域 */}
        {isSidebarCollapsed ? (
          <div className={styles.deviceInfoCollapsed} id="tour-device-info">
            <Tooltip
              content={
                selectedDevice
                  ? `${getDeviceName()} (${selectedDevice.mode}) - 点击切换设备`
                  : "未连接设备 - 点击查看或扫描设备"
              }
              relationship="label"
              positioning="after"
            >
              <div
                className={styles.deviceIconSectionCollapsed}
                onClick={openDeviceSelectionWindow}
              >
                <img
                  src={selectedDevice ? getDeviceIcon(selectedDevice.mode) : UnlinkIcon}
                  alt="Device Icon"
                  className={styles.deviceIconImageCollapsed}
                />
                {selectedDevice && (
                  <span
                    className={styles.deviceStatusDot}
                    style={{
                      backgroundColor:
                        selectedDevice.mode === "sys"
                          ? "#10b981"
                          : selectedDevice.mode === "fastboot" || selectedDevice.mode === "fastbootd"
                          ? "#3b82f6"
                          : selectedDevice.mode === "rec"
                          ? "#f59e0b"
                          : "#ef4444",
                    }}
                  />
                )}
              </div>
            </Tooltip>
          </div>
        ) : (
          renderDeviceInfo()
        )}

        {/* 标签列表 */}
        <TabList
          id="tour-nav-tabs"
          selectedValue={tabs.some((tab) => tab.id === currentView) ? currentView : "__none__"}
          onTabSelect={handleTabSelect}
          className={mergeClasses(styles.tabList, isSidebarCollapsed && styles.tabListCollapsed)}
          vertical // 设置为垂直模式
        >
          {tabs.map((tab) => (
            <Tooltip
              key={tab.id}
              content={tab.label}
              relationship="label"
              visible={isSidebarCollapsed ? undefined : false}
              positioning="after"
            >
              <Tab
                id={`tour-tab-${tab.id}`}
                value={tab.id}
                icon={tab.icon}
                className={mergeClasses(styles.tab, isSidebarCollapsed && styles.tabCollapsed)}
              >
                {!isSidebarCollapsed && tab.label}
              </Tab>
            </Tooltip>
          ))}
        </TabList>

        <div className={mergeClasses(styles.toolGroup, isSidebarCollapsed && styles.toolGroupCollapsed)}>
          {/* 设备互联中心入口（独立悬浮窗；总开关关闭后整体隐藏） */}
          {showCompanionEntry && (
            <Tooltip content={t("sidebar.companion", "设备互联中心")} relationship="label" visible={isSidebarCollapsed ? undefined : false} positioning="after">
              <div
                className={mergeClasses(styles.toolTile, isSidebarCollapsed && styles.toolTileCollapsed)}
                onClick={() => {
                  toggleCompanionWindow().catch((error) => {
                    logService.error("打开设备互联中心失败", "MainContent", error instanceof Error ? error : { error: String(error) });
                  });
                }}
                title={isSidebarCollapsed ? undefined : t("sidebar.companion", "设备互联中心")}
                id="tour-companion-button"
              >
                <PhoneDesktop24Regular />
                {!isSidebarCollapsed && <Text>{t("sidebar.companion", "设备互联中心")}</Text>}
              </div>
            </Tooltip>
          )}

          {/* AI 助手入口 */}
          <Tooltip content={t("main.ai_assistant", "AI 智能助手")} relationship="label" visible={isSidebarCollapsed ? undefined : false} positioning="after">
            <div
              className={mergeClasses(styles.toolTile, isSidebarCollapsed && styles.toolTileCollapsed)}
              onClick={() => { void openAIChatWindow(); }}
              title={isSidebarCollapsed ? undefined : t("main.ai_assistant", "AI 智能助手")}
              id="tour-ai-button"
            >
              <Bot24Regular />
              {!isSidebarCollapsed && <Text>{t("main.ai_assistant", "AI 智能助手")}</Text>}
            </div>
          </Tooltip>

          {/* 命令行与日志入口 */}
          <div className={mergeClasses(styles.toolItems, isSidebarCollapsed && styles.toolItemsCollapsed)}>
            {/* 命令行入口 */}
            <Tooltip content={t("main.command_line")} relationship="label" visible={isSidebarCollapsed ? undefined : false} positioning="after">
              <div
                className={mergeClasses(styles.toolTile, isSidebarCollapsed && styles.toolTileCollapsed)}
                onClick={() => { void openCommandLineWindow(); }}
                title={isSidebarCollapsed ? undefined : t("main.command_line")}
                id="tour-command-line"
              >
                <Prompt24Regular />
                {!isSidebarCollapsed && <Text>{t("main.command_line")}</Text>}
              </div>
            </Tooltip>
            {/* 日志窗口入口 */}
            <Tooltip content={t("main.logs")} relationship="label" visible={isSidebarCollapsed ? undefined : false} positioning="after">
              <div
                className={mergeClasses(
                  styles.toolTile,
                  isSidebarCollapsed && styles.toolTileCollapsed,
                  currentView === "logs" && styles.toolTileSelected
                )}
                onClick={() => setCurrentView("logs")}
                title={isSidebarCollapsed ? undefined : t("main.logs")}
                id="tour-logs"
              >
                <Notepad24Regular />
                {!isSidebarCollapsed && <Text>{t("main.logs")}</Text>}
              </div>
            </Tooltip>
          </div>
        </div>
      </div>

      <div
        className={`${styles.content} admt-content main-content-enter`}
        id="tour-main-content"
      >
        {/* 环境检测横幅放在内容区顶部，避免在横向 flex 容器中被挤成右侧整列 */}
        <EnvCheckBanner />
        <div className={styles.contentBody}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={currentView}
              initial={reduceMotion ? false : { opacity: 0, x: 8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduceMotion ? { opacity: 1, x: 0 } : { opacity: 0, x: -8 }}
              transition={{
                duration: reduceMotion ? 0 : 0.15,
                ease: "easeOut"
              }}
              style={{ width: "100%", height: "100%", overflow: "hidden" }}
            >
              <React.Suspense fallback={<PanelFallback />}>
                {renderContent()}
              </React.Suspense>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {/* 版本检查组件 - 隐藏但功能完整 */}
      <VersionChecker
        triggerCheck={triggerVersionCheck}
        onCheckUpdate={() => { /* noop */ }}
        onUpdateFound={(result) => {
          // eslint-disable-next-line no-console
          logService.debug(" 发现新版本:", 'MainContent', result);
          handleUpdateCheckComplete();
        }}
        onNoUpdate={(currentVersion) => {
          // eslint-disable-next-line no-console
          logService.debug(" 当前已是最新版本:", 'MainContent', currentVersion);
          handleUpdateCheckComplete();
        }}
        onError={(error) => {
          // eslint-disable-next-line no-console
          logService.error(" 版本检查失败:", 'MainContent', error);
          handleUpdateCheckComplete();
        }}
        showStatusMessage={false} // 不显示状态消息，避免干扰用户
      />

      {/* 离线设备提示弹窗 */}
      <Dialog
        onOpenChange={(isOpen) => setIsOfflineDialogOpen(!!isOpen)}
        open={isOfflineDialogOpen}
      >
        <DialogSurface>
          <DialogBody>
            <DialogTitle>{t("main.device_offline_title")}</DialogTitle>
            <DialogContent>
              <p>{t("main.device_offline_desc")}</p>
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setIsOfflineDialogOpen(false)}
              >
                {t("main.i_know")}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* 未授权设备提示弹窗 */}
      <Dialog
        onOpenChange={(isOpen) => setIsUnauthorizedDialogOpen(!!isOpen)}
        open={isUnauthorizedDialogOpen}
      >
        <DialogSurface>
          <DialogBody>
            <DialogTitle>{t("main.device_unauthorized_title")}</DialogTitle>
            <DialogContent>
              <p>{t("main.device_unauthorized_desc")}</p>
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setIsUnauthorizedDialogOpen(false)}
              >
                {t("main.i_know")}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
      {/* 全局随机无线调试弹窗 */}
      <Dialog 
        open={isWirelessDebuggingDialogOpen} 
        onOpenChange={(event, data) => setWirelessDebuggingDialogOpen(data.open)}
        modalType="modal"
      >
        <DialogSurface style={{ maxWidth: '640px', width: '90vw' }}>
          <DialogBody>
            <DialogTitle action={<Button appearance="subtle" aria-label={t('common.close')} icon={<Dismiss24Regular />} onClick={() => setWirelessDebuggingDialogOpen(false)} />}>
              {t('wireless.title')}
            </DialogTitle>
            <DialogContent>
              <React.Suspense fallback={<PanelFallback />}>
                <WirelessDebuggingPanel 
                  device={selectedDevice} 
                  onAdbRequired={() => {
                    setWirelessDebuggingDialogOpen(false);
                    setStatusBarMessage({
                      type: "warning",
                      message: t('adb.adb_mode_required_desc'),
                    });
                  }} 
                />
              </React.Suspense>
            </DialogContent>
          </DialogBody>
        </DialogSurface>
      </Dialog>
      {/* 设备选择模态弹窗与自动镜像 */}
      <DeviceSelectionModal />
      <AutoMirrorManager />
    </div>
  );
};

export default MainContent;
