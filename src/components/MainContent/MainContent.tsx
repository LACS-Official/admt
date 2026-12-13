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


// 动态懒加载非首屏重型子面板，降低首屏体积并提升启动性能
const AdbZonePanel = React.lazy(() => import("../AdbTools/AdbZonePanel"));
const FlashZonePanel = React.lazy(() => import("../FlashZone/FlashZonePanel"));
const RootPanel = React.lazy(() => import("../Root/RootPanel"));
const OnlineZonePanel = React.lazy(() => import("../OnlineResources/OnlineZonePanel"));
const SettingsPanel = React.lazy(() => import("../Settings/SettingsPanel"));
const CommandExecutePanel = React.lazy(() => import("../Others/CommandExecutePanel"));
const LogsPanel = React.lazy(() => import("../Others/LogsPanel"));
const AIChatPanel = React.lazy(() => import("../Console/AIChatPanel"));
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
    backgroundColor: "var(--colorNeutralBackground1)",
    gap: "1px", // 添加分隔线效果
  },
  sidebar: {
    width: "180px", 
    minWidth: "180px",
    maxWidth: "250px",
    backgroundColor: "var(--colorNeutralBackground2)", 
    borderRight: "1px solid var(--colorNeutralStroke2)", 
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
    padding: "8px 0 16px 0",
    alignItems: "center",
  },
  tabCollapsed: {
    width: "42px",
    minWidth: "42px",
    maxWidth: "42px",
    height: "40px",
    minHeight: "40px",
    padding: "0",
    justifyContent: "center",
    "& .fui-Tab__icon": {
      marginRight: "0 !important",
      fontSize: "18px",
    },
  },
  buttonGroupContainerCollapsed: {
    padding: "8px 6px",
    alignItems: "center",
  },
  aiActionButtonCollapsed: {
    width: "42px",
    minWidth: "42px",
    maxWidth: "42px",
    height: "40px",
    padding: "0",
    justifyContent: "center",
  },
  consoleButtonGroupCollapsed: {
    flexDirection: "column",
    gap: "6px",
    alignItems: "center",
  },
  actionButtonCollapsed: {
    width: "42px",
    minWidth: "42px",
    maxWidth: "42px",
    height: "40px",
    padding: "0",
    justifyContent: "center",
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
    backdropFilter: "blur(10px)", // 毛玻璃效果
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
    backgroundColor: "var(--colorNeutralBackground2)",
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
    fontSize: "12px", // 进一步减小字体
    color: "var(--colorNeutralForeground3)",
    lineHeight: "1.1",
    maxWidth: "100%",
    wordBreak: "break-word",
    overflowWrap: "break-word",
    display: "-webkit-box",
    WebkitLineClamp: 1,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
    fontFamily: "monospace",
    marginTop: "4px", // 增加顶部间距
  },
  deviceStatusSection: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  },
  statusBadgeRow: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    minWidth: 0,
    marginTop: "4px", // 增加顶部间距
  },
  statusLabel: {
    fontSize: "9px",
    color: "var(--colorNeutralForeground2)",
    minWidth: "24px",
    flexShrink: 0,
  },
  compactBadge: {
    fontSize: "10px", // 稍微增大字体
    padding: "3px 6px", // 增加内边距
    minHeight: "18px", // 增加高度
    borderRadius: "var(--admt-radius-control)", // 更圆润的边角
    fontWeight: "500", // 增加字重
    boxShadow: "0 1px 3px rgba(0, 0, 0, 0.1)", // 添加微妙阴影
    width: "80px", // 自适应宽度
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
    padding: "8px 10px 16px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "8px",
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
    padding: "10px 12px", // Increased padding for better touch targets
    borderRadius: "var(--admt-radius-control)",
    minHeight: "42px", // Increased height for better visibility
    maxWidth: "92%",
    fontSize: "12px",
    fontWeight: "500",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)", // Smoother transition
    position: "relative",
    backgroundColor: "var(--colorNeutralBackground1)",
    color: "var(--colorNeutralForeground2)",
    cursor: "pointer",
    overflow: "hidden",
    boxSizing: "border-box",
    border: "1px solid transparent",

    // Icon styles
    "& .fui-Tab__icon": {
      color: "var(--colorNeutralForeground3)",
      fontSize: "16px", // Slightly larger icons
      marginRight: "8px",
      transition: "all 0.2s ease",
      flexShrink: 0,
    },

    // Hover state
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
      color: "var(--colorNeutralForeground1)",

      "& .fui-Tab__icon": {
        color: "var(--colorBrandForeground1)",
      },
    },

    // Selected state
    "&[aria-selected='true']": {
      backgroundColor: "var(--colorBrandBackground2)",
      color: "var(--colorBrandForeground1)",
      border: "1px solid var(--colorBrandStroke2)",
      fontWeight: "600",

      "& .fui-Tab__icon": {
        color: "var(--colorBrandForeground1)",
      },

      // Left indicator for selected tab
      "&::before": {
        content: '""',
        position: "absolute",
        left: "0",
        top: "50%",
        transform: "translateY(-50%)",
        width: "4px",
        height: "70%",
        backgroundColor: "var(--colorBrandForeground1)",
        borderRadius: "0 var(--admt-radius-fine) var(--admt-radius-fine) 0",
        transition: "all 0.3s ease",
      },

      // Add subtle pulse animation on selection
      "@media (prefers-reduced-motion: no-preference)": {
        animation: "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
      },
    },

    // 简化活跃状态
    "&:active": {
      transform: "scale(0.98)",
    },
  },
  buttonGroupContainer: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    padding: "8px 10px 10px 10px",
    borderTop: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground1)",
    boxSizing: "border-box",
  },
  aiActionButton: {
    width: "100%",
    height: "40px",
    fontSize: "12px",
    fontWeight: "600",
    borderRadius: "var(--admt-radius-control)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    transition: "all 0.18s cubic-bezier(0.16, 1, 0.3, 1)",
    ...shorthands.border("1px", "solid", "var(--colorNeutralStroke2)"),
    backgroundColor: "var(--colorNeutralBackground2)",
    color: "var(--colorNeutralForeground1)",
    gap: "8px",
    boxSizing: "border-box",
    "&:hover": {
      backgroundColor: "var(--colorBrandBackground2)",
      color: "var(--colorBrandForeground1)",
      ...shorthands.borderColor("var(--colorBrandStroke2)"),
    },
    "&:active": {
      transform: "scale(0.98)",
    },
  },
  aiActionButtonSelected: {
    backgroundColor: "var(--colorBrandBackground2)",
    color: "var(--colorBrandForeground1)",
    ...shorthands.borderColor("var(--colorBrandStroke1)"),
    fontWeight: "600",
  },
  consoleButtonGroup: {
    display: "flex",
    gap: "6px",
    width: "100%",
  },
  actionButton: {
    flex: 1,
    height: "40px",
    fontSize: "12px",
    fontWeight: "500",
    borderRadius: "var(--admt-radius-control)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    transition: "all 0.18s cubic-bezier(0.16, 1, 0.3, 1)",
    ...shorthands.border("1px", "solid", "var(--colorNeutralStroke2)"),
    backgroundColor: "var(--colorNeutralBackground2)",
    color: "var(--colorNeutralForeground2)",
    gap: "6px",
    boxSizing: "border-box",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
      color: "var(--colorNeutralForeground1)",
      ...shorthands.borderColor("var(--colorNeutralStroke1)"),
    },
    "&:active": {
      transform: "scale(0.98)",
    },
  },
  // 设备互联中心入口与底部其他按钮保持统一高度。
  // 注意：这里复用了 actionButton，而它带有 flex:1（在横向按钮组里用于等宽），
  // 在纵向容器里会把 flex-basis 压成 0，导致高度塌陷、与其它按钮不齐，
  // 因此必须显式改成 flex:0 0 auto，让 height:40px 真正生效。
  companionButton: {
    height: "40px",
    flex: "0 0 auto",
  },
  companionButtonCollapsed: {
    height: "40px",
    flex: "0 0 auto",
  },
  actionButtonSelected: {
    backgroundColor: "var(--colorBrandBackground2)",
    color: "var(--colorBrandForeground1)",
    ...shorthands.borderColor("var(--colorBrandStroke1)"),
    fontWeight: "600",
  },
  content: {
    flex: 1,
    overflow: "hidden",
    backgroundColor: "var(--colorNeutralBackground2)",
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

  const showConfetti = useThemeStore((state) => state.showConfetti);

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
      label: t("sidebar.root_zone", "Root专区"),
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
      if (data.value && data.value !== currentView) {
        setCurrentView(data.value as AppView);
      }
    },
    [currentView, setCurrentView],
  );

  const openDeviceSelectionWindow = useCallback(() => {
    setDeviceSelectionModalOpen(true);
  }, [setDeviceSelectionModalOpen]);

  const openConsoleWindow = useCallback((tab: 'logs' | 'command-line') => {
    if (tab === 'command-line') {
      setCurrentView('command-line');
    } else {
      setCurrentView('logs');
    }
  }, [setCurrentView]);

  useEffect(() => {
    let unlisten1: (() => void) | undefined;
    let unlisten2: (() => void) | undefined;
    let unlisten3: (() => void) | undefined;
    let cancelled = false;

    import("@tauri-apps/api/event").then(({ listen }) => {
      if (cancelled) return;

      listen("open-command-line-modal", () => {
        setCurrentView("command-line");
      }).then((fn) => {
        if (cancelled) fn();
        else unlisten1 = fn;
      }).catch((error) => { logService.error("未处理的异步操作失败", "MainContent", error instanceof Error ? error : { error: String(error) }); });

      listen("execute-command-from-ai", () => {
        setCurrentView("command-line");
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

  const getDeviceConnectionType = () => {
    if (!selectedDevice) return "";
    // 如果序列号包含冒号或点号（IP地址特征），或者是无线调试特定的序列号格式，判定为无线
    const isWireless = selectedDevice.serial.includes(':') || selectedDevice.serial.includes('.');
    return isWireless ? t('device_connection.wireless') : t('device_connection.wired');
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
                {/* 设备序列号 */}
                <Text className={styles.deviceName}>{getDeviceName()}</Text>

                {/* 设备代号 */}
                {selectedDevice.properties?.deviceName && (
                  <Badge
                    appearance="tint"
                    color="brand"
                    size="medium"
                    className={styles.compactBadge}
                  >
                    {getDeviceCodeName()}
                  </Badge>
                )}
              </div>

              {/* 状态信息区域 */}
              <div className={styles.deviceStatusSection}>
                {/* 设备模式 */}
                <Badge
                  appearance="tint"
                  color="brand"
                  size="medium"
                  className={styles.compactBadge}
                >
                  {getDeviceMode()}
                </Badge>
                <Badge
                  appearance="tint"
                  color="brand"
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
      case "settings":
        return <SettingsPanel />;
      case "command-line":
        return (
          <div style={{ height: "100%", width: "100%", overflow: "hidden" }}>
            <CommandExecutePanel />
          </div>
        );
      case "logs":
        return (
          <div style={{ height: "100%", width: "100%", overflow: "hidden" }}>
            <LogsPanel />
          </div>
        );
      case "ai-chat":
        return (
          <div style={{ height: "100%", width: "100%", overflow: "hidden" }}>
            <AIChatPanel />
          </div>
        );
      default:
        return <HomePage />;
    }
  };

  return (
    <div className={`${styles.container} startup-optimized`}>
      <div className={mergeClasses(styles.sidebar, isSidebarCollapsed && styles.sidebarCollapsed, "sidebar-enter")}>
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
          <div className={styles.deviceInfoCollapsed} id="tour-device-info-collapsed">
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
          selectedValue={currentView}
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

        <div className={mergeClasses(styles.buttonGroupContainer, isSidebarCollapsed && styles.buttonGroupContainerCollapsed)}>
          {/* 设备互联中心按钮（独立悬浮窗；总开关关闭后整体隐藏） */}
          {showCompanionEntry && (
            <Tooltip content={t("sidebar.companion", "设备互联中心")} relationship="label" visible={isSidebarCollapsed ? undefined : false} positioning="after">
              <div
                className={mergeClasses(
                  styles.actionButton,
                  isSidebarCollapsed && styles.actionButtonCollapsed,
                  isSidebarCollapsed ? styles.companionButtonCollapsed : styles.companionButton
                )}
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

          {/* AI 助手按钮 */}
          <Tooltip content={t("main.ai_assistant", "AI 智能助手")} relationship="label" visible={isSidebarCollapsed ? undefined : false} positioning="after">
            <div
              className={mergeClasses(
                styles.aiActionButton,
                isSidebarCollapsed && styles.aiActionButtonCollapsed,
                currentView === "ai-chat" && styles.aiActionButtonSelected
              )}
              onClick={() => setCurrentView("ai-chat")}
              title={isSidebarCollapsed ? undefined : t("main.ai_assistant", "AI 智能助手")}
              id="tour-ai-button"
            >
              <Bot24Regular style={{ color: currentView === "ai-chat" ? "var(--colorBrandForeground1)" : undefined }} />
              {!isSidebarCollapsed && <Text>{t("main.ai_assistant", "AI 智能助手")}</Text>}
            </div>
          </Tooltip>

          {/* 命令行与日志按钮组 */}
          <div className={mergeClasses(styles.consoleButtonGroup, isSidebarCollapsed && styles.consoleButtonGroupCollapsed)}>
            {/* 命令行按钮 */}
            <Tooltip content={t("main.command_line")} relationship="label" visible={isSidebarCollapsed ? undefined : false} positioning="after">
              <div
                className={mergeClasses(
                  styles.actionButton,
                  isSidebarCollapsed && styles.actionButtonCollapsed,
                  currentView === "command-line" && styles.actionButtonSelected
                )}
                onClick={() => setCurrentView("command-line")}
                title={isSidebarCollapsed ? undefined : t("main.command_line")}
                id="tour-command-line"
              >
                <Prompt24Regular />
                {!isSidebarCollapsed && <Text>{t("main.command_line")}</Text>}
              </div>
            </Tooltip>
            {/* 日志窗口按钮 */}
            <Tooltip content={t("main.logs")} relationship="label" visible={isSidebarCollapsed ? undefined : false} positioning="after">
              <div
                className={mergeClasses(
                  styles.actionButton,
                  isSidebarCollapsed && styles.actionButtonCollapsed,
                  currentView === "logs" && styles.actionButtonSelected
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
        className={`${styles.content} main-content-enter`}
        id="tour-main-content"
      >
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={currentView}
            initial={{ opacity: 0, x: 8 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -8 }}
            transition={{
              duration: 0.15,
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

      {/* 环境检测横幅 */}
      <EnvCheckBanner />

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
