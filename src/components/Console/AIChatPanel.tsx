import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  makeStyles,
  shorthands,
  tokens,
  Button,
  Textarea,
  Text,
  Divider,
  mergeClasses,
  Tooltip,
  Spinner,
  Checkbox,
  Select,
  Badge,
  Dialog,
  DialogSurface,
  DialogBody,
  DialogTitle,
  DialogContent,
  DialogActions,
  Input,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
} from "@fluentui/react-components";
import { Add24Regular, Delete24Regular, History24Regular, Chat24Regular, Bot24Regular, Copy16Regular, Play24Regular, ArrowDownload24Regular, Sparkle24Regular, Sparkle20Regular, DismissCircle24Regular, Wrench24Regular, Server24Regular, Dismiss24Regular, Search24Regular, Settings24Regular, RecordStop20Regular, Camera24Regular, ShieldCheckmark24Regular, ShieldDismiss24Regular, ShieldError24Regular, Play16Regular, Checkmark16Regular, ChevronDown16Regular, ChevronRight16Regular, ArrowUp24Regular, Globe24Regular, Folder24Regular, DocumentText24Regular, WindowDevTools24Regular, PanelLeftContract24Regular, PanelLeftExpand24Regular, PanelRightContract24Regular, DocumentBulletList24Regular, Image24Regular, FolderZip24Regular, Document24Regular, Code24Regular } from "@fluentui/react-icons";
import { admtLogo64 } from "../../assets/icons";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslation } from "react-i18next";
import { useAIChatStore, type Message as ChatMessage } from "../../stores/aiChatStore";
import { useAppStore } from "../../stores/appStore";
import { logService } from "../../services/logService";
import { aiService, ChatToolCall } from "../../services/aiService";
import {ADMT_BUILTIN_MCP_TOOLS, PRESET_AI_SKILLS, AISkillResource, McpToolDefinition, getToolsForSkill} from "../../stores/mcpStore";
import { executeMcpTool } from "../../services/mcpExecutor";
import { listen } from "@tauri-apps/api/event";
import { save, open } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import { openCommandLineWindow, openLogsWindow, openSettingsWindow } from "../../services/windowManagerService";
import { useDeviceStore } from "../../stores/deviceStore";
import { useDeviceService } from "../../services/deviceService";
import { invoke } from "@tauri-apps/api/core";
import { buildToolRunPlan, getToolCallName, type ToolRunGroup } from "../../utils/chatToolRunUtils";
import { sumTokenUsages } from "../../utils/tokenUsage";
import { extractArtifactPathsFromMessages } from "../../utils/chatArtifacts";
import {
  sanitizeAgentHistory,
  formatToolResultContent,
  DEFAULT_TOOL_RESULT_MAX_CHARS,
  DEFAULT_AGENT_MAX_MESSAGES,
  DEFAULT_AGENT_HISTORY_MAX_CHARS,
} from "../../utils/aiAgentLoopUtils";
import { generateRecommendedPlans, type RecommendedPlan, type RecommendationTopic } from "../../services/aiRecommendationService";

const formatTokenCount = (value: number): string => {
  if (!Number.isFinite(value)) return "0";
  return Math.max(0, Math.round(value)).toLocaleString("en-US");
};

interface AiArtifactInfo {
  name: string;
  path: string;
  size: number;
  modified: number;
  ext: string;
  source: string;
}

interface AiArtifactsPayload {
  workspaceDir: string;
  artifacts: AiArtifactInfo[];
}

const formatFileSize = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
};

const useStyles = makeStyles({
  container: {
    display: "flex",
    height: "100%",
    width: "100%",
    backgroundColor: "var(--colorNeutralBackground1)",
    overflow: "hidden",
  },
  aiSidebar: {
    width: "232px",
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    backgroundColor: "var(--colorNeutralBackground2)",
    borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
    minHeight: 0,
    overflow: "hidden",
    transition: "width 0.18s ease",
  },
  aiSidebarCollapsed: {
    width: "0px",
    borderLeft: "none",
  },
  sidebarTabBar: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    padding: "0 8px",
    height: "48px",
    boxSizing: "border-box",
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    flexShrink: 0,
  },
  sidebarTab: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    alignItems: "center",
    gap: "6px",
    padding: "0 4px",
    height: "28px",
    borderRadius: "6px",
    backgroundColor: "transparent",
    border: "none",
    boxShadow: "none",
    fontSize: "12px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground1)",
  },
  sidebarNav: {
    padding: "4px 8px 6px",
    display: "flex",
    flexDirection: "column",
    gap: "1px",
    flexShrink: 0,
  },
  sidebarNavItem: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "6px 10px",
    borderRadius: "6px",
    fontSize: "12px",
    color: "var(--colorNeutralForeground2)",
    cursor: "pointer",
    userSelect: "none",
    transition: "background-color 0.12s ease",
    ":hover": {
      backgroundColor: "var(--colorNeutralBackground3)",
      color: "var(--colorNeutralForeground1)",
    },
  },
  sidebarSection: {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    padding: "2px 8px 8px",
    display: "flex",
    flexDirection: "column",
  },
  sidebarSectionHeader: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    padding: "4px 8px",
    borderRadius: "6px",
    fontSize: "11px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground3)",
    cursor: "pointer",
    userSelect: "none",
    ":hover": {
      backgroundColor: "var(--colorNeutralBackground3)",
    },
  },
  tokenCard: {
    margin: "0 8px 6px",
    padding: "6px 10px",
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    flexShrink: 0,
    borderRadius: "var(--admt-radius-control)",
    backgroundColor: "var(--colorNeutralBackground1)",
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    fontSize: "11px",
    lineHeight: "16px",
    color: "var(--colorNeutralForeground3)",
    userSelect: "none",
  },
  tokenCardHeader: {
    display: "flex",
    alignItems: "center",
    gap: "5px",
    fontSize: "11px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground2)",
  },
  tokenTotalRow: {
    display: "flex",
    alignItems: "baseline",
    gap: "4px",
    color: "var(--colorNeutralForeground1)",
    fontVariantNumeric: "tabular-nums",
  },
  tokenTotalValue: {
    fontSize: "16px",
    fontWeight: 600,
    lineHeight: "20px",
  },
  tokenUnit: {
    fontSize: "11px",
    fontWeight: 400,
    color: "var(--colorNeutralForeground3)",
  },
  tokenSplitRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "6px",
    color: "var(--colorNeutralForeground2)",
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  },
  tokenFootRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "6px",
    color: "var(--colorNeutralForeground3)",
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  },
  artifactItem: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "5px 8px",
    borderRadius: "6px",
    cursor: "pointer",
    fontSize: "12px",
    color: "var(--colorNeutralForeground2)",
    minWidth: 0,
    transition: "background-color 0.12s ease",
    ":hover": {
      backgroundColor: "var(--colorNeutralBackground3)",
      color: "var(--colorNeutralForeground1)",
    },
  },
  chatBody: {
    flex: 1,
    display: "flex",
    flexDirection: "row",
    minHeight: 0,
    overflow: "hidden",
    position: "relative",
  },
  outlineDock: {
    position: "absolute",
    top: "12px",
    bottom: "12px",
    right: 0,
    width: "22px",
    zIndex: 15,
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    justifyContent: "flex-start",
    padding: "8px 4px 8px 3px",
    boxSizing: "border-box",
    borderRadius: "12px 0 0 12px",
    backgroundColor: "transparent",
    borderLeft: "1px solid transparent",
    cursor: "pointer",
    overflow: "hidden",
    transition: "width 0.18s ease, background-color 0.18s ease, box-shadow 0.18s ease, padding 0.18s ease",
  },
  outlineDockExpanded: {
    width: "224px",
    padding: "10px 8px 10px 8px",
    backgroundColor: "var(--colorNeutralBackground1)",
    borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
    boxShadow: "-8px 0 24px rgba(0, 0, 0, 0.08)",
    cursor: "default",
    overflowY: "auto",
  },
  outlineRail: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-end",
    gap: "6px",
    padding: "6px 5px 6px 0",
    overflow: "hidden",
  },
  outlineRailTick: {
    width: "11px",
    height: "2px",
    borderRadius: "1px",
    backgroundColor: "var(--colorNeutralStroke1)",
    flexShrink: 0,
    transition: "width 0.12s ease, background-color 0.12s ease",
  },
  outlineRailTickActive: {
    width: "17px",
    height: "2.5px",
    backgroundColor: "var(--colorNeutralForeground1)",
  },
  outlineHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "0 6px 6px 6px",
    fontSize: "11px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground4)",
    userSelect: "none",
    flexShrink: 0,
  },
  outlineItem: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: "6px",
    padding: "5px 6px",
    borderRadius: "6px",
    fontSize: "12px",
    lineHeight: "1.45",
    color: "var(--colorNeutralForeground3)",
    cursor: "pointer",
    userSelect: "none",
    transition: "color 0.12s ease, background-color 0.12s ease",
    ":hover": {
      backgroundColor: "var(--colorNeutralBackground2)",
      color: "var(--colorNeutralForeground1)",
    },
  },
  outlineItemActive: {
    color: "var(--colorNeutralForeground1)",
    fontWeight: 600,
  },
  outlineItemText: {
    flex: 1,
    minWidth: 0,
    textAlign: "right",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  outlineDash: {
    width: "10px",
    height: "1.5px",
    borderRadius: "1px",
    backgroundColor: "var(--colorNeutralStroke2)",
    flexShrink: 0,
  },
  outlineDashActive: {
    backgroundColor: "var(--colorNeutralForeground1)",
    height: "2px",
  },
  searchWrap: {
    position: "relative",
    display: "flex",
    alignItems: "center",
  },
  searchDropdown: {
    position: "absolute",
    top: "36px",
    right: 0,
    width: "340px",
    maxHeight: "360px",
    overflowY: "auto",
    backgroundColor: "var(--colorNeutralBackground1)",
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: "var(--admt-radius-card)",
    boxShadow: "0 8px 28px rgba(0, 0, 0, 0.14)",
    padding: "6px",
    zIndex: 200,
    display: "flex",
    flexDirection: "column",
    gap: "2px",
  },
  searchResultItem: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    padding: "7px 9px",
    borderRadius: "8px",
    cursor: "pointer",
    transition: "background-color 0.12s ease",
    ":hover": {
      backgroundColor: "var(--colorNeutralBackground2)",
    },
  },
  historyItemTitle: {
    flex: 1,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    fontSize: "13px",
  },
  diagnoseCard: {
    padding: "12px 14px",
    ...shorthands.border("1px", "solid", tokens.colorNeutralStroke2),
    borderRadius: "var(--admt-radius-card)",
    backgroundColor: "var(--colorNeutralBackground2)",
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    textAlign: "left",
    gap: "4px",
    transition: "all 0.18s ease",
    ":hover": {
      ...shorthands.borderColor("var(--colorBrandStroke1)"),
      backgroundColor: "var(--colorNeutralBackground3)",
    },
  },
  chatArea: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    height: "100%",
    position: "relative",
    overflow: "hidden",
  },
  chatHeader: {
    padding: "8px 16px",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: "var(--colorNeutralBackground1)",
    minHeight: "48px",
    height: "48px",
    maxHeight: "48px",
    flexShrink: 0,
    flexWrap: "nowrap",
    overflow: "visible",
    whiteSpace: "nowrap",
    gap: "10px",
    boxSizing: "border-box",
    position: "relative",
    zIndex: 20,
  },
  messageList: {
    flex: 1,
    overflowY: "auto",
    overflowX: "hidden",
    padding: "20px 30px 20px 24px",
    display: "flex",
    flexDirection: "column",
    gap: "18px",
    scrollBehavior: "smooth",
    minHeight: 0,
    minWidth: 0,
  },
  messageGroup: {
    display: "flex",
    gap: "12px",
    maxWidth: "860px",
    width: "100%",
    margin: "0 auto",
    position: "relative",
    ":hover .bubble-actions": {
      opacity: 1,
    },
  },
  bubbleContainer: {
    display: "flex",
    flexDirection: "column",
    maxWidth: "82%",
    minWidth: 0,
  },
  userBubbleContainer: {
    alignItems: "flex-end",
  },
  botBubbleContainer: {
    alignItems: "flex-start",
    flex: 1,
    maxWidth: "100%",
  },
  bubbleActions: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    marginTop: "4px",
    opacity: 0,
    transition: "opacity 0.2s ease-in-out",
  },
  bubbleActionsVisible: {
    opacity: 1,
  },
  userMessage: {
    alignSelf: "flex-end",
    justifyContent: "flex-end",
  },
  botMessage: {
    alignSelf: "flex-start",
  },
  botAvatar: {
    width: "32px",
    height: "32px",
    borderRadius: "8px",
    flexShrink: 0,
    objectFit: "contain",
    marginTop: "2px",
    backgroundColor: "var(--colorNeutralBackground2)",
  },
  botName: {
    fontSize: "11px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground3)",
    marginBottom: "2px",
    paddingLeft: "2px",
    letterSpacing: "0.01em",
    userSelect: "none",
  },
  messageContent: {
    padding: "12px 18px",
    borderRadius: "var(--admt-radius-card)",
    fontSize: "13.5px",
    lineHeight: "1.6",
    whiteSpace: "normal",
    wordBreak: "break-word",
    maxWidth: "100%",
    maxHeight: "65vh",
    overflowY: "auto",
    overflowX: "hidden",
    userSelect: "text",
    WebkitUserSelect: "text",
  },
  userContent: {
    backgroundColor: "var(--colorBrandBackground2)",
    color: "var(--colorBrandForeground1)",
    border: `1px solid var(--colorBrandStroke2)`,
    borderRadius: "var(--admt-radius-card) var(--admt-radius-fine) var(--admt-radius-card) var(--admt-radius-card)",
  },
  botContent: {
    backgroundColor: "transparent",
    color: "var(--colorNeutralForeground1)",
    border: "none",
    borderRadius: 0,
    padding: "2px",
  },
  inputArea: {
    padding: "6px 20px 10px",
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: "var(--colorNeutralBackground1)",
    flexShrink: 0,
  },
  inputWrapper: {
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    gap: "6px",
    maxWidth: "880px",
    margin: "0 auto",
    backgroundColor: "var(--colorNeutralBackground1)",
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: "18px",
    padding: "10px 10px 8px 14px",
    boxSizing: "border-box",
    boxShadow: "0 2px 10px rgba(0, 0, 0, 0.04)",
    transition: "border-color 0.15s ease, box-shadow 0.15s ease",
    ":focus-within": {
      ...shorthands.borderColor("var(--colorNeutralStroke1)"),
      boxShadow: "0 4px 16px rgba(0, 0, 0, 0.08)",
    },
  },
  input: {
    flex: 1,
    width: "100%",
    minHeight: "24px",
    maxHeight: "120px",
    ...shorthands.border("none"),
    backgroundColor: "transparent",
    outline: "none",
    resize: "none",
    userSelect: "text",
    WebkitUserSelect: "text",
    fontFamily: "inherit",
    fontSize: "13.5px",
    color: "var(--colorNeutralForeground1)",
    lineHeight: "1.5",
    boxShadow: "none",
    padding: 0,
    ":after": {
      display: "none",
    },
  },
  inputToolbar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "6px",
    width: "100%",
    minHeight: "30px",
  },
  inputToolbarGroup: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    minWidth: 0,
  },
  toolbarIconBtn: {
    minWidth: "28px",
    width: "28px",
    height: "28px",
    padding: 0,
    borderRadius: "999px",
    color: "var(--colorNeutralForeground2)",
  },
  toolbarPill: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    height: "28px",
    padding: "0 8px",
    borderRadius: "999px",
    cursor: "pointer",
    fontSize: "12px",
    whiteSpace: "nowrap",
    userSelect: "none",
    transition: "background-color 0.15s ease, color 0.15s ease",
  },
  sendCircleBtn: {
    minWidth: "30px",
    width: "30px",
    height: "30px",
    padding: 0,
    borderRadius: "999px",
    backgroundColor: "var(--colorNeutralForeground1)",
    color: "var(--colorNeutralBackground1)",
    border: "none",
    ":hover": {
      backgroundColor: "var(--colorNeutralForeground2)",
    },
    ":disabled": {
      backgroundColor: "var(--colorNeutralBackground4)",
      color: "var(--colorNeutralForeground4)",
    },
  },
  emptyState: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "16px",
    maxWidth: "860px",
    width: "100%",
    margin: "0 auto",
    color: tokens.colorNeutralForeground4,
  },
  footer: {
    fontSize: "11px",
    color: tokens.colorNeutralForeground4,
  },
  markdownWrapper: {
    "& table": {
      display: "block",
      width: "100%",
      borderCollapse: "collapse",
      marginBottom: "16px",
      fontSize: "13px",
      overflowX: "auto",
    },
    "& th, & td": {
      border: `1px solid ${tokens.colorNeutralStroke2}`,
      padding: "6px 8px",
      textAlign: "left",
      minWidth: "80px",
      fontSize: "12px",
    },
    "& th": {
      backgroundColor: tokens.colorNeutralBackground2,
      fontWeight: "bold",
    },
    "& h1, & h2, & h3, & h4": {
      margin: "16px 0 8px 0",
      lineHeight: "1.3",
    },
    "& p": {
      margin: "0 0 8px 0",
    },
    "& ul, & ol": {
      margin: "8px 0",
      paddingLeft: "24px",
    },
    "& code": {
      backgroundColor: tokens.colorNeutralBackground4,
      padding: "2px 4px",
      borderRadius: "var(--admt-radius-fine)",
      fontFamily: "var(--fontFamilyMonospace)",
    },
    "& pre": {
      backgroundColor: tokens.colorNeutralBackground4,
      padding: "12px",
      borderRadius: "var(--admt-radius-control)",
      overflowX: "auto",
      margin: "12px 0",
      "& code": {
        padding: 0,
        backgroundColor: "transparent",
      }
    },
    "& blockquote": {
    borderLeft: `4px solid ${tokens.colorBrandForeground1}`,
      margin: "12px 0",
      paddingLeft: "16px",
      color: tokens.colorNeutralForeground2,
    }
  }
});

/** 推荐对话方案卡片图标（按主题映射已有图标集） */
function renderRecommendationIcon(topic: RecommendationTopic) {
  const style = { color: "var(--colorBrandForeground1)" };
  switch (topic) {
    case "logcat":
      return <Sparkle24Regular style={style} />;
    case "anr":
      return <History24Regular style={style} />;
    case "admt":
      return <Bot24Regular style={style} />;
    case "flash":
      return <Play24Regular style={style} />;
    case "perf":
      return <Sparkle20Regular style={{ ...style, fontSize: "20px" }} />;
    case "root":
      return <ShieldCheckmark24Regular style={style} />;
    case "rom":
      return <FolderZip24Regular style={style} />;
    case "app":
      return <DocumentBulletList24Regular style={style} />;
    case "file":
      return <Folder24Regular style={style} />;
    case "screen":
      return <Image24Regular style={style} />;
    case "host":
      return <Globe24Regular style={style} />;
    case "device":
      return <Server24Regular style={style} />;
    default:
      return <Wrench24Regular style={style} />;
  }
}

const AGENT_SYSTEM_PROMPT = `你是一个专业的 Android 玩机管家（ADMT）智能助手与操作代理。
你的能力范围涵盖：
1. Android 玩机、ADB/Fastboot 调试、Root (Magisk/KernelSU)、分区刷写、应用管理与救砖排障。
2. 宿主电脑系统运维与诊断：拥有在本地电脑直接运行 CMD 或 PowerShell 命令的能力（通过 admt_execute_host_command 工具）。当用户询问电脑 IP、端口占用 (如 5037 ADB 端口)、网络连通性 (ping/tracert)、环境变量或系统状态时，直接调用该工具执行对应命令（如 ipconfig, netstat -ano, ping 等）并结合输出直接回答。
3. 全网实时权威技术资料与玩机方案检索。
4. 本机 Chrome 浏览器自动化：通过内置 Chrome CDP MCP 工具（admt_browser_open / navigate / snapshot / click / type / eval / wait / screenshot 等）打开并自动操作受控 Chrome，完成网页检索、登录后查询、表单填写与截图取证。
5. Windows 宿主环境排查：排查本地开发工具版本（Java/Python/Git）时，注意部分 Windows 系统上的 Oracle javapath (shimconsole.exe) 会因目标不存在而静默退出且无输出。若 java -version 输出为空，可进一步查询 where.exe java 或检索 C:\\Program Files\\Java\\ 目录。排查完成后请基于所得信息给出完整的 Markdown 最终回答。

【回答准则】
- 始终以友好、专业、务实自然的人类中文回答（严禁说教、严禁生硬拒绝关于电脑或网络的合理询问）。
- 当需要读取连接设备、主机网络 IP、截屏或全网搜索时，请直接调用对应工具获取权威真实数据。
- 对于普通问答、原理说明、网络 IP 咨询或日常交流，直接以结构清晰的 Markdown 格式回答用户。
- 仅当用户的输入明确需要执行一连串具体的 ADB/Fastboot 或终端操作命令时，才在回答中给出结构化操作指导。`;

const CHAT_SYSTEM_PROMPT = `你是一个资深的 Android 系统专家和玩机助手。你可以为用户解答关于 Android 系统特性、ADB 调试、刷机教程、Magisk/KernelSU root 权限管理等各类问题。请用友好、专业的中文回答。`;

/**
 * 激活当前会话的独立产物目录，并返回可注入系统提示词的目录说明。
 * 后端会把所有产物类工具的 outDir / saveDir / scriptPath 等路径统一重定向到该目录，
 * 因此不同对话的产物不会互相混淆。
 */
const activateConversationWorkspace = async (convId: string): Promise<string> => {
  try {
    const dir = await invoke<string>("set_active_conversation", { conversationId: convId });
    return `\n\n【本对话产物目录】\n${dir}\n本对话产生的所有下载文件、ROM/镜像、截图、脚本与报告都必须保存到该目录；outDir / saveDir / scriptPath 等路径参数会被自动重定向到此目录，无需手动拼接其它下载路径。`;
  } catch (e) {
    logService.debug("激活对话产物目录失败", "AIChatPanel", e);
    return "";
  }
};

/** 把可执行技能拼成系统提示词：原始人设 + 推荐流程 + 绑定工具白名单约束 */
function buildSkillSystemPrompt(skill: AISkillResource): string {
  const sections = [skill.systemPrompt.trim()];
  if (skill.steps && skill.steps.length > 0) {
    sections.push(`【推荐执行流程】\n${skill.steps.map((step, index) => `${index + 1}. ${step}`).join("\n")}`);
  }
  if (skill.allowedTools && skill.allowedTools.length > 0) {
    sections.push(
      `【本技能已绑定工具集】\n仅可调用以下工具：${skill.allowedTools.join("、")}。` +
        `若完成任务必须使用列表外的工具，请先向用户说明并等待其切换或清除技能，不要尝试调用其它工具。`
    );
  }
  return sections.join("\n\n");
}

interface AgentAction {
  type: "adb_shell" | "adb_command" | "fastboot";
  command: string;
  description: string;
}

interface AgentResponse {
  thought: string;
  danger_level: "low" | "medium" | "high";
  risk_warning: string;
  actions: AgentAction[];
}

const parseAgentResponse = (content: string): AgentResponse | null => {
  let cleaned = content.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```json\s*/i, "").replace(/```$/, "").trim();
  }
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === "object" && "thought" in parsed && Array.isArray(parsed.actions)) {
      return parsed as AgentResponse;
    }
  } catch (e) {
    // Ignore error
  }
  return null;
};

interface AttachedFile {
  name: string;
  path: string;
  content: string;
}

const PROVIDER_LABELS: Record<string, string> = {
  deepseek: "DeepSeek",
  openai: "OpenAI",
  qwen: "通义千问",
  zhipu: "智谱 GLM",
  siliconflow: "硅基流动",
  anthropic: "Claude",
  google: "Gemini",
  groq: "Groq",
  nvidia: "NVIDIA",
  local: "本地私有模型",
};


interface ReasoningPanelProps {
  text: string;
  expanded: boolean;
  streaming?: boolean;
  onToggle: () => void;
}

/** 可折叠的 AI 思考过程面板（流式思考中展开，思考完毕自动折叠） */
function ReasoningPanel({ text, expanded, streaming, onToggle }: ReasoningPanelProps) {
  return (
    <div style={{
      marginBottom: "10px",
      borderRadius: "var(--admt-radius-control)",
      border: "1px solid var(--colorNeutralStroke2)",
      backgroundColor: "var(--colorNeutralBackground2)",
      overflow: "hidden",
      fontSize: "12px",
    }}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: "8px",
          padding: "7px 10px",
          background: "transparent",
          border: "none",
          cursor: "pointer",
          textAlign: "left",
          color: "var(--colorNeutralForeground2)",
          fontFamily: "inherit",
          fontSize: "12px",
        }}
      >
        <ChevronRight16Regular style={{
          flexShrink: 0,
          transform: expanded ? "rotate(90deg)" : "rotate(0deg)",
          transition: "transform 0.15s ease",
        }} />
        <Sparkle20Regular style={{ flexShrink: 0, color: "var(--colorBrandForeground1)", fontSize: "15px" }} />
        <span style={{ fontWeight: 600, color: "var(--colorNeutralForeground1)", flexShrink: 0 }}>思考过程</span>
        {streaming ? (
          <span style={{ fontSize: "11px", color: "var(--colorBrandForeground1)", flexShrink: 0 }}>思考中...</span>
        ) : (
          <span style={{ fontSize: "11px", color: "var(--colorNeutralForeground4)" }}>{expanded ? "点击收起" : "点击展开"}</span>
        )}
        <span style={{ marginLeft: "auto", fontSize: "11px", color: "var(--colorNeutralForeground4)", flexShrink: 0 }}>
          {text.length} 字
        </span>
      </button>
      {expanded && (
        <div style={{
          padding: "8px 12px 10px",
          borderTop: "1px solid var(--colorNeutralStroke2)",
          whiteSpace: "pre-wrap",
          wordBreak: "break-word",
          fontSize: "12px",
          lineHeight: 1.6,
          color: "var(--colorNeutralForeground2)",
          maxHeight: "260px",
          overflowY: "auto",
        }}>
          {text}
          {streaming && (
            <span style={{
              display: "inline-block",
              width: "6px",
              height: "12px",
              backgroundColor: "var(--colorBrandForeground1)",
              marginLeft: "4px",
              verticalAlign: "middle",
            }} />
          )}
        </div>
      )}
    </div>
  );
}

function ToolRunResultBody({ msg }: { msg: ChatMessage }) {
  if (msg.toolSuccess === false) {
    return (
      <div style={{
        padding: "8px 10px",
        borderRadius: "var(--admt-radius-fine)",
        backgroundColor: "var(--colorPaletteRedBackground1)",
        border: "1px solid var(--colorPaletteRedBorder2)",
        color: "var(--colorPaletteRedForeground1)",
        fontSize: "12px",
        lineHeight: 1.5,
        whiteSpace: "pre-wrap",
        wordBreak: "break-all",
      }}>
        <div style={{ fontWeight: 600, marginBottom: "2px" }}>工具执行失败</div>
        <div>{msg.toolError || msg.content || "未知错误"}</div>
      </div>
    );
  }
  if (msg.toolResult?.imageBase64) {
    return (
      <div style={{ marginTop: "4px" }}>
        <img
          src={msg.toolResult.imageBase64}
          alt="Screen Preview"
          style={{ maxWidth: "260px", maxHeight: "360px", borderRadius: "var(--admt-radius-control)", border: "1px solid var(--colorNeutralStroke1)" }}
        />
      </div>
    );
  }
  if (msg.toolResult?.sources && msg.toolResult.sources.length > 0) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "6px", padding: "6px 2px" }}>
        <div style={{ fontSize: "12px", color: "var(--colorBrandForeground1)", fontWeight: 600 }}>
          已检索到 {msg.toolResult.sources.length} 条权威信源
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          {msg.toolResult.sources.slice(0, 3).map((source: any, idx: number) => (
            <div key={idx} style={{ fontSize: "12px", color: "var(--colorNeutralForeground2)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              [{source.index}] {source.title}
            </div>
          ))}
          {msg.toolResult.sources.length > 3 && (
            <div style={{ fontSize: "11px", color: "var(--colorNeutralForeground3)" }}>
              ... 以及另外 {msg.toolResult.sources.length - 3} 条网页信源
            </div>
          )}
        </div>
      </div>
    );
  }
  if (msg.toolResult?.message) {
    return (
      <div style={{ fontSize: "12px", color: "var(--colorNeutralForeground2)", lineHeight: 1.5, padding: "4px 2px" }}>
        {msg.toolResult.message}
      </div>
    );
  }
  return (
    <pre style={{
      margin: 0,
      padding: "8px 10px",
      borderRadius: "var(--admt-radius-fine)",
      backgroundColor: "var(--colorNeutralBackground1)",
      overflowX: "auto",
      maxHeight: "160px",
      whiteSpace: "pre-wrap",
      wordBreak: "break-all",
      color: "var(--colorNeutralForeground2)",
      fontSize: "11px",
      fontFamily: "var(--fontFamilyMonospace)",
    }}>
      {msg.toolResult !== null && typeof msg.toolResult === "object"
        ? JSON.stringify(msg.toolResult, null, 2)
        : (msg.content || (msg.toolResult ? String(msg.toolResult) : "执行完成"))}
    </pre>
  );
}

interface ToolCallRunPanelProps {
  run: ToolRunGroup<ChatMessage>;
  expanded: boolean;
  onToggle: () => void;
  isLoading: boolean;
  isAutoExecute: boolean;
  /** 当前是否允许 AI 执行工具（仅智能代理 && MCP 协同开启） */
  allowExecution: boolean;
  executingToolInfo: { name: string; args?: any } | null;
  onExecuteToolCall: (toolCall: any, options?: { force?: boolean }) => void;
}

/** AI 回复上方的可折叠工具调用状态与记录面板 */
function ToolCallRunPanel({
  run,
  expanded,
  onToggle,
  isLoading,
  isAutoExecute,
  allowExecution,
  executingToolInfo,
  onExecuteToolCall,
}: ToolCallRunPanelProps) {
  const total = run.entries.length;
  const pendingEntries = run.entries.filter((entry) => !entry.result);
  const pendingCount = pendingEntries.length;
  const isExecuting = !!executingToolInfo;
  const isBusy = isLoading && pendingCount > 0;
  const failedCount = run.entries.filter((entry) => entry.result?.toolSuccess === false).length;
  const statusText = pendingCount === 0
    ? (failedCount > 0 ? `${failedCount} 项失败` : "已完成")
    : isExecuting
      ? "执行中"
      : isBusy
        ? "进行中"
        : !allowExecution
          ? "未启用执行"
          : `待确认 ${pendingCount} 项`;
  const statusColor = pendingCount === 0
    ? (failedCount > 0 ? "danger" : "success")
    : (isExecuting || isBusy) ? "informative" : "warning";
  const uniqueNames = Array.from(new Set(run.entries.map((entry) => getToolCallName(entry.toolCall))));
  const firstPendingToolCall = pendingEntries[0]?.toolCall;

  return (
    <div style={{
      marginBottom: "10px",
      borderRadius: "var(--admt-radius-control)",
      border: "1px solid var(--colorNeutralStroke2)",
      backgroundColor: "var(--colorNeutralBackground2)",
      overflow: "hidden",
      fontSize: "12px",
    }}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: "8px",
          padding: "7px 10px",
          background: "transparent",
          border: "none",
          cursor: "pointer",
          textAlign: "left",
          color: "var(--colorNeutralForeground2)",
          fontFamily: "inherit",
          fontSize: "12px",
        }}
      >
        <ChevronRight16Regular style={{
          flexShrink: 0,
          transform: expanded ? "rotate(90deg)" : "rotate(0deg)",
          transition: "transform 0.15s ease",
        }} />
        <Wrench24Regular style={{ fontSize: "15px", color: "var(--colorBrandForeground1)", flexShrink: 0 }} />
        <span style={{ fontWeight: 600, color: "var(--colorNeutralForeground1)", flexShrink: 0 }}>工具调用记录</span>
        <Badge appearance="tint" color={statusColor} size="small">{statusText}</Badge>
        <span style={{
          flex: 1,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          color: "var(--colorNeutralForeground3)",
          fontSize: "11px",
        }}>
          {uniqueNames.join(" · ")}
        </span>
        <span style={{ color: "var(--colorNeutralForeground4)", fontSize: "11px", flexShrink: 0 }}>
          共 {total} 次调用
        </span>
      </button>

      {expanded && (
        <div style={{
          display: "flex",
          flexDirection: "column",
          gap: "8px",
          padding: "8px 10px 10px",
          borderTop: "1px solid var(--colorNeutralStroke2)",
        }}>
          {allowExecution && !isAutoExecute && pendingCount > 0 && total > 1 && (
            <div style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              padding: "6px 8px",
              borderRadius: "var(--admt-radius-fine)",
              backgroundColor: "var(--colorNeutralBackground3)",
              border: "1px solid var(--colorNeutralStroke2)",
            }}>
              <span style={{ color: "var(--colorNeutralForeground2)" }}>
                共 {total} 个工具调用（待执行 {pendingCount} 项）
              </span>
              <Button
                size="small"
                appearance="primary"
                icon={<Play24Regular />}
                disabled={isLoading}
                onClick={() => firstPendingToolCall && onExecuteToolCall(firstPendingToolCall)}
              >
                全部执行并反馈
              </Button>
            </div>
          )}

          {run.entries.map((entry, idx) => {
            let argsObj: any = {};
            try {
              argsObj = JSON.parse(entry.toolCall.function?.arguments || "{}");
            } catch {
              argsObj = entry.toolCall.function?.arguments;
            }
            const toolName = getToolCallName(entry.toolCall);
            const runningThis = !entry.result && isExecuting && executingToolInfo?.name === toolName;
            return (
              <div
                key={entry.toolCall.id || idx}
                style={{
                  padding: "8px 10px",
                  borderRadius: "var(--admt-radius-fine)",
                  backgroundColor: "var(--colorNeutralBackground3)",
                  border: "1px solid var(--colorNeutralStroke2)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", fontWeight: 600, color: "var(--colorNeutralForeground1)", minWidth: 0 }}>
                    <Wrench24Regular style={{ fontSize: "14px", color: "var(--colorBrandForeground1)", flexShrink: 0 }} />
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      调用工具: <code>{toolName}</code>
                    </span>
                  </div>
                  {entry.result ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                      {entry.result.toolSuccess === false && (
                        <Tooltip content={entry.result.toolError || "工具执行失败"} relationship="label">
                          <Badge appearance="tint" color="danger" size="small">失败</Badge>
                        </Tooltip>
                      )}
                      <Badge appearance="tint" color={entry.result.toolSuccess === false ? "danger" : "brand"} size="small">
                        {entry.result.toolSuccess === false ? "未完成" : "已执行"}
                      </Badge>
                      {entry.result.toolSuccess === false && allowExecution && !isLoading && (
                        <Button
                          size="small"
                          appearance="secondary"
                          icon={<Play24Regular />}
                          onClick={() => onExecuteToolCall(entry.toolCall, { force: true })}
                        >
                          重试
                        </Button>
                      )}
                    </span>
                  ) : runningThis ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "11px", color: "var(--colorBrandForeground1)", flexShrink: 0 }}>
                      <Spinner size="tiny" /> 执行中
                    </span>
                  ) : !allowExecution ? (
                    <Badge appearance="tint" color="subtle" size="small">未启用执行</Badge>
                  ) : !isAutoExecute ? (
                    <Button
                      size="small"
                      appearance="primary"
                      icon={<Play24Regular />}
                      disabled={isLoading}
                      onClick={() => onExecuteToolCall(entry.toolCall)}
                    >
                      执行并反馈
                    </Button>
                  ) : (
                    <Badge appearance="tint" color="informative" size="small">等待执行</Badge>
                  )}
                </div>
                <pre style={{
                  margin: 0,
                  padding: "6px 8px",
                  borderRadius: "var(--admt-radius-fine)",
                  backgroundColor: "var(--colorNeutralBackground1)",
                  fontSize: "11px",
                  fontFamily: "var(--fontFamilyMonospace)",
                  maxHeight: "100px",
                  overflowX: "auto",
                  overflowY: "auto",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-all",
                }}>
                  {JSON.stringify(argsObj, null, 2)}
                </pre>
                {entry.result && <ToolRunResultBody msg={entry.result} />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const AIChatPanel: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();
  const [inputValue, setInputValue] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [streamingReasoning, setStreamingReasoning] = useState("");
  const [streamingReasoningExpanded, setStreamingReasoningExpanded] = useState(true);
  const [expandedReasoningMsgs, setExpandedReasoningMsgs] = useState<Record<string, boolean>>({});
  const reasoningAutoCollapsedRef = useRef(false);

  const beginStreamingReasoning = () => {
    reasoningAutoCollapsedRef.current = false;
    setStreamingReasoning("");
    setStreamingReasoningExpanded(true);
  };

  // 思考结束（开始输出正文）后自动折叠思考面板，且只触发一次，避免覆盖用户手动展开
  const collapseStreamingReasoningIfNeeded = () => {
    if (reasoningAutoCollapsedRef.current) return;
    reasoningAutoCollapsedRef.current = true;
    setStreamingReasoningExpanded(false);
  };
  const [executingToolInfo, setExecutingToolInfo] = useState<{ name: string; args: any } | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  // 组件挂载状态与延迟任务登记：卸载后不得再触发执行设备命令等副作用
  const mountedRef = useRef(true);
  const pendingTimeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const scheduleAfterMount = (fn: () => void, delay: number) => {
    const timer = setTimeout(() => {
      pendingTimeoutsRef.current.delete(timer);
      if (!mountedRef.current) return;
      fn();
    }, delay);
    pendingTimeoutsRef.current.add(timer);
  };
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pendingTimeoutsRef.current.forEach((timer) => clearTimeout(timer));
      pendingTimeoutsRef.current.clear();
    };
  }, []);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [checkedActions, setCheckedActions] = useState<Record<string, boolean[]>>({});
  const [executingMsgId, setExecutingMsgId] = useState<string | null>(null);
  const [executionLogs, setExecutionLogs] = useState<Record<string, string>>({});

  // 行内命令分步执行与状态反馈
  const [inlineCmdOutputs, setInlineCmdOutputs] = useState<Record<string, { status: "running" | "success" | "error"; output: string; expanded?: boolean }>>({});
  
  // 气泡与代码块复制状态反馈
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [copiedCodeKey, setCopiedCodeKey] = useState<string | null>(null);

  const getMessageCopyText = (msg: any): string => {
    if (msg.role === "tool") {
      if (msg.toolResult) {
        if (typeof msg.toolResult === "string") return msg.toolResult;
        if (typeof msg.toolResult === "object") {
          if (msg.toolResult.output) return msg.toolResult.output;
          if (msg.toolResult.message) return msg.toolResult.message;
          try {
            return JSON.stringify(msg.toolResult, null, 2);
          } catch {
            return String(msg.toolResult);
          }
        }
        return String(msg.toolResult);
      }
      return msg.content || "";
    }

    if (msg.content) {
      return msg.content;
    }

    if (msg.tool_calls && msg.tool_calls.length > 0) {
      try {
        return JSON.stringify(msg.tool_calls, null, 2);
      } catch {
        return "";
      }
    }

    return "";
  };

  const handleCopyMessage = async (msg: any) => {
    const textToCopy = getMessageCopyText(msg);
    if (!textToCopy) return;

    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = textToCopy;
        textArea.style.position = "fixed";
        textArea.style.left = "-9999px";
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }
      setCopiedMsgId(msg.id);
      setTimeout(() => {
        setCopiedMsgId((curr) => (curr === msg.id ? null : curr));
      }, 2000);
    } catch (e) {
      logService.warn("复制对话气泡失败:", 'AIChatPanel', e);
    }
  };

  const handleCopyCode = async (code: string, key: string) => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = code;
        textArea.style.position = "fixed";
        textArea.style.left = "-9999px";
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }
      setCopiedCodeKey(key);
      setTimeout(() => {
        setCopiedCodeKey((curr) => (curr === key ? null : curr));
      }, 2000);
    } catch (e) {
      logService.warn("复制代码失败:", 'AIChatPanel', e);
    }
  };
  
  // 斜杠快捷指令状态
  const [slashMenuIndex, setSlashMenuIndex] = useState(0);

  const SLASH_COMMANDS = [
    { cmd: "/check", label: "整机环境与 BL/Root 一键体检", prompt: "请执行整机体检诊断，自动获取设备型号、Codename、Android 版本、Bootloader 解锁状态、Root 授权环境（Magisk/KernelSU/APatch）、SELinux 模式及电池健康状态，并输出完整诊断卡片。" },
    { cmd: "/net", label: "宿主电脑网络 IP 与端口占用诊断", prompt: "请获取当前电脑的局域网 IP 地址、主机名、网络连通性以及 ADB 5037 端口占用状态。" },
    { cmd: "/screenshot", label: "截取当前手机屏幕并分析诊断", prompt: "__ACTION_SCREENSHOT__" },
    { cmd: "/clean", label: "清空当前会话消息记录", prompt: "__ACTION_CLEAN__" },
    { cmd: "/search", label: "腾讯云元宝搜索全网玩机资料", prompt: "请针对当前手机机型，通过腾讯云元宝搜索检索全网最新官方固件、救砖方法与 TWRP 方案。" },
  ];
  
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);

  // Skills 与 MCP 统一弹窗状态
  const [isSkillsMcpModalOpen, setIsSkillsMcpModalOpen] = useState(false);
  const [skillsMcpTab, setSkillsMcpTab] = useState<"skills" | "mcp">("skills");

  // 历史记录独立弹窗状态
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [historySearchQuery, setHistorySearchQuery] = useState("");

  // AI 方案与快速配置弹窗状态
  const [isPresetModalOpen, setIsPresetModalOpen] = useState(false);
  const [newPresetNameInput, setNewPresetNameInput] = useState("");
  const [quickApiKey, setQuickApiKey] = useState("");
  const [quickModel, setQuickModel] = useState("");
  const [quickProvider, setQuickProvider] = useState<string>("openai");
  const [isSavingQuickConfig, setIsSavingQuickConfig] = useState(false);
  const [presetModalTab, setPresetModalTab] = useState<"presets" | "quickConfig">("presets");

  const [activeSkillPrompt, setActiveSkillPrompt] = useState<string | null>(null);
  const [activeSkill, setActiveSkill] = useState<AISkillResource | null>(null);
  const activeSkillTools = getToolsForSkill(activeSkill);

  const [selectedMcpTool, setSelectedMcpTool] = useState<McpToolDefinition>(ADMT_BUILTIN_MCP_TOOLS[0]);
  const [mcpParamInputs, setMcpParamInputs] = useState<Record<string, string>>({
    command: "getprop ro.product.model",
    target: "system",
    query: "Android Magisk Root 教程",
    url: "https://github.com",
    filter: "all",
  });
  const [mcpTestResult, setMcpTestResult] = useState<any>(null);
  const [isTestingMcp, setIsTestingMcp] = useState(false);

  const handleApplySkill = (skill: AISkillResource, mode: "system" | "input") => {
    if (mode === "system") {
      setActiveSkill(skill);
      setActiveSkillPrompt(buildSkillSystemPrompt(skill));
      setStatusBarMessage({
        type: "success",
        message:
          skill.executable && skill.allowedTools?.length
            ? `已启用技能【${skill.title}】，可用工具限定为 ${getToolsForSkill(skill).length} 项（需智能代理模式并开启 MCP 协同后才会调用）`
            : `已将【${skill.title}】注入为当前会话专属 System 专家设定`,
      });
      setIsSkillsMcpModalOpen(false);
    } else {
      setInputValue((prev) => (prev ? `${prev}\n\n${skill.systemPrompt}` : skill.systemPrompt));
      setIsSkillsMcpModalOpen(false);
      if (textareaRef.current) textareaRef.current.focus();
    }
  };

  const handleClearActiveSkill = () => {
    setActiveSkill(null);
    setActiveSkillPrompt(null);
    setStatusBarMessage({
      type: "info",
      message: "已清除当前会话技能设定，恢复默认系统提示词与全部工具",
    });
  };

  const handleRunManualMcpTool = async () => {
    if (!selectedMcpTool) return;
    setIsTestingMcp(true);
    try {
      const args: Record<string, any> = { ...mcpParamInputs };
      const res = await executeMcpTool(selectedMcpTool.name, args);
      setMcpTestResult(res);
      setStatusBarMessage({
        type: res.success ? "success" : "warning",
        message: res.success ? `MCP 工具【${selectedMcpTool.name}】执行成功` : `MCP 工具执行报错: ${res.error}`,
      });
    } catch (e: any) {
      setMcpTestResult({ success: false, error: e.message || String(e) });
    } finally {
      setIsTestingMcp(false);
    }
  };

  const handleInsertMcpResultToChat = () => {
    if (!mcpTestResult || !selectedMcpTool) return;
    const resultSnippet = `【手动调用 MCP 工具结果】\n工具名: \`${selectedMcpTool.name}\`\n输出内容:\n\`\`\`json\n${JSON.stringify(mcpTestResult, null, 2)}\n\`\`\``;
    setInputValue((prev) => (prev ? `${prev}\n\n${resultSnippet}` : resultSnippet));
    setIsSkillsMcpModalOpen(false);
    if (textareaRef.current) textareaRef.current.focus();
  };

  const handleUploadFile = async () => {
    try {
      const selected = await open({
        multiple: true,
        filters: [{
          name: "文本文件",
          extensions: ["txt", "log", "json", "xml", "prop", "cfg", "config", "ini", "sh", "bat", "yaml", "yml", "md"]
        }]
      });

      if (selected) {
        const paths = Array.isArray(selected) ? selected : [selected];
        const loadedFiles: AttachedFile[] = [];

        for (const path of paths) {
          try {
            const content = await invoke<string>("read_chat_text_file", { path });
            const name = path.split(/[/\\]/).pop() || "未命名文件";
            
            if (attachedFiles.some(f => f.path === path) || loadedFiles.some(f => f.path === path)) {
              continue;
            }
            
            loadedFiles.push({ name, path, content });
          } catch (err: any) {
            setStatusBarMessage({
              type: "error",
              message: `读取文件失败: ${err || "未知错误"}`
            });
          }
        }

        if (loadedFiles.length > 0) {
          setAttachedFiles(prev => [...prev, ...loadedFiles]);
          setStatusBarMessage({
            type: "success",
            message: `成功添加 ${loadedFiles.length} 个文件附件`
          });
        }
      }
    } catch (e: any) {
      setStatusBarMessage({
        type: "error",
        message: `选择文件失败: ${e.message || String(e)}`
      });
    }
  };

  const handleRemoveFile = (index: number) => {
    setAttachedFiles(prev => prev.filter((_, i) => i !== index));
  };

  const { 
    conversations, 
    currentConversationId, 
    addMessage, 
    setCurrentConversation,
    createNewConversation,
    deleteConversation,
    clearHistory,
    isAgentMode,
    setAgentMode,
    isAutoExecute,
    setAutoExecute,
    isMcpCollaborationEnabled,
    setMcpCollaborationEnabled,
    recommendationStats,
    recordRecommendationClick,
    aiPresets,
    activePresetId,
    applyPreset,
    savePreset,
    deletePreset,
    updateConversationTitle,
    clearConversationMessages,
  } = useAIChatStore();

  // 只有「智能代理模式 + MCP 协同开启」时才允许 AI 调用或执行任何本地工具命令
  const canExecuteAiTools = isAgentMode && isMcpCollaborationEnabled;
  const runModeLabel = !isAgentMode
    ? "常规问答"
    : !isMcpCollaborationEnabled
      ? "智能代理 · MCP 关闭"
      : isAutoExecute
        ? "智能代理 · 自动"
        : "智能代理 · 审核";

  // 自动执行免责协议弹窗状态
  const [isAutoExecuteDisclaimerOpen, setIsAutoExecuteDisclaimerOpen] = useState(false);
  const [hasReadAutoExecuteDisclaimer, setHasReadAutoExecuteDisclaimer] = useState(false);
  const [autoExecuteDisclaimerChecked, setAutoExecuteDisclaimerChecked] = useState(false);
  const autoExecuteDisclaimerRef = useRef<HTMLDivElement>(null);

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editTitleValue, setEditTitleValue] = useState("");
  const [runningCmdIdx, setRunningCmdIdx] = useState<string | null>(null);
  const [cmdOutputs, setCmdOutputs] = useState<Record<string, { stdout: string; stderr: string; exitCode?: number }>>({});
  const { setStatusBarMessage, config, updateConfig, saveToDisk } = useAppStore();
  const { selectedDevice } = useDeviceStore();
  const { deviceService } = useDeviceService();

  // 根据最近对话记录、用户点击偏好与当前设备自动生成（并随变化自动切换）4 个推荐对话方案
  const recommendedPlans = useMemo<RecommendedPlan[]>(() => generateRecommendedPlans({
    conversations,
    preferences: { topicStats: recommendationStats },
    device: selectedDevice
      ? {
          brand: selectedDevice.properties?.brand,
          model: selectedDevice.properties?.model,
          androidVersion: selectedDevice.properties?.androidVersion,
          connected: selectedDevice.connected,
          mode: selectedDevice.mode,
        }
      : undefined,
  }), [conversations, recommendationStats, selectedDevice]);
  const recommendationSignature = recommendedPlans
    .map((plan) => `${plan.topic}:${plan.reason}:${plan.description}`)
    .join("|");

  const handleRecommendationClick = (plan: RecommendedPlan) => {
    recordRecommendationClick(plan.topic);
    setInputValue(plan.prompt);
    setStatusBarMessage({
      type: "info",
      message: `已载入推荐方案：${plan.title}`,
    });
    if (textareaRef.current) textareaRef.current.focus();
  };

  // 免责协议内容溢出时若无需滚动，也视为已完整展示
  useEffect(() => {
    if (!isAutoExecuteDisclaimerOpen) return;
    const el = autoExecuteDisclaimerRef.current;
    if (!el) return;
    if (el.scrollHeight <= el.clientHeight + 4) {
      setHasReadAutoExecuteDisclaimer(true);
    }
  }, [isAutoExecuteDisclaimerOpen]);

  const handleAutoExecuteToggleRequest = () => {
    if (isAutoExecute) {
      setAutoExecute(false);
      setStatusBarMessage({ type: "info", message: "已关闭自动执行，工具命令将需要手动确认" });
      return;
    }
    if (!canExecuteAiTools) {
      setStatusBarMessage({
        type: "warning",
        message: !isMcpCollaborationEnabled
          ? "请先开启「MCP 协同」，才可启用自动执行"
          : "请先切换到「智能代理模式」，才可启用自动执行",
      });
      return;
    }
    setHasReadAutoExecuteDisclaimer(false);
    setAutoExecuteDisclaimerChecked(false);
    setIsAutoExecuteDisclaimerOpen(true);
  };

  const handleDisclaimerScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4) {
      setHasReadAutoExecuteDisclaimer(true);
    }
  };

  const handleAcceptAutoExecuteDisclaimer = () => {
    if (!hasReadAutoExecuteDisclaimer || !autoExecuteDisclaimerChecked) return;
    setAutoExecute(true);
    setIsAutoExecuteDisclaimerOpen(false);
    setStatusBarMessage({
      type: "warning",
      message: "已开启自动执行：AI 将自动调用本地工具命令，请自行承担操作风险",
    });
    logService.warn("用户已阅读并同意免责协议，开启自动执行工具命令", "AIChat", {
      category: "ai",
    });
  };

  // 右侧边栏 / 本对话产物 / 顶部搜索 / 对话快速查看刻度条
  const [aiSidebarCollapsed, setAiSidebarCollapsed] = useState(false);
  const [outlineHovered, setOutlineHovered] = useState(false);
  const [activeOutlineMsgId, setActiveOutlineMsgId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [aiArtifacts, setAiArtifacts] = useState<AiArtifactInfo[]>([]);
  const [artifactWorkspaceDir, setArtifactWorkspaceDir] = useState("");
  const [artifactsExpanded, setArtifactsExpanded] = useState(true);
  const [artifactRefreshTick, setArtifactRefreshTick] = useState(0);
  const messageListRef = useRef<HTMLDivElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (ev: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(ev.target as Node)) {
        setIsSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const handleOpenWorkspace = async () => {
    if (!artifactWorkspaceDir) {
      setStatusBarMessage({ type: "warning", message: "未获取到工作空间目录" });
      return;
    }
    try {
      await invoke("open_folder", { path: artifactWorkspaceDir });
    } catch (e: any) {
      setStatusBarMessage({ type: "warning", message: `打开工作空间失败: ${e?.message || e}` });
    }
  };

  const handleOpenBrowser = async () => {
    try {
      const res = await invoke<{ port?: number; title?: string; url?: string }>("browser_open_window");
      setStatusBarMessage({
        type: "success",
        message: `已打开受控 Chrome（调试端口 ${res?.port ?? "-"}），AI 可通过 Chrome MCP 自动操作`,
      });
    } catch (e: any) {
      const msg = typeof e === "string" ? e : (e?.message || String(e));
      setStatusBarMessage({ type: "error", message: `打开 Chrome 失败: ${msg}` });
    }
  };

  const handleOpenArtifact = async (artifact: AiArtifactInfo) => {
    try {
      const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
      await revealItemInDir(artifact.path);
    } catch (e) {
      try {
        const parts = artifact.path.split(/[\\/]/);
        parts.pop();
        await invoke("open_folder", { path: parts.join(artifact.path.includes("\\") ? "\\" : "/") });
      } catch (err: any) {
        setStatusBarMessage({ type: "warning", message: `无法打开产物: ${err?.message || err}` });
      }
    }
  };

  const handleOpenPresetModal = () => {
    setQuickProvider(config.ai?.provider || "openai");
    setQuickModel(config.ai?.model || "");
    setQuickApiKey(config.ai?.apiKey || "");
    setIsPresetModalOpen(true);
  };

  const handleSaveAsPreset = () => {
    if (!newPresetNameInput.trim()) {
      setStatusBarMessage({ type: "error", message: "请输入方案名称" });
      return;
    }
    const newId = savePreset({
      name: newPresetNameInput.trim(),
      provider: (config.ai?.provider as any) || "openai",
      model: config.ai?.model || "",
      apiKey: config.ai?.apiKey || "",
      endpoint: config.ai?.endpoint || "",
      temperature: config.ai?.temperature ?? 0.7,
    });
    applyPreset(newId);
    setNewPresetNameInput("");
    setStatusBarMessage({ type: "success", message: `方案「${newPresetNameInput.trim()}」已保存并应用` });
  };

  const handleSaveQuickConfig = async () => {
    setIsSavingQuickConfig(true);
    try {
      updateConfig({
        ai: {
          ...config.ai,
          provider: quickProvider as any,
          model: quickModel,
          apiKey: quickApiKey,
        }
      });
      await saveToDisk();
      setStatusBarMessage({ type: "success", message: "AI 基础配置已保存并生效" });
    } catch (e: any) {
      setStatusBarMessage({ type: "error", message: `保存配置失败: ${e.message || String(e)}` });
    } finally {
      setIsSavingQuickConfig(false);
    }
  };
  
  const currentConversation = conversations.find(c => c.id === currentConversationId);
  const messages = React.useMemo(() => currentConversation?.messages || [], [currentConversation?.messages]);
  const toolRunPlan = React.useMemo(() => buildToolRunPlan(messages), [messages]);
  const sessionUsage = React.useMemo(
    () => sumTokenUsages(messages.map((msg) => msg.usage)),
    [messages]
  );

  const conversationArtifactPaths = React.useMemo(
    () => extractArtifactPathsFromMessages(messages),
    [messages]
  );
  const conversationStartedSec = currentConversation?.createdAt
    ? Math.floor(Date.parse(currentConversation.createdAt) / 1000)
    : undefined;
  const conversationUpdatedSec = currentConversation?.updatedAt
    ? Math.floor(Date.parse(currentConversation.updatedAt) / 1000)
    : undefined;

  useEffect(() => {
    let cancelled = false;
    const toEpoch = (value: number | undefined) =>
      value !== undefined && Number.isFinite(value) ? value : undefined;
    (async () => {
      try {
        const payload = await invoke<AiArtifactsPayload>("list_ai_artifacts", {
          paths: conversationArtifactPaths,
          since: toEpoch(conversationStartedSec),
          until: toEpoch(conversationUpdatedSec),
          conversationId: currentConversationId,
        });
        if (cancelled) return;
        setAiArtifacts(payload.artifacts || []);
        if (payload.workspaceDir) setArtifactWorkspaceDir(payload.workspaceDir);
      } catch (e) {
        logService.debug("加载当前对话产物失败", "AIChatPanel", e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    currentConversationId,
    conversationArtifactPaths,
    conversationStartedSec,
    conversationUpdatedSec,
    artifactRefreshTick,
  ]);

  // 切换 / 新建对话时同步后端当前产物目录，确保工具产物写入对应会话目录
  useEffect(() => {
    if (!currentConversationId) return;
    invoke("set_active_conversation", { conversationId: currentConversationId })
      .catch((e) => logService.debug("同步对话产物目录失败", "AIChatPanel", e));
  }, [currentConversationId]);

  useEffect(() => {
    const onFocus = () => setArtifactRefreshTick((tick) => tick + 1);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  const outlineItems = React.useMemo(
    () =>
      messages
        .filter((m) => m.role === "user")
        .map((m) => {
          const clean = (m.content || "").replace(/\s+/g, " ").trim();
          return {
            id: m.id,
            text: clean ? (clean.length > 22 ? `${clean.slice(0, 22)}…` : clean) : "（空消息）",
          };
        }),
    [messages]
  );

  useEffect(() => {
    if (outlineItems.length === 0) {
      setActiveOutlineMsgId(null);
      return;
    }
    setActiveOutlineMsgId((prev) =>
      prev && outlineItems.some((item) => item.id === prev) ? prev : outlineItems[outlineItems.length - 1].id
    );
  }, [currentConversationId, outlineItems]);

  const jumpToMessage = (msgId: string) => {
    setActiveOutlineMsgId(msgId);
    const el = document.querySelector(`[data-msg-id="${msgId}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const handleMessageScroll = () => {
    const container = messageListRef.current;
    if (!container) return;
    const nodes = container.querySelectorAll<HTMLElement>('[data-msg-role="user"]');
    const top = container.getBoundingClientRect().top;
    let currentId: string | null = null;
    nodes.forEach((node) => {
      if (node.getBoundingClientRect().top - top <= 90) {
        currentId = node.getAttribute("data-msg-id");
      }
    });
    if (currentId) setActiveOutlineMsgId(currentId);
  };

  const searchResults = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [] as { convId: string; convTitle: string; msgId?: string; snippet: string }[];
    const results: { convId: string; convTitle: string; msgId?: string; snippet: string }[] = [];
    for (const conv of conversations) {
      const titleHit = (conv.title || "").toLowerCase().includes(q);
      let matchedInMessages = false;
      for (const msg of conv.messages) {
        if (msg.role === "tool") continue;
        const content = msg.content || "";
        const idx = content.toLowerCase().indexOf(q);
        if (idx >= 0) {
          matchedInMessages = true;
          const start = Math.max(0, idx - 14);
          const snippet = content.slice(start, start + 60).replace(/\s+/g, " ");
          results.push({
            convId: conv.id,
            convTitle: conv.title,
            msgId: msg.id,
            snippet: `${msg.role === "user" ? "我" : "AI"}：${start > 0 ? "…" : ""}${snippet}${content.length > start + 60 ? "…" : ""}`,
          });
          if (results.length >= 25) return results;
        }
      }
      if (titleHit && !matchedInMessages) {
        results.push({ convId: conv.id, convTitle: conv.title, snippet: "会话标题匹配" });
      }
    }
    return results.slice(0, 25);
  }, [searchQuery, conversations]);

  const handleSelectSearchResult = (result: { convId: string; msgId?: string }) => {
    setIsSearchOpen(false);
    setCurrentConversation(result.convId);
    if (result.msgId) {
      const targetId = result.msgId;
      setTimeout(() => jumpToMessage(targetId), 180);
    }
  };
  const [expandedToolRuns, setExpandedToolRuns] = useState<Record<string, boolean>>({});

  const filteredConversations = React.useMemo(() => {
    if (!historySearchQuery.trim()) return conversations;
    const q = historySearchQuery.toLowerCase();
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
    );
  }, [conversations, historySearchQuery]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  useEffect(() => {
    const unlisten = listen<{ prompt: string }>("ai-prompt-sync", (event) => {
      logService.debug("收到内容同步:", 'AIChatPanel', event.payload);
      setInputValue(event.payload.prompt);
    });
    
    return () => {
      unlisten.then(f => f()).catch((error) => { logService.error("未处理的异步操作失败", "AIChatPanel", error instanceof Error ? error : { error: String(error) }); });
    };
  }, []);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "26px";
      const scrollHeight = textareaRef.current.scrollHeight;
      const targetHeight = Math.min(Math.max(scrollHeight, 26), 120);
      textareaRef.current.style.height = `${targetHeight}px`;
      
      if (scrollHeight > 120) {
        textareaRef.current.style.overflowY = "auto";
      } else {
        textareaRef.current.style.overflowY = "hidden";
      }
      textareaRef.current.style.overflowX = "hidden";
    }
  }, [inputValue]);

  const handleStopGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsLoading(false);
    setStreamingText("");
    setStreamingReasoning("");
    setExecutingToolInfo(null);
  };

  const runFollowupAssistantStream = async (convId: string, controller: AbortController, depth = 0) => {
    try {
      const conv = useAIChatStore.getState().conversations.find((c) => c.id === convId);
      if (!conv) return;

      const historyOptions = {
        maxMessages: DEFAULT_AGENT_MAX_MESSAGES,
        maxToolChars: DEFAULT_TOOL_RESULT_MAX_CHARS,
        maxTotalChars: DEFAULT_AGENT_HISTORY_MAX_CHARS,
      };
      const toModelMessage = (msg: ChatMessage) => ({
        role: msg.role,
        content: msg.content,
        name: msg.toolName,
        tool_call_id: msg.tool_call_id,
        tool_calls: msg.tool_calls,
      });
      const chatHistory = sanitizeAgentHistory(conv.messages.map(toModelMessage), historyOptions);

      let systemMessage = isAgentMode ? (activeSkillPrompt || AGENT_SYSTEM_PROMPT) : CHAT_SYSTEM_PROMPT;
      if (selectedDevice) {
        systemMessage += `\n\n【目标设备状态】\n序列号: ${selectedDevice.serial}\n型号: ${selectedDevice.properties?.model || "Android"}`;
      }
      systemMessage += await activateConversationWorkspace(convId);

      const finalMessages = [
        { role: "system" as const, content: systemMessage },
        ...chatHistory,
      ];

      let followupText = "";
      let followupReasoning = "";
      setStreamingText("");
      beginStreamingReasoning();
      let followupToolCalls: ChatToolCall[] = [];

      const response = await aiService.chatStream({
        messages: finalMessages,
        tools: canExecuteAiTools ? activeSkillTools : undefined,
        signal: controller.signal,
        onChunk: (chunk) => {
          collapseStreamingReasoningIfNeeded();
          followupText += chunk;
          setStreamingText(followupText);
          if (messagesEndRef.current) {
            messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
          }
        },
        onReasoning: (chunk) => {
          followupReasoning += chunk;
          setStreamingReasoning(followupReasoning);
          if (messagesEndRef.current) {
            messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
          }
        },
        onToolCalls: (calls) => {
          followupToolCalls = calls;
        },
      });

      setStreamingText("");
      setStreamingReasoning("");

      if (response.error) {
        if (response.error === "用户已中止生成") {
          if (followupText) {
            addMessage(convId, {
              role: "assistant",
              content: `${followupText}\n\n*(已中止生成)*`,
              reasoning: followupReasoning || undefined,
            });
          }
          return;
        }
        throw new Error(response.error);
      }

      const finalContent = response.content || followupText;
      const resolvedReasoning = followupReasoning || response.reasoning || "";
      const effectiveToolCalls = (response.toolCalls && response.toolCalls.length > 0) ? response.toolCalls : followupToolCalls;

      if (effectiveToolCalls && effectiveToolCalls.length > 0) {
        // 先保存带 tool_calls 的 assistant 消息，与后续 tool 结果严格对应
        addMessage(convId, {
          role: "assistant",
          content: finalContent,
          reasoning: resolvedReasoning || undefined,
          usage: response.usage,
          tool_calls: effectiveToolCalls.map(tc => ({
            id: tc.id,
            type: "function",
            function: { name: tc.name, arguments: JSON.stringify(tc.arguments) }
          }))
        });

        if (depth >= 3) {
          setStatusBarMessage({
            type: "warning",
            message: "已达到单轮自动调用上限（连续 3 轮工具调用），请在工具记录中手动确认后续操作",
          });
          return;
        }

        const canAutoExecute = canExecuteAiTools && isAutoExecute;
        if (!canAutoExecute) {
          // 手动确认模式：保留待确认的工具调用，等用户在工具记录面板点击「执行并反馈」
          return;
        }

        for (const tc of effectiveToolCalls) {
          setExecutingToolInfo({ name: tc.name, args: tc.arguments });
          const execRes = await executeMcpTool(tc.name, tc.arguments, { autoConfirmed: true });
          if (!execRes.success && execRes.error && execRes.error !== "user_cancelled") {
            setStatusBarMessage({ type: "error", message: `工具 ${tc.name} 执行失败：${execRes.error}` });
          }
          addMessage(convId, {
            role: "tool",
            tool_call_id: tc.id,
            toolName: tc.name,
            toolResult: execRes.result,
            toolSuccess: execRes.success,
            toolError: execRes.error,
            content: formatToolResultContent(execRes.success, execRes.result, execRes.error),
          });
        }
        setExecutingToolInfo(null);
        await runFollowupAssistantStream(convId, controller, depth + 1);
        return;
      }

      if (finalContent) {
        addMessage(convId, {
          role: "assistant",
          content: finalContent,
          reasoning: resolvedReasoning || undefined,
          usage: response.usage,
        });
        return;
      }

      // 关键保护：模型既无文本也无工具调用时，强制发起最后一轮纯文字总结，杜绝静默卡死
      setExecutingToolInfo(null);
      let summaryText = "";
      let summaryReasoning = "";
      setStreamingText("");
      beginStreamingReasoning();

      const convLatest = useAIChatStore.getState().conversations.find((c) => c.id === convId);
      const latestHistory = sanitizeAgentHistory(
        (convLatest ? convLatest.messages : []).map(toModelMessage),
        historyOptions
      );

      const finalSummaryRes = await aiService.chatStream({
        messages: [
          {
            role: "system" as const,
            content: systemMessage + "\n\n【注意】所有工具排查已完成。请根据此前所有工具执行结果与输出内容，直接向用户给出完整、结构化的最终解答与分析表格，严禁再次发起工具调用。",
          },
          ...latestHistory,
        ],
        tools: undefined,
        signal: controller.signal,
        onChunk: (chunk) => {
          collapseStreamingReasoningIfNeeded();
          summaryText += chunk;
          setStreamingText(summaryText);
          if (messagesEndRef.current) {
            messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
          }
        },
        onReasoning: (chunk) => {
          summaryReasoning += chunk;
          setStreamingReasoning(summaryReasoning);
          if (messagesEndRef.current) {
            messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
          }
        },
      });
      setStreamingText("");
      setStreamingReasoning("");
      if (finalSummaryRes.error && finalSummaryRes.error !== "用户已中止生成") {
        throw new Error(finalSummaryRes.error);
      }
      const resolvedText = finalSummaryRes.content || summaryText;
      if (resolvedText) {
        addMessage(convId, {
          role: "assistant",
          content: resolvedText,
          reasoning: (summaryReasoning || finalSummaryRes.reasoning) || undefined,
          usage: finalSummaryRes.usage,
        });
      }
    } catch (err: any) {
      setStreamingText("");
      setStreamingReasoning("");
      setExecutingToolInfo(null);
      if (controller.signal.aborted) return;
      logService.error("Tool Calling 后续总结请求失败", "AIChat", { error: err.message, category: "ai" });
      addMessage(convId, {
        role: "assistant",
        content: `请求失败: ${err.message}\n\n建议排查：\n1. 网络连接与代理服务是否畅通\n2. 设置中的 API Key 与 Endpoint 是否正确有效\n3. 如果是本地 Ollama / LM Studio 模型，确认后台服务已就绪`,
      });
      setStatusBarMessage({ type: "error", message: `AI 请求失败: ${err.message}` });
    }
  };

  const handleManualExecuteToolCall = async (
    convId: string,
    toolCall: any,
    options?: { force?: boolean }
  ) => {
    if (!convId || isLoading) return;
    if (!canExecuteAiTools) {
      setStatusBarMessage({
        type: "warning",
        message: !isAgentMode
          ? "常规问答模式不会执行任何命令，请先切换到智能代理模式"
          : "MCP 协同已关闭：AI 不会调用或执行本地工具",
      });
      return;
    }
    setIsLoading(true);

    try {
      const conv = useAIChatStore.getState().conversations.find((c) => c.id === convId);
      const parentAssistantMsg = conv?.messages.find((m) => m.tool_calls?.some((tc: any) => tc.id === toolCall.id));
      const allToolCalls = options?.force ? [toolCall] : (parentAssistantMsg?.tool_calls || [toolCall]);

      const existingToolCallIds = new Set(
        conv?.messages.filter((m) => m.role === "tool" && m.tool_call_id).map((m) => m.tool_call_id)
      );

      for (const tc of allToolCalls) {
        if (options?.force || !existingToolCallIds.has(tc.id)) {
          let parsedArgs: any = {};
          try {
            parsedArgs = typeof tc.function?.arguments === "string"
              ? JSON.parse(tc.function.arguments || "{}")
              : (tc.arguments || {});
          } catch {
            parsedArgs = {};
          }

          const toolName = tc.function?.name || tc.name;
          setExecutingToolInfo({ name: toolName, args: parsedArgs });
          const execRes = await executeMcpTool(toolName, parsedArgs);
          if (!execRes.success && execRes.error && execRes.error !== "user_cancelled") {
            setStatusBarMessage({ type: "error", message: `工具 ${toolName} 执行失败：${execRes.error}` });
          }

          addMessage(convId, {
            role: "tool",
            tool_call_id: tc.id,
            toolName,
            toolResult: execRes.result,
            toolSuccess: execRes.success,
            toolError: execRes.error,
            content: formatToolResultContent(execRes.success, execRes.result, execRes.error),
          });
        }
      }

      setExecutingToolInfo(null);
      const controller = new AbortController();
      abortControllerRef.current = controller;
      await runFollowupAssistantStream(convId, controller);
    } catch (e: any) {
      logService.error("手动执行工具调用失败", "AIChat", { error: e.message, category: "ai" });
      if (convId) {
        addMessage(convId, { role: "assistant", content: `请求失败: ${e.message}` });
      }
    } finally {
      setIsLoading(false);
      setExecutingToolInfo(null);
      abortControllerRef.current = null;
    }
  };

  const handleSendMessage = async () => {
    if ((!inputValue.trim() && attachedFiles.length === 0) || isLoading) return;

    let userContent = inputValue.trim();
    if (attachedFiles.length > 0) {
      const filesContext = attachedFiles.map(file => {
        return `【上传的附件上下文】\n文件名: ${file.name}\n路径: ${file.path}\n内容:\n\`\`\`\n${file.content}\n\`\`\``;
      }).join("\n\n");
      userContent = `${filesContext}\n\n${userContent}`;
    }

    setInputValue("");
    setAttachedFiles([]);
    
    let convId = currentConversationId;
    if (!convId) {
      convId = createNewConversation();
    }

    addMessage(convId, { role: "user", content: userContent });
    setIsLoading(true);
    setStreamingText("");
    beginStreamingReasoning();
    setExecutingToolInfo(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const conv = useAIChatStore.getState().conversations.find((c) => c.id === convId);
      const chatHistory = (conv ? conv.messages : []).map(msg => ({
        role: msg.role,
        content: msg.content,
        name: msg.toolName,
        tool_call_id: msg.tool_call_id,
        tool_calls: msg.tool_calls,
      }));

      // 动态注入 System 设定与当前已连接物理设备上下文
      let systemMessage = isAgentMode ? (activeSkillPrompt || AGENT_SYSTEM_PROMPT) : CHAT_SYSTEM_PROMPT;
      if (selectedDevice) {
        systemMessage += `\n\n【当前目标 Android 设备上下文】\n序列号: ${selectedDevice.serial}\n型号: ${selectedDevice.properties?.model || "Android Device"}\n系统版本: Android ${selectedDevice.properties?.androidVersion || "未知"}\n模式: ${selectedDevice.mode}\n连接状态: ${selectedDevice.connected ? "已连接" : "离线"}`;
      }
      systemMessage += await activateConversationWorkspace(convId);

      // 统一清洗：补齐缺失 tool 响应、去重、截断超长工具输出，并按消息数 + 字符预算裁剪上下文
      const recentHistory = sanitizeAgentHistory(chatHistory, {
        maxMessages: DEFAULT_AGENT_MAX_MESSAGES,
        maxToolChars: DEFAULT_TOOL_RESULT_MAX_CHARS,
        maxTotalChars: DEFAULT_AGENT_HISTORY_MAX_CHARS,
      });
      const finalMessages = [
        { role: "system" as const, content: systemMessage },
        ...recentHistory,
      ];

      let accumulated = "";
      let reasoningAccumulated = "";
      let toolCallsReceived: ChatToolCall[] = [];

      const response = await aiService.chatStream({
        messages: finalMessages,
        tools: canExecuteAiTools ? activeSkillTools : undefined,
        signal: controller.signal,
        onChunk: (chunk) => {
          collapseStreamingReasoningIfNeeded();
          accumulated += chunk;
          setStreamingText(accumulated);
          if (messagesEndRef.current) {
            messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
          }
        },
        onReasoning: (chunk) => {
          reasoningAccumulated += chunk;
          setStreamingReasoning(reasoningAccumulated);
          if (messagesEndRef.current) {
            messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
          }
        },
        onToolCalls: (calls) => {
          toolCallsReceived = calls;
        },
      });

      setStreamingText("");
      setStreamingReasoning("");
      const resolvedReasoning = reasoningAccumulated || response.reasoning || "";

      if (response.error && response.error !== "用户已中止生成") {
        throw new Error(response.error);
      }

      if (response.error === "用户已中止生成") {
        if (accumulated) {
          addMessage(convId, { role: "assistant", content: `${accumulated}\n\n*(已中止生成)*`, reasoning: resolvedReasoning || undefined, usage: response.usage });
        }
        return;
      }
      
      const assistantMsgId = addMessage(convId, {
        role: "assistant",
        content: response.content || accumulated,
        reasoning: resolvedReasoning || undefined,
        usage: response.usage,
        tool_calls: toolCallsReceived.length > 0 ? toolCallsReceived.map(tc => ({
          id: tc.id,
          type: "function",
          function: { name: tc.name, arguments: JSON.stringify(tc.arguments) }
        })) : undefined
      });

      // 原生 Tool Calling (Function Calling) 闭环回路
      if (toolCallsReceived.length > 0) {
        const canAutoExecute = canExecuteAiTools && isAutoExecute;
        if (canAutoExecute) {
          for (const tc of toolCallsReceived) {
            setExecutingToolInfo({ name: tc.name, args: tc.arguments });
            const execRes = await executeMcpTool(tc.name, tc.arguments, { autoConfirmed: true });
            if (!execRes.success && execRes.error && execRes.error !== "user_cancelled") {
              setStatusBarMessage({ type: "error", message: `工具 ${tc.name} 执行失败：${execRes.error}` });
            }
            addMessage(convId, {
              role: "tool",
              tool_call_id: tc.id,
              toolName: tc.name,
              toolResult: execRes.result,
              toolSuccess: execRes.success,
              toolError: execRes.error,
              content: formatToolResultContent(execRes.success, execRes.result, execRes.error),
            });
          }
          setExecutingToolInfo(null);
          await runFollowupAssistantStream(convId, controller);
        }
      }
      // 向下兼容旧版 Prompt JSON Agent
      else if (canExecuteAiTools && isAutoExecute) {
        const agentData = parseAgentResponse(response.content || accumulated);
        if (agentData && agentData.actions && agentData.actions.length > 0) {
          setCheckedActions(prev => ({
            ...prev,
            [assistantMsgId]: agentData.actions.map(() => true)
          }));
          scheduleAfterMount(() => {
            handleRunAgentCommands(assistantMsgId, agentData);
          }, 100);
        }
      }

    } catch (error: any) {
      if (controller.signal.aborted) return;
      logService.error("AI 聊天界面请求失败", "AIChat", { 
        error: error.message, 
        stack: error.stack,
        isAgentMode,
        conversationId: convId,
        category: "ai" 
      });
      addMessage(convId || "", { 
        role: "assistant", 
        content: `请求失败: ${error.message}\n\n建议排查：\n1. 网络连接与代理服务是否畅通\n2. 设置中的 API Key 与 Endpoint 是否正确有效\n3. 如果是本地 Ollama / LM Studio 模型，确认后台服务已就绪` 
      });
    } finally {
      setIsLoading(false);
      setStreamingText("");
      setStreamingReasoning("");
      setExecutingToolInfo(null);
      abortControllerRef.current = null;
    }
  };

  const handleRunAgentCommands = async (msgId: string, agentData: AgentResponse) => {
    if (!canExecuteAiTools) {
      setStatusBarMessage({
        type: "warning",
        message: "未启用 AI 工具执行（需要智能代理模式且开启 MCP 协同）",
      });
      return;
    }
    if (!selectedDevice) {
      setStatusBarMessage({
        type: "error",
        message: "未选中设备：请先在主界面或连接管理中选中一台 Android 设备"
      });
      setExecutionLogs(prev => ({
        ...prev,
        [msgId]: " 执行失败: 未检测到已选中的 Android 设备，请连接并选择设备后重试。\n"
      }));
      return;
    }

    const currentChecked = checkedActions[msgId] || agentData.actions.map(() => true);
    const actionsToRun = agentData.actions.filter((_, idx) => currentChecked[idx] !== false);

    if (actionsToRun.length === 0) return;

    setExecutingMsgId(msgId);
    setExecutionLogs(prev => ({
      ...prev,
      [msgId]: `开始在设备 [${selectedDevice.serial}] 上执行指令...\n`
    }));

    try {
      for (const action of actionsToRun) {
        // 1. 打印当前步骤
        setExecutionLogs(prev => ({
          ...prev,
          [msgId]: (prev[msgId] || "") + ` [安全校验] 正在校验: ${action.command} ...\n`
        }));

        // 2. 调用 Rust 后端进行安全检查
        const safetyResult = await invoke<{ isSafe: boolean; dangerLevel: string; message: string }>(
          "verify_command_safety",
          { command: action.command }
        );

        if (!safetyResult.isSafe || safetyResult.dangerLevel === "blocked") {
          setExecutionLogs(prev => ({
            ...prev,
            [msgId]: (prev[msgId] || "") + ` [被拦截] 该命令为高危指令: ${action.command}\n原因: ${safetyResult.message}\n停止执行后续指令。\n`
          }));
          setStatusBarMessage({
            type: "error",
            message: `指令已被安全过滤器拦截: ${safetyResult.message}`
          });
          break;
        }

        if (safetyResult.dangerLevel === "warn") {
          setExecutionLogs(prev => ({
            ...prev,
            [msgId]: (prev[msgId] || "") + ` [安全警告] ${safetyResult.message}\n`
          }));
        }

        // 3. 执行指令
        setExecutionLogs(prev => ({
          ...prev,
          [msgId]: (prev[msgId] || "") + `▶ [正在执行] ${action.command} ...\n`
        }));

        const parts = action.command.trim().split(/\s+/);
        const cmdName = parts[0];
        const cmdArgs = parts.slice(1);
        
        let result;
        if (action.type === "fastboot") {
          result = await deviceService.executeFastbootCommand(
            selectedDevice.serial,
            cmdName,
            cmdArgs,
            30
          );
        } else if (action.type === "adb_shell") {
          if (cmdName === "shell") {
            result = await deviceService.executeAdbCommand(
              selectedDevice.serial,
              "shell",
              cmdArgs,
              30
            );
          } else {
            result = await deviceService.executeAdbCommand(
              selectedDevice.serial,
              "shell",
              parts,
              30
            );
          }
        } else {
          result = await deviceService.executeAdbCommand(
            selectedDevice.serial,
            cmdName,
            cmdArgs,
            30
          );
        }

        // 4. 输出命令结果
        if (result.success) {
          setExecutionLogs(prev => ({
            ...prev,
            [msgId]: (prev[msgId] || "") + ` [执行成功]\n${result.output || "(无输出)"}\n`
          }));
        } else {
          setExecutionLogs(prev => ({
            ...prev,
            [msgId]: (prev[msgId] || "") + ` [执行失败]\n错误信息: ${result.error || "未知错误"}\n停止后续指令的执行。\n`
          }));
          setStatusBarMessage({
            type: "error",
            message: `执行指令失败: ${result.error || "未知错误"}`
          });

          // 如果开启了智能代理模式，自动启动自我纠错诊断与修复
          if (isAgentMode) {
            setExecutionLogs(prev => ({
              ...prev,
              [msgId]: (prev[msgId] || "") + ` [自我纠错] 正在将错误报告自动反馈给 AI 助手进行诊断与修复方案生成...\n`
            }));
            const currentAction = action;
            const currentError = result.error || "未知错误";
            scheduleAfterMount(() => {
              handleAutoDiagnoseAndFix(currentAction, currentError);
            }, 500);
          }

          break;
        }
      }
    } catch (e: any) {
      setExecutionLogs(prev => ({
        ...prev,
        [msgId]: (prev[msgId] || "") + ` [异常崩溃] 执行过程中遇到意外错误: ${e.message || String(e)}\n`
      }));
    } finally {
      setExecutingMsgId(null);
    }
  };

  const handleAutoDiagnoseAndFix = async (failedAction: AgentAction, errorMsg: string) => {
    const convId = useAIChatStore.getState().currentConversationId;
    if (!convId) return;

    setIsLoading(true);

    const feedbackContent = ` [系统自动反馈] 指令执行失败！\n失败的指令: \`${failedAction.command}\`\n执行类型: \`${failedAction.type}\`\n错误信息: \`${errorMsg}\`\n\n请自我解析此错误，分析原因，并提供下一步的修复方案或可用的替代指令（如果有的话）。`;
    
    // 1. 将这条系统自动反馈的“错误信息”作为 user 消息添加到会话中
    addMessage(convId, { role: "user", content: feedbackContent });

    try {
      // 2. 获取当前会话最新的完整历史
      const targetConv = useAIChatStore.getState().conversations.find(c => c.id === convId);
      const messageList = targetConv?.messages || [];
      
      const chatHistory = messageList.map(msg => ({
        role: msg.role as "user" | "assistant" | "system",
        content: msg.content
      }));

      // 3. 构建发送给 AI 的消息
      let systemMessage = isAgentMode ? AGENT_SYSTEM_PROMPT : CHAT_SYSTEM_PROMPT;
      systemMessage += await activateConversationWorkspace(convId);
      const finalMessages = [
        { role: "system" as const, content: systemMessage },
        ...chatHistory
      ];

      // 4. 调用 AI
      const response = await aiService.chat(finalMessages);

      if (response.error) {
        throw new Error(response.error);
      }

      // 5. 将 AI 的诊断和纠错方案输出
      const assistantMsgId = addMessage(convId, { role: "assistant", content: response.content, reasoning: response.reasoning || undefined, usage: response.usage });

      // 6. 如果是 Agent 模式且是全自动执行，检测到新指令则触发自动执行！
      if (canExecuteAiTools && isAutoExecute) {
        const agentData = parseAgentResponse(response.content);
        if (agentData && agentData.actions && agentData.actions.length > 0) {
          setCheckedActions(prev => ({
            ...prev,
            [assistantMsgId]: agentData.actions.map(() => true)
          }));
          scheduleAfterMount(() => {
            handleRunAgentCommands(assistantMsgId, agentData);
          }, 100);
        }
      }
    } catch (e: any) {
      logService.error("自动诊断与修复请求失败", "AIChat", { error: e.message, category: "ai" });
      addMessage(convId, {
        role: "assistant",
        content: ` 自动错误反馈与诊断请求失败: ${e.message || String(e)}。建议您手动修改或执行替代指令。`
      });
    } finally {
      setIsLoading(false);
    }
  };

  const formatMessagesForExport = (msgList: any[]): string => {
    const sections: string[] = [];
    for (const msg of msgList) {
      const time = new Date(msg.timestamp).toLocaleString();
      if (msg.role === "user") {
        sections.push(`### 用户 (${time})\n\n${msg.content}\n\n---`);
      } else if (msg.role === "tool") {
        let toolBody = msg.content;
        try {
          const parsed = JSON.parse(msg.content);
          toolBody = "```json\n" + JSON.stringify(parsed, null, 2) + "\n```";
        } catch {
          // 非 JSON 内容按纯文本输出
        }
        sections.push(`> **工具执行反馈: ${msg.toolName || "本地工具"}** (${time})\n\n${toolBody}\n\n---`);
      } else if (msg.role === "assistant") {
        if (!msg.content && msg.tool_calls && msg.tool_calls.length > 0) {
          const callsSummary = msg.tool_calls.map((tc: any) => `- 请求调用工具: \`${tc.function?.name || tc.name}\``).join("\n");
          sections.push(`> **发起工具调用** (${time})\n\n${callsSummary}\n\n---`);
          continue;
        }

        const agentData = parseAgentResponse(msg.content);
        if (agentData) {
          let md = `### AI 助手 (${time})\n\n`;
          if (agentData.thought) {
            md += `**分析与说明**:\n${agentData.thought}\n\n`;
          }
          if (agentData.risk_warning) {
            md += `> **安全风险提示**: ${agentData.risk_warning}\n\n`;
          }
          if (agentData.actions && agentData.actions.length > 0) {
            md += `**建议执行指令**:\n`;
            for (const act of agentData.actions) {
              md += `- ${act.description}\n  \`\`\`bash\n  ${act.command}\n  \`\`\`\n`;
            }
          }
          md += `\n---`;
          sections.push(md);
        } else if (msg.content) {
          sections.push(`### AI 助手 (${time})\n\n${msg.content}\n\n---`);
        }
      }
    }
    return sections.join("\n\n");
  };

  const handleCopyConversationMarkdown = async () => {
    if (!currentConversation || messages.length === 0) return;

    try {
      const markdown = formatMessagesForExport(messages);
      const text = `# ${currentConversation.title}\n\n复制时间: ${new Date().toLocaleString()}\n\n${markdown}`;
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = text;
        textArea.style.position = "fixed";
        textArea.style.left = "-9999px";
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }
      setStatusBarMessage({
        type: "success",
        message: "已复制当前对话记录（Markdown）",
      });
    } catch (error: any) {
      logService.error("复制对话记录失败", "AIChat", { error: error.message, category: "ai" });
      setStatusBarMessage({
        type: "error",
        message: `复制对话记录失败: ${error.message}`,
      });
    }
  };

  const handleExportAllConversations = async () => {
    if (conversations.length === 0) return;
    try {
      const markdown = conversations.map(conv => {
        const header = `# 对话: ${conv.title}\n创建时间: ${new Date(conv.createdAt).toLocaleString()}\n\n`;
        const body = formatMessagesForExport(conv.messages);
        return header + body;
      }).join("\n\n========================================\n\n");

      const filePath = await save({
        filters: [{ name: "Markdown", extensions: ["md"] }],
        defaultPath: `ADMT_AI_对话历史备份_${new Date().toLocaleDateString().replace(/[/:]/g, "-")}.md`,
      });

      if (filePath) {
        await writeTextFile(filePath, `# ADMT AI 助手完整对话备份\n备份时间: ${new Date().toLocaleString()}\n\n${markdown}`);
        setStatusBarMessage({
          type: "success",
          message: "所有对话已成功合并导出",
        });
      }
    } catch (error: any) {
      logService.error("批量导出对话失败", "AIChat", { error: error.message, category: "ai" });
      setStatusBarMessage({
        type: "error",
        message: `合并导出失败: ${error.message}`,
      });
    }
  };

    const handleScreenDiagnose = async () => {
    if (!canExecuteAiTools) {
      setStatusBarMessage({
        type: "warning",
        message: !isAgentMode
          ? "常规问答模式不会运行命令，请先切换到智能代理模式并开启 MCP 协同"
          : "MCP 协同已关闭：无法调用截屏等本地工具",
      });
      return;
    }
    if (!selectedDevice) {
      setStatusBarMessage({
        type: "error",
        message: "未连接设备：请先连接并选中一台 Android 设备进行屏幕截取",
      });
      return;
    }

    try {
      setStatusBarMessage({
        type: "info",
        message: `正在截取设备 ${selectedDevice.properties?.model || selectedDevice.serial} 屏幕...`,
      });

      const shotRes = await executeMcpTool("admt_take_screenshot", {
        serial: selectedDevice.serial,
      });

      if (!shotRes.success) {
        throw new Error(shotRes.error || "截屏操作失败");
      }

      setStatusBarMessage({
        type: "success",
        message: "已成功截取屏幕，正在提交 AI 诊断分析...",
      });

      const shotPath = shotRes.result?.filePath || "屏幕截图";
      const promptText = `【手机屏幕实时排错诊断】\n已成功捕获设备「${selectedDevice.properties?.model || "Android"}」当前屏幕（临时路径: ${shotPath}）。\n请分析当前屏幕显示的状态（如处于 Fastboot / Recovery / 开机向导 / 报错弹窗 / 冻屏等），并给出针对性的排错及玩机解决建议。`;

      setInputValue("");
      let convId = currentConversationId;
      if (!convId) {
        convId = createNewConversation();
      }
      addMessage(convId, { role: "user", content: promptText });
      scheduleAfterMount(() => {
        triggerStreamForMessage(convId!, promptText);
      }, 50);
    } catch (e: any) {
      setStatusBarMessage({
        type: "error",
        message: `截屏诊断失败: ${e.message || String(e)}`,
      });
    }
  };

  const handleExecuteLineCommand = async (lineCmd: string, lineKey: string) => {
    if (!canExecuteAiTools) {
      setStatusBarMessage({
        type: "warning",
        message: !isAgentMode
          ? "常规问答模式不会执行命令，请切换到智能代理模式"
          : "MCP 协同已关闭：不会执行本地工具命令",
      });
      return;
    }
    const trimmed = lineCmd.trim();
    if (!trimmed) return;

    setInlineCmdOutputs(prev => ({
      ...prev,
      [lineKey]: { status: "running", output: "正在执行...", expanded: true }
    }));

    try {
      let res;
      if (trimmed.startsWith("adb ")) {
        const sub = trimmed.replace(/^adb\s+/, "");
        res = await executeMcpTool("admt_execute_adb", { command: sub, serial: selectedDevice?.serial });
      } else if (trimmed.startsWith("fastboot ")) {
        const sub = trimmed.replace(/^fastboot\s+/, "");
        res = await executeMcpTool("admt_execute_fastboot", { command: sub });
      } else {
        res = await executeMcpTool("admt_execute_host_command", { command: trimmed });
      }
      const outputText = formatToolResultContent(res.success, res.result, res.error);

      setInlineCmdOutputs(prev => ({
        ...prev,
        [lineKey]: { status: res.success ? "success" : "error", output: outputText, expanded: true }
      }));
    } catch (err: any) {
      setInlineCmdOutputs(prev => ({
        ...prev,
        [lineKey]: { status: "error", output: err?.message || String(err), expanded: true }
      }));
    }
  };

  const triggerStreamForMessage = async (convId: string, text: string) => {
    setIsLoading(true);
    setStreamingText("");
    beginStreamingReasoning();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const conv = useAIChatStore.getState().conversations.find((c) => c.id === convId);
      const chatHistory = sanitizeAgentHistory(
        (conv ? conv.messages : []).map(msg => ({
          role: msg.role,
          content: msg.content,
          name: msg.toolName,
          tool_call_id: msg.tool_call_id,
          tool_calls: msg.tool_calls,
        })),
        {
          maxMessages: DEFAULT_AGENT_MAX_MESSAGES,
          maxToolChars: DEFAULT_TOOL_RESULT_MAX_CHARS,
          maxTotalChars: DEFAULT_AGENT_HISTORY_MAX_CHARS,
        }
      );

      let systemMessage = isAgentMode ? (activeSkillPrompt || AGENT_SYSTEM_PROMPT) : CHAT_SYSTEM_PROMPT;
      if (selectedDevice) {
        systemMessage += `\n\n【当前目标 Android 设备上下文】\n序列号: ${selectedDevice.serial}\n型号: ${selectedDevice.properties?.model || "Android Device"}\n系统版本: Android ${selectedDevice.properties?.androidVersion || "未知"}\n模式: ${selectedDevice.mode}\n连接状态: ${selectedDevice.connected ? "已连接" : "离线"}`;
      }
      systemMessage += await activateConversationWorkspace(convId);

      let accumulated = "";
      let reasoningAccumulated = "";
      let toolCallsReceived: ChatToolCall[] = [];

      const response = await aiService.chatStream({
        messages: [
          { role: "system" as const, content: systemMessage },
          ...chatHistory,
        ],
        tools: canExecuteAiTools ? activeSkillTools : undefined,
        signal: controller.signal,
        onChunk: (chunk) => {
          collapseStreamingReasoningIfNeeded();
          accumulated += chunk;
          setStreamingText(accumulated);
          if (messagesEndRef.current) {
            messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
          }
        },
        onReasoning: (chunk) => {
          reasoningAccumulated += chunk;
          setStreamingReasoning(reasoningAccumulated);
          if (messagesEndRef.current) {
            messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
          }
        },
        onToolCalls: (calls) => {
          toolCallsReceived = calls;
        },
      });

      setStreamingText("");
      setStreamingReasoning("");
      if (response.error && response.error !== "用户已中止生成") {
        throw new Error(response.error);
      }
      if (response.error === "用户已中止生成") {
        if (accumulated) {
          addMessage(convId, { role: "assistant", content: `${accumulated}\n\n*(已中止生成)*`, reasoning: (reasoningAccumulated || response.reasoning) || undefined, usage: response.usage });
        }
        return;
      }
      const assistantContent = response.content || accumulated;

      addMessage(convId, {
        role: "assistant",
        content: assistantContent,
        reasoning: (reasoningAccumulated || response.reasoning) || undefined,
        usage: response.usage,
        tool_calls: toolCallsReceived.length > 0 ? toolCallsReceived.map(tc => ({
          id: tc.id,
          type: "function",
          function: { name: tc.name, arguments: JSON.stringify(tc.arguments) }
        })) : undefined
      });

      if (conv && (conv.title.startsWith("新会话") || conv.title === "AI 玩机助手" || conv.messages.length <= 2)) {
        const derived = text.replace(/【.*?】/g, "").trim().slice(0, 16);
        if (derived) {
          updateConversationTitle(convId, derived);
        }
      }

      if (toolCallsReceived.length > 0) {
        const canAutoExecute = canExecuteAiTools && isAutoExecute;
        if (canAutoExecute) {
          for (const tc of toolCallsReceived) {
            setExecutingToolInfo({ name: tc.name, args: tc.arguments });
            const execRes = await executeMcpTool(tc.name, tc.arguments, { autoConfirmed: true });
            if (!execRes.success && execRes.error && execRes.error !== "user_cancelled") {
              setStatusBarMessage({ type: "error", message: `工具 ${tc.name} 执行失败：${execRes.error}` });
            }
            addMessage(convId, {
              role: "tool",
              tool_call_id: tc.id,
              toolName: tc.name,
              toolResult: execRes.result,
              toolSuccess: execRes.success,
              toolError: execRes.error,
              content: formatToolResultContent(execRes.success, execRes.result, execRes.error),
            });
          }
          setExecutingToolInfo(null);
          await runFollowupAssistantStream(convId, controller);
        }
      }
    } catch (e: any) {
      logService.error("自动触发诊断对话失败", "AIChat", { error: e.message });
    } finally {
      setIsLoading(false);
      setStreamingText("");
      setStreamingReasoning("");
      setExecutingToolInfo(null);
      abortControllerRef.current = null;
    }
  };

  const filteredSlashCommands = inputValue.startsWith("/")
    ? SLASH_COMMANDS.filter(c => c.cmd.toLowerCase().startsWith(inputValue.trim().toLowerCase()) || c.label.includes(inputValue.slice(1).trim()))
    : [];

  const executeSlashCommand = (item: typeof SLASH_COMMANDS[0]) => {
    setInputValue("");
    if (item.prompt === "__ACTION_SCREENSHOT__") {
      if (!canExecuteAiTools) {
        setInputValue("请截取当前手机屏幕并分析界面状态，判断是否处于 Fastboot / Recovery / 开机向导 / 报错弹窗等，并给出处理建议。");
        setStatusBarMessage({
          type: "warning",
          message: "当前不会自动截屏：仅智能代理模式且开启 MCP 协同时才可调用设备工具",
        });
        if (textareaRef.current) textareaRef.current.focus();
        return;
      }
      handleScreenDiagnose();
      return;
    }
    if (item.prompt === "__ACTION_CLEAN__") {
      if (currentConversationId) {
        clearConversationMessages(currentConversationId);
        setStatusBarMessage({ type: "success", message: "已清空当前会话消息" });
      }
      return;
    }
    let convId = currentConversationId;
    if (!convId) convId = createNewConversation();
    addMessage(convId, { role: "user", content: item.prompt });
    scheduleAfterMount(() => {
      triggerStreamForMessage(convId!, item.prompt);
    }, 50);
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleExecuteCodeBlock = async (cmdId: string, rawCmd: string) => {
    if (!canExecuteAiTools) {
      setStatusBarMessage({
        type: "warning",
        message: !isAgentMode
          ? "常规问答模式不会执行命令，请切换到智能代理模式"
          : "MCP 协同已关闭：不会执行本地工具命令",
      });
      return;
    }
    setRunningCmdIdx(cmdId);
    try {
      const cleanCmd = rawCmd.trim();
      let res: any = null;
      if (cleanCmd.startsWith("adb shell ") || cleanCmd.startsWith("adb ")) {
        const sub = cleanCmd.startsWith("adb shell ") ? cleanCmd.replace(/^adb\s+shell\s+/, "") : cleanCmd.replace(/^adb\s+/, "");
        res = await executeMcpTool("admt_execute_adb", { command: sub });
      } else if (cleanCmd.startsWith("fastboot ")) {
        const sub = cleanCmd.replace(/^fastboot\s+/, "");
        res = await executeMcpTool("admt_execute_fastboot", { command: sub });
      } else {
        res = await executeMcpTool("admt_execute_adb", { command: cleanCmd });
      }

      const stdout = res?.result?.stdout || (res?.success ? (typeof res.result === "string" ? res.result : JSON.stringify(res.result, null, 2)) : "");
      const stderr = res?.error || res?.result?.stderr || "";

      setCmdOutputs((prev) => ({
        ...prev,
        [cmdId]: {
          stdout: stdout || (res?.success ? "执行成功 (无额外输出)" : ""),
          stderr,
          exitCode: res?.result?.exitCode ?? (res?.success ? 0 : 1),
        },
      }));

      await openCommandLineWindow(cleanCmd);
      setStatusBarMessage({
        type: res?.success ? "success" : "warning",
        message: res?.success ? "指令执行完毕并已回显" : `指令执行报错: ${res?.error || "请检查设备状态"}`,
      });
    } catch (e: any) {
      setCmdOutputs((prev) => ({
        ...prev,
        [cmdId]: { stdout: "", stderr: e.message || String(e), exitCode: -1 },
      }));
    } finally {
      setRunningCmdIdx(null);
    }
  };

  const handleRunCommand = async (cmd: string) => {
    if (!canExecuteAiTools) {
      setStatusBarMessage({
        type: "warning",
        message: !isAgentMode
          ? "常规问答模式不会执行命令，请切换到智能代理模式"
          : "MCP 协同已关闭：不会执行本地工具命令",
      });
      return;
    }
    await openCommandLineWindow(cmd.trim());
    setStatusBarMessage({
      type: "success",
      message: "已发送指令至命令行执行"
    });
  };

  return (
    <div className={mergeClasses(styles.container, "admt-window-flat")}>
      {/* Main Chat Area */}
      <div className={styles.chatArea}>
        <div className={styles.chatHeader}>
          {/* 左侧：会话标题 + 无边框新建 / 历史按钮 */}
          <div style={{ display: "flex", alignItems: "center", gap: "4px", minWidth: 0, flexShrink: 1 }}>
            <Bot24Regular style={{ fontSize: "16px", color: "var(--colorBrandForeground1)", flexShrink: 0 }} />
            <Text
              weight="semibold"
              className={styles.historyItemTitle}
              style={{ fontSize: "13px", maxWidth: "200px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
              {messages.length === 0 ? "AI 玩机助手" : (currentConversation?.title || "AI 玩机助手")}
            </Text>

            <Tooltip content="新建对话" relationship="label">
              <Button
                icon={<Add24Regular style={{ fontSize: "16px" }} />}
                appearance="subtle"
                size="small"
                onClick={() => createNewConversation()}
                style={{ border: "none", backgroundColor: "transparent", boxShadow: "none", height: "28px", padding: "0 8px", fontSize: "12px" }}
              >
                新建
              </Button>
            </Tooltip>

            <Tooltip content="打开历史会话记录" relationship="label">
              <Button
                icon={<History24Regular style={{ fontSize: "15px" }} />}
                appearance="subtle"
                size="small"
                onClick={() => setIsHistoryModalOpen(true)}
                style={{ border: "none", backgroundColor: "transparent", boxShadow: "none", height: "28px", padding: "0 8px", fontSize: "12px" }}
              >
                历史{conversations.length > 0 ? ` (${conversations.length})` : ""}
              </Button>
            </Tooltip>
          </div>

          {/* 右侧：搜索、复制对话记录与展开侧边栏 */}
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0, flexWrap: "nowrap" }}>
            <div className={styles.searchWrap} ref={searchBoxRef}>
              <div style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                width: "188px",
                height: "30px",
                padding: "0 10px",
                borderRadius: "999px",
                backgroundColor: "var(--colorNeutralBackground2)",
                border: `1px solid ${tokens.colorNeutralStroke2}`,
                boxSizing: "border-box",
              }}>
                <Search24Regular style={{ fontSize: "14px", color: "var(--colorNeutralForeground3)", flexShrink: 0 }} />
                <input
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setIsSearchOpen(true);
                  }}
                  onFocus={() => setIsSearchOpen(true)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && searchResults.length > 0) {
                      handleSelectSearchResult(searchResults[0]);
                    } else if (e.key === "Escape") {
                      setIsSearchOpen(false);
                    }
                  }}
                  placeholder="搜索对话..."
                  style={{
                    flex: 1,
                    minWidth: 0,
                    border: "none",
                    outline: "none",
                    backgroundColor: "transparent",
                    fontSize: "12px",
                    color: "var(--colorNeutralForeground1)",
                    fontFamily: "inherit",
                  }}
                />
              </div>
              {isSearchOpen && searchQuery.trim().length > 0 && (
                <div className={styles.searchDropdown}>
                  {searchResults.length === 0 ? (
                    <div style={{ padding: "10px 8px", fontSize: "12px", color: "var(--colorNeutralForeground4)" }}>
                      未找到与「{searchQuery.trim()}」匹配的对话
                    </div>
                  ) : (
                    searchResults.map((result, idx) => (
                      <div
                        key={`${result.convId}_${result.msgId || "title"}_${idx}`}
                        className={styles.searchResultItem}
                        onClick={() => handleSelectSearchResult(result)}
                      >
                        <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--colorNeutralForeground1)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {result.convTitle}
                        </span>
                        <span style={{ fontSize: "11px", color: "var(--colorNeutralForeground3)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {result.snippet}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            <Tooltip content="复制当前对话记录（Markdown）" relationship="label">
              <Button
                icon={<Copy16Regular style={{ fontSize: "16px" }} />}
                appearance="subtle"
                size="small"
                onClick={handleCopyConversationMarkdown}
                disabled={!currentConversationId || messages.length === 0}
              />
            </Tooltip>
            {aiSidebarCollapsed && (
              <Tooltip content="展开右侧边栏" relationship="label">
                <Button
                  icon={<PanelLeftExpand24Regular style={{ fontSize: "16px" }} />}
                  appearance="subtle"
                  size="small"
                  onClick={() => setAiSidebarCollapsed(false)}
                  style={{ minWidth: "28px", width: "28px", height: "28px", padding: 0 }}
                />
              </Tooltip>
            )}
          </div>
        </div>


      {currentConversationId ? (
        <>
          <div className={styles.chatBody}>
          <div ref={messageListRef} className={styles.messageList} onScroll={handleMessageScroll}>
              {messages.length === 0 ? (
                <div className={styles.emptyState} style={{ padding: "16px 8px", maxWidth: "660px", margin: "auto" }}>
                  <img src={admtLogo64} alt="玩机管家" style={{ width: "56px", height: "56px", borderRadius: "12px", marginBottom: "4px" }} />
                  <Text size={500} weight="semibold">有什么可以帮您的？</Text>
                  <Text align="center" style={{ color: tokens.colorNeutralForeground3, marginTop: "2px" }}>
                    可询问 Android 调试、刷机或快捷诊断。
                  </Text>

                  {/* 推荐对话方案：根据最近对话记录、点击偏好与设备信息自动生成并切换 */}
                  <div style={{
                    display: "flex",
                    alignItems: "center",
                    width: "100%",
                    marginTop: "18px",
                  }}>
                    <Text size={100} weight="semibold" style={{ color: "var(--colorNeutralForeground3)" }}>
                      为你推荐
                    </Text>
                  </div>
                  <div
                    key={recommendationSignature}
                    className="admt-fade-up"
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "10px",
                      marginTop: "6px",
                      width: "100%",
                      boxSizing: "border-box",
                    }}
                  >
                    {recommendedPlans.map((plan) => (
                      <div
                        key={plan.id}
                        className={styles.diagnoseCard}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleRecommendationClick(plan)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleRecommendationClick(plan);
                          }
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          {renderRecommendationIcon(plan.topic)}
                          <Text weight="semibold">{plan.title}</Text>
                        </div>
                        <Text size={100} style={{ color: "var(--colorNeutralForeground4)", lineHeight: "1.4" }}>
                          {plan.description}
                        </Text>
                        <Text size={100} style={{ color: "var(--colorBrandForeground1)", fontSize: "10px", lineHeight: "1.3" }}>
                          {plan.reason}
                        </Text>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => {
                  if (toolRunPlan.skipIds.has(msg.id)) return null;
                  const hostRun = msg.role !== "user" ? toolRunPlan.runByHostId[msg.id] : undefined;
                  return (
                  <div 
                    key={msg.id} 
                    data-msg-id={msg.id}
                    data-msg-role={msg.role}
                    className={mergeClasses(
                      styles.messageGroup,
                      msg.role === "user" ? styles.userMessage : styles.botMessage
                    )}
                  >
                    {msg.role !== "user" && (
                      <img src={admtLogo64} alt="玩机管家" className={styles.botAvatar} />
                    )}
                    <div 
                      className={mergeClasses(
                        styles.bubbleContainer,
                        msg.role === "user" ? styles.userBubbleContainer : styles.botBubbleContainer
                      )}
                    >
                      {msg.role === "assistant" && (
                        <div className={styles.botName}>玩机管家 AI 助手</div>
                      )}
                      <div 
                        className={mergeClasses(
                          styles.messageContent,
                          msg.role === "user" ? styles.userContent : styles.botContent,
                          styles.markdownWrapper
                        )}
                      >
                      {msg.role === "assistant" && (() => {
                        const reasoningParts = hostRun?.standalone
                          ? [msg.reasoning, ...(hostRun.reasoningTexts ?? [])]
                          : [...(hostRun?.reasoningTexts ?? []), msg.reasoning];
                        const usableParts = reasoningParts.filter(
                          (part): part is string => typeof part === "string" && part.trim().length > 0
                        );
                        if (usableParts.length === 0) return null;
                        const reasoningText = usableParts.join("\n\n");
                        const reasoningExpanded = expandedReasoningMsgs[msg.id] ?? false;
                        return (
                          <ReasoningPanel
                            text={reasoningText}
                            expanded={reasoningExpanded}
                            onToggle={() => setExpandedReasoningMsgs((prev) => ({
                              ...prev,
                              [msg.id]: !reasoningExpanded,
                            }))}
                          />
                        );
                      })()}
                      {hostRun && (
                        <ToolCallRunPanel
                          run={hostRun}
                          expanded={expandedToolRuns[hostRun.id] ?? hostRun.entries.some((entry) => !entry.result)}
                          onToggle={() => {
                            const defaultExpanded = hostRun.entries.some((entry) => !entry.result);
                            setExpandedToolRuns((prev) => ({
                              ...prev,
                              [hostRun.id]: !(prev[hostRun.id] ?? defaultExpanded),
                            }));
                          }}
                          isLoading={isLoading}
                          isAutoExecute={isAutoExecute}
                          allowExecution={canExecuteAiTools}
                          executingToolInfo={executingToolInfo}
                          onExecuteToolCall={(toolCall, options) => handleManualExecuteToolCall(currentConversationId || "", toolCall, options)}
                        />
                      )}
                      {hostRun && hostRun.transitionalTexts.map((text, textIdx) => (
                        <div key={textIdx} style={{
                          whiteSpace: "pre-wrap",
                          fontSize: "13px",
                          lineHeight: 1.6,
                          color: "var(--colorNeutralForeground2)",
                          marginBottom: "6px",
                        }}>
                          {text}
                        </div>
                      ))}
                      {(() => {
                        // 1. 原生 Tool 执行结果卡片
                        if (msg.role === "tool") {
                          return (
                            <div style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: "8px",
                              width: "100%",
                              minWidth: "260px",
                              padding: "10px 12px",
                              borderRadius: "var(--admt-radius-control)",
                              backgroundColor: "var(--colorNeutralBackground3)",
                              border: "1px solid var(--colorNeutralStroke2)",
                              fontSize: "12px",
                              fontFamily: "var(--fontFamilyMonospace)",
                            }}>
                              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                                <div style={{ display: "flex", alignItems: "center", gap: "6px", fontWeight: "600", color: "var(--colorNeutralForeground1)" }}>
                                  <Wrench24Regular style={{ fontSize: "16px", color: "var(--colorBrandForeground1)" }} />
                                  <span>工具执行结果: {msg.toolName || "本地工具"}</span>
                                </div>
                                <Badge appearance="tint" color="brand" size="small">已完成</Badge>
                              </div>
                              {msg.toolResult?.imageBase64 ? (
                                <div style={{ marginTop: "4px" }}>
                                  <img
                                    src={msg.toolResult.imageBase64}
                                    alt="Screen Preview"
                                    style={{ maxWidth: "260px", maxHeight: "360px", borderRadius: "var(--admt-radius-control)", border: "1px solid var(--colorNeutralStroke1)" }}
                                  />
                                </div>
                              ) : msg.toolResult?.sources && msg.toolResult.sources.length > 0 ? (
                                <div style={{ display: "flex", flexDirection: "column", gap: "6px", padding: "6px 2px" }}>
                                  <div style={{ fontSize: "12px", color: "var(--colorBrandForeground1)", fontWeight: "600" }}>
                                    已检索到 {msg.toolResult.sources.length} 条权威信源
                                  </div>
                                  <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                                    {msg.toolResult.sources.slice(0, 3).map((s: any, idx: number) => (
                                      <div key={idx} style={{ fontSize: "12px", color: "var(--colorNeutralForeground2)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                        [{s.index}] {s.title}
                                      </div>
                                    ))}
                                    {msg.toolResult.sources.length > 3 && (
                                      <div style={{ fontSize: "11px", color: "var(--colorNeutralForeground3)" }}>
                                        ... 以及另外 {msg.toolResult.sources.length - 3} 条网页信源
                                      </div>
                                    )}
                                  </div>
                                </div>
                              ) : msg.toolResult?.message ? (
                                <div style={{ fontSize: "12px", color: "var(--colorNeutralForeground2)", lineHeight: "1.5", padding: "4px 2px" }}>
                                  {msg.toolResult.message}
                                </div>
                              ) : (
                                <pre style={{
                                  margin: 0,
                                  padding: "8px 10px",
                                  borderRadius: "var(--admt-radius-fine)",
                                  backgroundColor: "var(--colorNeutralBackground1)",
                                  overflowX: "auto",
                                  maxHeight: "160px",
                                  whiteSpace: "pre-wrap",
                                  wordBreak: "break-all",
                                  color: "var(--colorNeutralForeground2)",
                                }}>
                                  {msg.toolResult !== null && typeof msg.toolResult === "object"
                                    ? JSON.stringify(msg.toolResult, null, 2)
                                    : (msg.content || (msg.toolResult ? String(msg.toolResult) : "执行完成"))}
                                </pre>
                              )}
                            </div>
                          );
                        }

                        // 2. 旧版基于 Prompt 的 Agent 解析向下兼容
                        if (msg.role !== "user") {
                          const agentData = parseAgentResponse(msg.content);
                          if (agentData) {
                            return (
                              <div style={{ display: "flex", flexDirection: "column", gap: "12px", width: "100%", minWidth: "280px" }}>
                                <div style={{ marginBottom: "4px" }}>
                                  <Text weight="semibold"> AI 的思考:</Text>
                                  <div style={{ marginTop: "4px", color: tokens.colorNeutralForeground2, whiteSpace: "pre-wrap" }}>
                                    {agentData.thought}
                                  </div>
                                </div>
                                
                                {agentData.risk_warning && (
                                  <div style={{
                                    padding: "10px 14px",
                                    borderRadius: "var(--admt-radius-fine)",
                                    backgroundColor: agentData.danger_level === "high" ? "#FDF2F2" : "#FFFBEB",
                                    borderLeft: `4px solid ${agentData.danger_level === "high" ? "#EF4444" : "#F59E0B"}`,
                                    color: agentData.danger_level === "high" ? "#9B1C1C" : "#92400E",
                                    fontSize: "13px"
                                  }}>
                                    <Text weight="semibold">{agentData.danger_level === "high" ? " 高危风险警告: " : " 安全提示: "}</Text>
                                    {agentData.risk_warning}
                                  </div>
                                )}

                                {agentData.actions.length > 0 && (
                                  <div style={{
                                    border: `1px solid ${tokens.colorNeutralStroke2}`,
                                    borderRadius: "var(--admt-radius-control)",
                                    backgroundColor: tokens.colorNeutralBackground2,
                                    padding: "12px",
                                    display: "flex",
                                    flexDirection: "column",
                                    gap: "8px"
                                  }}>
                                    <Text weight="semibold" style={{ marginBottom: "4px" }}>拟执行操作指令清单:</Text>
                                    {agentData.actions.map((action, actionIdx) => {
                                      const isChecked = checkedActions[msg.id]?.[actionIdx] !== false;
                                      return (
                                        <div key={actionIdx} style={{
                                          display: "flex",
                                          flexDirection: "column",
                                          padding: "8px",
                                          border: `1px solid ${tokens.colorNeutralStroke1}`,
                                          borderRadius: "var(--admt-radius-fine)",
                                          backgroundColor: tokens.colorNeutralBackground1,
                                          gap: "4px"
                                        }}>
                                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                                            <Checkbox
                                              label={action.description}
                                              checked={isChecked}
                                              onChange={(e, data) => {
                                                const currentChecked = checkedActions[msg.id] || agentData.actions.map(() => true);
                                                const nextChecked = [...currentChecked];
                                                nextChecked[actionIdx] = !!data.checked;
                                                setCheckedActions({
                                                  ...checkedActions,
                                                  [msg.id]: nextChecked
                                                });
                                              }}
                                            />
                                            <span style={{
                                              fontSize: "11px",
                                              padding: "2px 6px",
                                              borderRadius: "var(--admt-radius-fine)",
                                              backgroundColor: action.type === "fastboot" ? "#E0F2FE" : "#F3F4F6",
                                              color: action.type === "fastboot" ? "#0369A1" : "#374151"
                                            }}>{action.type}</span>
                                          </div>
                                          <code style={{
                                            display: "block",
                                            padding: "4px 8px",
                                            backgroundColor: tokens.colorNeutralBackground4,
                                            borderRadius: "var(--admt-radius-fine)",
                                            fontSize: "12px",
                                            fontFamily: "monospace",
                                            marginTop: "4px",
                                            wordBreak: "break-all"
                                          }}>{action.command}</code>
                                        </div>
                                      );
                                    })}

                                    <div style={{ display: "flex", gap: "10px", marginTop: "8px", alignItems: "center" }}>
                                      <Button
                                        appearance="primary"
                                        icon={executingMsgId === msg.id ? <Spinner size="tiny" /> : <Play24Regular />}
                                        onClick={() => handleRunAgentCommands(msg.id, agentData)}
                                        disabled={executingMsgId !== null || agentData.actions.filter((_, idx) => checkedActions[msg.id]?.[idx] !== false).length === 0}
                                      >
                                        {executingMsgId === msg.id ? "正在执行..." : "一键执行选中指令"}
                                      </Button>
                                    </div>

                                    {executionLogs[msg.id] && (
                                      <div style={{
                                        marginTop: "8px",
                                        padding: "8px 12px",
                                        backgroundColor: "#1E293B",
                                        color: "#F8FAFC",
                                        borderRadius: "var(--admt-radius-fine)",
                                        fontFamily: "monospace",
                                        fontSize: "12px",
                                        maxHeight: "200px",
                                        overflowY: "auto",
                                        whiteSpace: "pre-wrap"
                                      }}>
                                        <div style={{ borderBottom: "1px solid #475569", paddingBottom: "4px", marginBottom: "4px", color: "#94A3B8", fontWeight: "bold" }}>
                                          执行控制台日志:
                                        </div>
                                        {executionLogs[msg.id]}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          }
                        }
                        
                        return (
                          <>
                            {msg.content && (
                              <ReactMarkdown 
                                remarkPlugins={[remarkGfm]}
                                components={{
                                  code({ inline, className, children, ...props }: any) {
                                    const match = /language-(\w+)/.exec(className || "");
                                    const rawCode = String(children).replace(/\n$/, "");
                                    
                                    if (!inline && rawCode.length > 0) {
                                      const isCommand = (match && ["bash", "sh", "batch", "powershell"].includes(match[1])) || rawCode.startsWith("adb ") || rawCode.startsWith("fastboot ");
                                      
                                      // 安全防御评级
                                      const isBlocked = /rm\s+-rf\s+\/|erase\s+(bootloader|partition|system|vendor)|of=\/dev\/block/i.test(rawCode);
                                      const isWarn = /erase\s+|format\s+|pm\s+(uninstall|disable)|reboot\s+edl/i.test(rawCode);
                                      const safetyLevel = isBlocked ? "blocked" : isWarn ? "warn" : "safe";

                                      const lines = isCommand ? rawCode.split('\n').filter(l => l.trim().length > 0) : [];
                                      const isMultiLine = lines.length > 1;

                                      return (
                                        <div style={{ 
                                          border: `1px solid ${safetyLevel === "blocked" ? "var(--colorPaletteRedBorder2)" : tokens.colorNeutralStroke2}`, 
                                          borderRadius: "var(--admt-radius-control)", 
                                          overflow: "hidden", 
                                          margin: "10px 0",
                                          backgroundColor: "var(--colorNeutralBackground2)",
                                        }}>
                                          <div style={{ 
                                            display: "flex", 
                                            justifyContent: "space-between", 
                                            alignItems: "center", 
                                            padding: "6px 10px", 
                                            backgroundColor: "var(--colorNeutralBackground3)",
                                            borderBottom: `1px solid ${tokens.colorNeutralStroke2}`
                                          }}>
                                            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                              <Text size={200} style={{ fontFamily: "monospace", fontWeight: 600 }}>
                                                {match ? match[1] : "code"}
                                              </Text>
                                              {isCommand && (
                                                safetyLevel === "blocked" ? (
                                                  <Badge appearance="tint" color="danger" size="small" icon={<ShieldDismiss24Regular />}>
                                                    高危拦截
                                                  </Badge>
                                                ) : safetyLevel === "warn" ? (
                                                  <Badge appearance="tint" color="warning" size="small" icon={<ShieldError24Regular />}>
                                                    敏感变更
                                                  </Badge>
                                                ) : (
                                                  <Badge appearance="tint" color="success" size="small" icon={<ShieldCheckmark24Regular />}>
                                                    安全指令
                                                  </Badge>
                                                )
                                              )}
                                            </div>
                                            <div style={{ display: "flex", gap: "6px" }}>
                                              {(() => {
                                                const codeBlockKey = `${msg.id}_code_${rawCode.slice(0, 16)}`;
                                                const isCopied = copiedCodeKey === codeBlockKey;
                                                return (
                                                  <Tooltip content={isCopied ? "已复制到剪贴板" : "复制完整代码"} relationship="label">
                                                    <Button 
                                                      size="small" 
                                                      appearance="subtle" 
                                                      icon={
                                                        isCopied ? (
                                                          <Checkmark16Regular style={{ fontSize: "14px", color: "var(--colorPaletteGreenForeground1)" }} />
                                                        ) : (
                                                          <Copy16Regular style={{ fontSize: "14px" }} />
                                                        )
                                                      } 
                                                      onClick={() => handleCopyCode(rawCode, codeBlockKey)}
                                                    />
                                                  </Tooltip>
                                                );
                                              })()}
                                              {isCommand && canExecuteAiTools && (
                                                <Tooltip content={isBlocked ? "包含高危擦除指令，已阻止全局运行" : "在命令行工具中运行完整代码"} relationship="label">
                                                  <Button 
                                                    size="small" 
                                                    appearance={safetyLevel === "blocked" ? "subtle" : "primary"} 
                                                    icon={<Play24Regular style={{ fontSize: "15px" }} />} 
                                                    onClick={() => !isBlocked && handleRunCommand(rawCode)}
                                                    disabled={isBlocked}
                                                  />
                                                </Tooltip>
                                              )}
                                            </div>
                                          </div>

                                          {/* 逐行分步执行与代码展示 */}
                                          <div style={{ padding: "8px 10px", overflowX: "auto" }}>
                                            {isCommand && isMultiLine ? (
                                              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                                                {lines.map((line, lIdx) => {
                                                  const lineKey = `${msg.id}_line_${lIdx}`;
                                                  const outputState = inlineCmdOutputs[lineKey];
                                                  const isLineComment = line.trim().startsWith("#") || line.trim().startsWith("//");
                                                  return (
                                                    <div key={lIdx} style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                                                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                                                        <code style={{ fontFamily: "var(--fontFamilyMonospace)", fontSize: "12px", color: isLineComment ? "var(--colorNeutralForeground4)" : "var(--colorNeutralForeground1)", flex: 1, wordBreak: "break-all" }}>
                                                          {line}
                                                        </code>
                                                        {!isLineComment && canExecuteAiTools && (
                                                          <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                                                            {outputState && (
                                                              <span style={{ fontSize: "11px", color: outputState.status === "success" ? "var(--colorPaletteGreenForeground1)" : outputState.status === "error" ? "var(--colorPaletteRedForeground1)" : "var(--colorBrandForeground1)" }}>
                                                                {outputState.status === "running" ? "运行中..." : outputState.status === "success" ? "完成" : "错误"}
                                                              </span>
                                                            )}
                                                            <Button
                                                              size="small"
                                                              appearance="subtle"
                                                              icon={<Play16Regular style={{ fontSize: "13px" }} />}
                                                              onClick={() => handleExecuteLineCommand(line, lineKey)}
                                                              title="单独运行此行指令"
                                                              style={{ minWidth: "22px", height: "22px", padding: 0 }}
                                                            />
                                                          </div>
                                                        )}
                                                      </div>
                                                      {outputState && outputState.output && (
                                                        <pre style={{
                                                          margin: "2px 0 6px 12px",
                                                          padding: "4px 8px",
                                                          borderRadius: "var(--admt-radius-fine)",
                                                          backgroundColor: "var(--colorNeutralBackground1)",
                                                          fontSize: "11px",
                                                          fontFamily: "var(--fontFamilyMonospace)",
                                                          color: outputState.status === "error" ? "var(--colorPaletteRedForeground1)" : "var(--colorNeutralForeground2)",
                                                          maxHeight: "80px",
                                                          overflowY: "auto",
                                                        }}>
                                                          {outputState.output}
                                                        </pre>
                                                      )}
                                                    </div>
                                                  );
                                                })}
                                              </div>
                                            ) : (
                                              <pre className={className} style={{ margin: 0, padding: 0 }}>
                                                <code className={className} {...props}>
                                                  {children}
                                                </code>
                                              </pre>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    }
                                    return <code className={className} {...props}>{children}</code>;
                                  }
                                }}
                              >
                                {msg.content}
                              </ReactMarkdown>
                            )}

                          </>
                        );
                      })()}
                    </div>
                    
                      {/* 气泡底部操作栏：每个对话气泡均可独立一键复制 */}
                      <div className={mergeClasses(
                        "bubble-actions",
                        styles.bubbleActions,
                        copiedMsgId === msg.id && styles.bubbleActionsVisible
                      )}>
                        <Tooltip 
                          content={copiedMsgId === msg.id ? "已复制到剪贴板" : "复制此条内容"} 
                          relationship="label"
                        >
                          <Button 
                            size="small" 
                            appearance="subtle" 
                            icon={
                              copiedMsgId === msg.id ? (
                                <Checkmark16Regular style={{ color: "var(--colorPaletteGreenForeground1)" }} />
                              ) : (
                                <Copy16Regular style={{ fontSize: "14px" }} />
                              )
                            } 
                            onClick={() => handleCopyMessage(msg)}
                            style={{
                              height: "24px",
                              padding: "0 6px",
                              borderRadius: "var(--admt-radius-fine)",
                              fontSize: "12px",
                              color: copiedMsgId === msg.id ? "var(--colorPaletteGreenForeground1)" : "var(--colorNeutralForeground3)",
                            }}
                          >
                            {copiedMsgId === msg.id ? "已复制" : "复制"}
                          </Button>
                        </Tooltip>
                      </div>
                    </div>
                  </div>
                  );
                })
              )}
              {isLoading && (
                <div className={mergeClasses(styles.messageGroup, styles.botMessage)}>
                  <img src={admtLogo64} alt="玩机管家" className={styles.botAvatar} />
                  <div className={mergeClasses(styles.bubbleContainer, styles.botBubbleContainer)}>
                    <div className={styles.botName}>玩机管家 AI 助手</div>
                    <div className={mergeClasses(styles.messageContent, styles.botContent, styles.markdownWrapper)}>
                    {streamingReasoning && (
                      <ReasoningPanel
                        text={streamingReasoning}
                        expanded={streamingReasoningExpanded}
                        streaming={!streamingText && !executingToolInfo}
                        onToggle={() => setStreamingReasoningExpanded((prev) => !prev)}
                      />
                    )}
                    {executingToolInfo ? (
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "4px 0" }}>
                        <Spinner size="tiny" />
                        <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>
                          正在执行工具调用，状态与记录见上方工具调用面板...
                        </Text>
                      </div>
                    ) : streamingText ? (
                      <div>
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {streamingText}
                        </ReactMarkdown>
                        <span style={{
                          display: "inline-block",
                          width: "6px",
                          height: "14px",
                          backgroundColor: "var(--colorBrandForeground1)",
                          marginLeft: "4px",
                          verticalAlign: "middle",
                        }} />
                      </div>
                    ) : streamingReasoning ? null : (
                      <Spinner size="tiny" label="正在思考..." />
                    )}
                    </div>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* 右侧：对话快速查看（默认收成刻度条，悬停展开） */}
            {outlineItems.length > 0 && (
              <aside
                className={mergeClasses(styles.outlineDock, outlineHovered && styles.outlineDockExpanded)}
                onMouseEnter={() => setOutlineHovered(true)}
                onMouseLeave={() => setOutlineHovered(false)}
                aria-label="对话快速查看"
              >
                {!outlineHovered ? (
                  <div className={styles.outlineRail}>
                    {outlineItems.map((item) => (
                      <span
                        key={item.id}
                        className={mergeClasses(
                          styles.outlineRailTick,
                          activeOutlineMsgId === item.id && styles.outlineRailTickActive
                        )}
                      />
                    ))}
                  </div>
                ) : (
                  <>
                    <div className={styles.outlineHeader}>
                      <span>对话快速查看</span>
                    </div>
                    {outlineItems.map((item) => {
                      const isActive = activeOutlineMsgId === item.id;
                      return (
                        <div
                          key={item.id}
                          className={mergeClasses(styles.outlineItem, isActive && styles.outlineItemActive)}
                          onClick={() => jumpToMessage(item.id)}
                          title={item.text}
                        >
                          <span className={styles.outlineItemText}>{item.text}</span>
                          <span className={mergeClasses(styles.outlineDash, isActive && styles.outlineDashActive)} />
                        </div>
                      );
                    })}
                  </>
                )}
              </aside>
            )}
          </div>

            <div className={styles.inputArea}>
              {attachedFiles.length > 0 && (
                <div style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "8px",
                  marginBottom: "8px",
                  maxWidth: "860px",
                  margin: "0 auto 8px",
                }}>
                  {attachedFiles.map((file, idx) => (
                    <div key={idx} style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "4px 8px",
                      backgroundColor: "var(--colorNeutralBackground3)",
                      borderRadius: "var(--admt-radius-fine)",
                      fontSize: "12px",
                      border: `1px solid var(--colorNeutralStroke2)`,
                    }}>
                      <span style={{
                        maxWidth: "180px",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis"
                      }} title={file.path}>
                        {file.name}
                      </span>
                      <Button
                        size="small"
                        appearance="subtle"
                        icon={<DismissCircle24Regular style={{ fontSize: "14px" }} />}
                        onClick={() => handleRemoveFile(idx)}
                        style={{ minWidth: "20px", height: "20px", padding: 0 }}
                      />
                    </div>
                  ))}
                </div>
              )}

              {/* 斜杠指令浮动菜单 */}
              {filteredSlashCommands.length > 0 && (
                <div style={{
                  marginBottom: "8px",
                  backgroundColor: "var(--colorNeutralBackground1)",
                  border: `1px solid ${tokens.colorNeutralStroke2}`,
                  borderRadius: "var(--admt-radius-card)",
                  boxShadow: "0 4px 16px rgba(0, 0, 0, 0.12)",
                  padding: "6px",
                  zIndex: 100,
                  display: "flex",
                  flexDirection: "column",
                  gap: "4px",
                  maxHeight: "220px",
                  overflowY: "auto",
                }}>
                  <div style={{ padding: "4px 8px", fontSize: "11px", color: "var(--colorNeutralForeground4)", fontWeight: "600" }}>
                    快捷指令（↑↓ 键切换，Enter 确认）
                  </div>
                  {filteredSlashCommands.map((item, idx) => (
                    <div
                      key={item.cmd}
                      onClick={() => executeSlashCommand(item)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "6px 10px",
                        borderRadius: "var(--admt-radius-control)",
                        backgroundColor: idx === slashMenuIndex ? "var(--colorBrandBackground2)" : "transparent",
                        cursor: "pointer",
                        fontSize: "12px",
                        transition: "background-color 0.1s ease",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <code style={{ color: "var(--colorBrandForeground1)", fontWeight: "600", fontFamily: "var(--fontFamilyMonospace)" }}>
                          {item.cmd}
                        </code>
                        <span style={{ color: "var(--colorNeutralForeground1)" }}>{item.label}</span>
                      </div>
                      <span style={{ fontSize: "11px", color: "var(--colorNeutralForeground4)" }}>回车运行</span>
                    </div>
                  ))}
                </div>
              )}

              <div className={styles.inputWrapper}>
                <Textarea
                  ref={textareaRef}
                  className={mergeClasses(styles.input, "admt-chat-input")}
                  style={{ border: "none", backgroundColor: "transparent", boxShadow: "none" }}
                  placeholder="输入问题或需求，支持 ADB / Fastboot 指令..."
                  value={inputValue}
                  onChange={(e, data) => setInputValue(data.value)}
                  onKeyDown={handleKeyPress}
                  size="small"
                  resize="none"
                  textarea={{
                    style: {
                      border: "none",
                      outline: "none",
                      backgroundColor: "transparent",
                      padding: "0",
                      fontSize: "13.5px",
                      lineHeight: "21px",
                      minHeight: "22px",
                    }
                  }}
                />

                <div className={styles.inputToolbar}>
                  <div className={styles.inputToolbarGroup}>
                    {/* 添加附件 */}
                    <Tooltip content="添加文件附件 (日志/脚本/文本)" relationship="label">
                      <Button
                        icon={<Add24Regular style={{ fontSize: "18px" }} />}
                        appearance="subtle"
                        size="small"
                        onClick={handleUploadFile}
                        disabled={isLoading}
                        className={styles.toolbarIconBtn}
                      />
                    </Tooltip>

                    {/* 运行模式切换（从顶部栏移入输入框） */}
                    <Menu>
                      <MenuTrigger disableButtonEnhancement>
                        <div
                          className={styles.toolbarPill}
                          title="点击切换运行模式与自动执行策略"
                          style={{
                            color: isAgentMode ? "var(--colorBrandForeground1)" : "var(--colorNeutralForeground2)",
                            backgroundColor: isAgentMode ? "rgba(0, 113, 227, 0.08)" : "transparent",
                            fontWeight: 500,
                          }}
                        >
                          <Sparkle20Regular style={{ fontSize: "14px" }} />
                          <span>{runModeLabel}</span>
                          <ChevronDown16Regular style={{ fontSize: "11px", opacity: 0.7 }} />
                        </div>
                      </MenuTrigger>
                      <MenuPopover style={{ borderRadius: "var(--admt-radius-card)", minWidth: "230px", padding: "6px" }}>
                        <MenuList>
                          <div style={{ padding: "4px 8px", fontSize: "11px", color: "var(--colorNeutralForeground4)", fontWeight: "600" }}>
                            运行与执行策略
                          </div>
                          <MenuItem
                            icon={isAgentMode ? <Checkmark16Regular style={{ color: "var(--colorBrandForeground1)" }} /> : <span style={{ width: "16px" }} />}
                            onClick={() => setAgentMode(true)}
                          >
                            <div style={{ display: "flex", flexDirection: "column" }}>
                              <span style={{ fontWeight: 600, fontSize: "12px" }}>智能代理模式</span>
                              <span style={{ fontSize: "10px", color: "var(--colorNeutralForeground4)" }}>默认逐项确认后执行；MCP 开启后可调用本地工具</span>
                            </div>
                          </MenuItem>
                          <MenuItem
                            icon={!isAgentMode ? <Checkmark16Regular style={{ color: "var(--colorBrandForeground1)" }} /> : <span style={{ width: "16px" }} />}
                            onClick={() => setAgentMode(false)}
                          >
                            <div style={{ display: "flex", flexDirection: "column" }}>
                              <span style={{ fontWeight: 600, fontSize: "12px" }}>常规问答模式</span>
                              <span style={{ fontSize: "10px", color: "var(--colorNeutralForeground4)" }}>纯文本建议交流，永远不会运行任何命令</span>
                            </div>
                          </MenuItem>
                          {isAgentMode && (
                            <>
                              <Divider style={{ margin: "4px 0" }} />
                              <MenuItem
                                disabled={!isMcpCollaborationEnabled}
                                icon={isAutoExecute ? <Checkmark16Regular style={{ color: "var(--colorBrandForeground1)" }} /> : <span style={{ width: "16px" }} />}
                                onClick={handleAutoExecuteToggleRequest}
                              >
                                <div style={{ display: "flex", flexDirection: "column" }}>
                                  <span style={{ fontWeight: 600, fontSize: "12px" }}>自动执行工具命令</span>
                                  <span style={{ fontSize: "10px", color: "var(--colorNeutralForeground4)" }}>
                                    {!isMcpCollaborationEnabled
                                      ? "需先开启 MCP 协同"
                                      : isAutoExecute
                                        ? "已开启 (工具将自动运行；关闭可直接点击)"
                                        : "已关闭 (需手动确认；开启前须阅读免责协议)"}
                                  </span>
                                </div>
                              </MenuItem>
                            </>
                          )}
                        </MenuList>
                      </MenuPopover>
                    </Menu>

                    {/* MCP 协同开关 */}
                    <Tooltip
                      content={isMcpCollaborationEnabled
                        ? "MCP 协同已开启：AI 可在智能代理模式下按策略调用本地工具"
                        : "MCP 协同已关闭：AI 不会调用任何本地工具，点击开启"}
                      relationship="label"
                    >
                      <div
                        className={styles.toolbarPill}
                        onClick={() => {
                          const next = !isMcpCollaborationEnabled;
                          setMcpCollaborationEnabled(next);
                          if (!next && isAutoExecute) {
                            setAutoExecute(false);
                          }
                          setStatusBarMessage({
                            type: next ? "success" : "info",
                            message: next
                              ? "MCP 协同已开启：AI 可在智能代理模式下按策略调用本地工具"
                              : "MCP 协同已关闭：AI 不会调用任何本地工具（自动执行已同步关闭）",
                          });
                        }}
                        style={{
                          color: isMcpCollaborationEnabled ? "var(--colorPaletteGreenForeground1)" : "var(--colorNeutralForeground3)",
                          backgroundColor: isMcpCollaborationEnabled ? "rgba(16, 185, 129, 0.10)" : "transparent",
                        }}
                      >
                        {isMcpCollaborationEnabled
                          ? <ShieldCheckmark24Regular style={{ fontSize: "15px" }} />
                          : <ShieldDismiss24Regular style={{ fontSize: "15px" }} />}
                        <span>MCP 协同</span>
                        <ChevronDown16Regular style={{ fontSize: "11px", opacity: 0.7 }} />
                      </div>
                    </Tooltip>

                    {selectedDevice && canExecuteAiTools && (
                      <Tooltip content="一键截取手机屏幕并诊断分析" relationship="label">
                        <Button
                          icon={<Camera24Regular style={{ fontSize: "16px" }} />}
                          appearance="subtle"
                          size="small"
                          onClick={handleScreenDiagnose}
                          disabled={isLoading}
                          className={styles.toolbarIconBtn}
                        />
                      </Tooltip>
                    )}
                  </div>

                  <div className={styles.inputToolbarGroup}>
                    {/* 模型选择 */}
                    {(() => {
                      const aiConfig = config.ai;
                      const hasApiKey = Boolean(aiConfig?.apiKey?.trim() || aiConfig?.provider === "local");
                      const currentModel = aiConfig?.model?.trim() || "";
                      return (
                        <Menu>
                          <MenuTrigger disableButtonEnhancement>
                            <div
                              className={styles.toolbarPill}
                              style={{
                                color: hasApiKey && currentModel ? "var(--colorNeutralForeground1)" : "var(--colorPaletteYellowForeground1)",
                              }}
                            >
                              <Sparkle20Regular style={{ fontSize: "15px", color: "var(--colorNeutralForeground2)" }} />
                              <span style={{ maxWidth: "160px", overflow: "hidden", textOverflow: "ellipsis" }}>
                                {hasApiKey && currentModel ? currentModel : "未配置模型"}
                              </span>
                              <ChevronDown16Regular style={{ fontSize: "11px", color: "var(--colorNeutralForeground4)" }} />
                            </div>
                          </MenuTrigger>
                          <MenuPopover style={{ borderRadius: "var(--admt-radius-card)", minWidth: "220px", padding: "6px" }}>
                            <MenuList>
                              <div style={{ padding: "4px 8px", fontSize: "11px", color: "var(--colorNeutralForeground4)", fontWeight: "600" }}>
                                快速切换 AI 模型预设
                              </div>
                              {aiPresets.map(preset => (
                                <MenuItem
                                  key={preset.id}
                                  icon={activePresetId === preset.id ? <Checkmark16Regular style={{ color: "var(--colorBrandForeground1)" }} /> : <span style={{ width: "16px" }} />}
                                  onClick={() => {
                                    applyPreset(preset.id);
                                    setStatusBarMessage({ type: "success", message: `已切换至模型预设: ${preset.name}` });
                                  }}
                                >
                                  <div style={{ display: "flex", flexDirection: "column" }}>
                                    <span style={{ fontWeight: 600, fontSize: "12px" }}>{preset.name}</span>
                                    <span style={{ fontSize: "10px", color: "var(--colorNeutralForeground4)" }}>{preset.provider.toUpperCase()} · ${preset.model}</span>
                                  </div>
                                </MenuItem>
                              ))}
                              <Divider style={{ margin: "4px 0" }} />
                              <MenuItem
                                icon={<Settings24Regular style={{ fontSize: "16px" }} />}
                                onClick={handleOpenPresetModal}
                              >
                                管理模型配置与 API Key...
                              </MenuItem>
                            </MenuList>
                          </MenuPopover>
                        </Menu>
                      );
                    })()}

                    {isLoading ? (
                      <Tooltip content="停止生成" relationship="label">
                        <Button
                          icon={<RecordStop20Regular style={{ color: "var(--colorPaletteRedForeground1)", fontSize: "15px" }} />}
                          appearance="subtle"
                          size="small"
                          onClick={handleStopGeneration}
                          className={styles.toolbarIconBtn}
                        />
                      </Tooltip>
                    ) : (
                      <Tooltip content="发送 (Enter) / 换行 (Shift+Enter)" relationship="label">
                        <Button
                          icon={<ArrowUp24Regular style={{ fontSize: "17px" }} />}
                          size="small"
                          onClick={handleSendMessage}
                          disabled={(!inputValue.trim() && attachedFiles.length === 0) || isLoading}
                          className={styles.sendCircleBtn}
                        />
                      </Tooltip>
                    )}
                  </div>
                </div>
              </div>

            </div>
          </>
        ) : (
          <div className={styles.emptyState}>
            <Chat24Regular style={{ fontSize: '64px' }} />
            <Text size={600} weight="semibold">欢迎使用 AI 助手</Text>
            <Text>点击左侧“新对话”开始交流</Text>
            <Button 
              appearance="primary" 
              style={{ marginTop: '16px' }}
              onClick={() => createNewConversation()}
            >
              发起新对话
            </Button>
          </div>
        )}
      </div>

      {/* 右侧边栏：类似工作台侧栏，提供快捷入口与本对话产物列表 */}
      {!aiSidebarCollapsed && (
        <aside className={styles.aiSidebar}>
          <div className={styles.sidebarTabBar}>
            <div className={styles.sidebarTab}>
              <img src={admtLogo64} alt="ADMT" style={{ width: "16px", height: "16px", borderRadius: "4px", flexShrink: 0 }} />
              <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>AI 对话</span>
              <Tooltip content="收起侧边栏" relationship="label">
                <Button
                  icon={<PanelRightContract24Regular style={{ fontSize: "14px" }} />}
                  appearance="transparent"
                  size="small"
                  onClick={() => setAiSidebarCollapsed(true)}
                  style={{ minWidth: "22px", width: "22px", height: "22px", padding: 0, border: "none", color: "var(--colorNeutralForeground3)" }}
                />
              </Tooltip>
            </div>
          </div>

          <div className={styles.sidebarNav}>
            <div className={styles.sidebarNavItem} onClick={handleOpenBrowser}>
              <Globe24Regular style={{ fontSize: "16px", flexShrink: 0 }} />
              <span>打开浏览器</span>
            </div>
            <div className={styles.sidebarNavItem} onClick={handleOpenWorkspace}>
              <Folder24Regular style={{ fontSize: "16px", flexShrink: 0 }} />
              <span>查看工作空间</span>
            </div>
            <div className={styles.sidebarNavItem} onClick={() => { void openLogsWindow(); }}>
              <DocumentText24Regular style={{ fontSize: "16px", flexShrink: 0 }} />
              <span>查看运行日志</span>
            </div>
            <div className={styles.sidebarNavItem} onClick={() => { void openCommandLineWindow(); }}>
              <WindowDevTools24Regular style={{ fontSize: "16px", flexShrink: 0 }} />
              <span>打开终端</span>
            </div>
          </div>

          <Tooltip
            relationship="description"
            content={
              sessionUsage.estimated
                ? "部分服务商未返回用量，带 ≈ 的数值为本地估算；统计自当前对话的全部消息"
                : "统计自当前对话的全部消息"
            }
          >
            <div
              className={styles.tokenCard}
              aria-label={`当前对话累计消耗 ${formatTokenCount(sessionUsage.totalTokens)} Tokens`}
            >
              <div className={styles.tokenCardHeader}>
                <Sparkle20Regular style={{ fontSize: "13px", color: "var(--colorBrandForeground1)", flexShrink: 0 }} />
                <span>Token 消耗</span>
              </div>
              {sessionUsage.hasUsage ? (
                <>
                  <div className={styles.tokenTotalRow}>
                    <span className={styles.tokenTotalValue}>
                      {sessionUsage.estimated ? "≈" : ""}{formatTokenCount(sessionUsage.totalTokens)}
                    </span>
                    <span className={styles.tokenUnit}>tokens</span>
                  </div>
                  <div className={styles.tokenSplitRow}>
                    <span>↑ 输入 {formatTokenCount(sessionUsage.promptTokens)}</span>
                    <span>↓ 输出 {formatTokenCount(sessionUsage.completionTokens)}</span>
                  </div>
                  {sessionUsage.cachedTokens > 0 ? (
                    <div className={styles.tokenFootRow}>
                      <span>缓存命中 {formatTokenCount(sessionUsage.cachedTokens)}</span>
                      <span>调用 {sessionUsage.calls} 次</span>
                    </div>
                  ) : (
                    <div className={styles.tokenFootRow}>
                      <span>调用次数</span>
                      <span>{sessionUsage.calls} 次</span>
                    </div>
                  )}
                </>
              ) : (
                <div style={{ color: "var(--colorNeutralForeground4)", lineHeight: 1.5 }}>
                  发送消息后显示
                </div>
              )}
            </div>
          </Tooltip>

          <div className={styles.sidebarSection}>
            <div className={styles.sidebarSectionHeader} onClick={() => setArtifactsExpanded((prev) => !prev)}>
              <span>对话产物 ({aiArtifacts.length})</span>
              <ChevronDown16Regular
                style={{
                  fontSize: "12px",
                  transform: artifactsExpanded ? "rotate(0deg)" : "rotate(-90deg)",
                  transition: "transform 0.15s ease",
                }}
              />
            </div>
            {artifactsExpanded && (
              aiArtifacts.length === 0 ? (
                <div style={{ padding: "6px 8px", fontSize: "11px", color: "var(--colorNeutralForeground4)", lineHeight: 1.5 }}>
                  暂无产物
                </div>
              ) : (
                aiArtifacts.map((artifact) => {
                  const ArtifactIcon =
                    artifact.ext === "img" || artifact.ext === "png" || artifact.ext === "jpg"
                      ? Image24Regular
                      : artifact.ext === "zip" || artifact.ext === "tgz" || artifact.ext === "apk"
                        ? FolderZip24Regular
                        : artifact.ext === "md" || artifact.ext === "txt" || artifact.ext === "html" || artifact.ext === "json" || artifact.ext === "log"
                          ? Document24Regular
                          : Code24Regular;
                  return (
                    <Tooltip
                      key={artifact.path}
                      content={`${artifact.path} · ${formatFileSize(artifact.size)} · 点击在文件夹中显示`}
                      relationship="description"
                    >
                      <div className={styles.artifactItem} onClick={() => handleOpenArtifact(artifact)}>
                        <ArtifactIcon style={{ fontSize: "16px", color: "var(--colorBrandForeground1)", flexShrink: 0 }} />
                        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {artifact.name}
                        </span>
                      </div>
                    </Tooltip>
                  );
                })
              )
            )}
          </div>
        </aside>
      )}


      {/* 历史记录独立弹窗 */}
      <Dialog open={isHistoryModalOpen} onOpenChange={(_, data) => !data.open && setIsHistoryModalOpen(false)}>
        <DialogSurface style={{ maxWidth: "700px", width: "90vw", borderRadius: "var(--admt-radius-card)" }}>
          <DialogBody>
            <DialogTitle
              action={
                <Button appearance="subtle" icon={<Dismiss24Regular />} onClick={() => setIsHistoryModalOpen(false)} />
              }
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <History24Regular style={{ color: "var(--colorBrandForeground1)" }} />
                <span>会话历史记录</span>
                <Badge size="small" appearance="tint" color="brand">
                  {conversations.length} 个会话
                </Badge>
              </div>
            </DialogTitle>

            <DialogContent style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "10px" }}>
              {/* 操作工具条 */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
                <Input
                  contentBefore={<Search24Regular style={{ fontSize: "16px" }} />}
                  placeholder="搜索历史会话标题或内容..."
                  value={historySearchQuery}
                  onChange={(_, data) => setHistorySearchQuery(data.value)}
                  style={{ flex: 1, minWidth: "220px" }}
                  size="small"
                />
                <div style={{ display: "flex", gap: "8px" }}>
                  <Button
                    size="small"
                    appearance="primary"
                    icon={<Add24Regular />}
                    onClick={() => {
                      createNewConversation();
                      setIsHistoryModalOpen(false);
                    }}
                  >
                    新建会话
                  </Button>
                  <Button
                    size="small"
                    appearance="subtle"
                    icon={<ArrowDownload24Regular />}
                    onClick={handleExportAllConversations}
                    disabled={conversations.length === 0}
                  >
                    批量导出
                  </Button>
                  <Button
                    size="small"
                    appearance="subtle"
                    icon={<Delete24Regular style={{ color: conversations.length > 0 ? tokens.colorPaletteRedForeground1 : undefined }} />}
                    onClick={clearHistory}
                    disabled={conversations.length === 0}
                    style={{ color: conversations.length > 0 ? tokens.colorPaletteRedForeground1 : undefined }}
                  >
                    清除所有
                  </Button>
                </div>
              </div>

              {/* 历史记录列表 */}
              <div style={{ maxHeight: "420px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "8px", paddingRight: "4px" }}>
                {filteredConversations.length === 0 ? (
                  <div style={{ padding: "40px 16px", textAlign: "center", color: "var(--colorNeutralForeground4)" }}>
                    <Chat24Regular style={{ fontSize: "40px", marginBottom: "8px", opacity: 0.5 }} />
                    <div>{historySearchQuery ? "未检索到匹配的历史会话" : "暂无历史会话记录"}</div>
                  </div>
                ) : (
                  filteredConversations.map((conv) => {
                    const isCurrent = conv.id === currentConversationId;
                    const lastMsg = conv.messages[conv.messages.length - 1];
                    return (
                      <div
                        key={conv.id}
                        style={{
                          padding: "10px 14px",
                          borderRadius: "var(--admt-radius-control)",
                          border: isCurrent ? "1px solid var(--colorBrandStroke1)" : "1px solid var(--colorNeutralStroke2)",
                          backgroundColor: isCurrent ? "var(--colorBrandBackground2)" : "var(--colorNeutralBackground2)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          cursor: "pointer",
                          transition: "all 0.18s ease",
                        }}
                        onClick={() => {
                          setCurrentConversation(conv.id);
                          setIsHistoryModalOpen(false);
                        }}
                      >
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px", flex: 1, minWidth: 0, paddingRight: "12px" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <Text weight={isCurrent ? "semibold" : "medium"} size={300} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {conv.title}
                            </Text>
                            {isCurrent && (
                              <Badge size="small" appearance="filled" color="brand">当前</Badge>
                            )}
                            <span style={{ fontSize: "11px", color: "var(--colorNeutralForeground4)", flexShrink: 0 }}>
                              {conv.messages.length} 条消息
                            </span>
                          </div>
                          {lastMsg && (
                            <Text size={200} style={{ color: "var(--colorNeutralForeground3)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {lastMsg.content.slice(0, 75)}
                            </Text>
                          )}
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                          <Tooltip content="删除此会话" relationship="label">
                            <Button
                              size="small"
                              appearance="subtle"
                              icon={<Delete24Regular style={{ fontSize: "14px" }} />}
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteConversation(conv.id);
                              }}
                            />
                          </Tooltip>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </DialogContent>

            <DialogActions>
              <Button appearance="secondary" onClick={() => setIsHistoryModalOpen(false)}>
                关闭
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* Skills 与 MCP 工具箱统一独立弹窗 */}
      <Dialog open={isSkillsMcpModalOpen} onOpenChange={(_, data) => !data.open && setIsSkillsMcpModalOpen(false)}>
        <DialogSurface style={{ maxWidth: "780px", width: "90vw", borderRadius: "var(--admt-radius-card)" }}>
          <DialogBody>
            <DialogTitle
              action={
                <Button appearance="subtle" icon={<Dismiss24Regular />} onClick={() => setIsSkillsMcpModalOpen(false)} />
              }
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Wrench24Regular style={{ color: "var(--colorBrandForeground1)" }} />
                <span>AI Skills 专家库与 MCP 工具箱</span>
              </div>
            </DialogTitle>

            <DialogContent style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "6px" }}>
              {/* 顶部胶囊分段 Tab 切换 */}
              <div style={{ display: "flex", justifyContent: "center", margin: "4px 0 10px" }}>
                <div style={{
                  display: "inline-flex",
                  padding: "3px",
                  borderRadius: "var(--admt-radius-pill)",
                  backgroundColor: "var(--colorNeutralBackground3)",
                  border: "1px solid var(--colorNeutralStroke2)",
                  gap: "4px"
                }}>
                  <button
                    type="button"
                    style={{
                      padding: "6px 20px",
                      borderRadius: "var(--admt-radius-pill)",
                      border: "none",
                      fontSize: "13px",
                      fontWeight: skillsMcpTab === "skills" ? "600" : "500",
                      cursor: "pointer",
                      backgroundColor: skillsMcpTab === "skills" ? "var(--colorBrandBackground2)" : "transparent",
                      color: skillsMcpTab === "skills" ? "var(--colorBrandForeground1)" : "var(--colorNeutralForeground2)",
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                      transition: "all 0.18s ease"
                    }}
                    onClick={() => setSkillsMcpTab("skills")}
                  >
                    <Sparkle24Regular style={{ fontSize: "16px" }} />
                    <span>AI Skills 技能库 ({PRESET_AI_SKILLS.length})</span>
                  </button>
                  <button
                    type="button"
                    style={{
                      padding: "6px 20px",
                      borderRadius: "var(--admt-radius-pill)",
                      border: "none",
                      fontSize: "13px",
                      fontWeight: skillsMcpTab === "mcp" ? "600" : "500",
                      cursor: "pointer",
                      backgroundColor: skillsMcpTab === "mcp" ? "var(--colorBrandBackground2)" : "transparent",
                      color: skillsMcpTab === "mcp" ? "var(--colorBrandForeground1)" : "var(--colorNeutralForeground2)",
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                      transition: "all 0.18s ease"
                    }}
                    onClick={() => setSkillsMcpTab("mcp")}
                  >
                    <Server24Regular style={{ fontSize: "16px" }} />
                    <span>MCP 本地与协议工具箱 ({ADMT_BUILTIN_MCP_TOOLS.length})</span>
                  </button>
                </div>
              </div>

              {skillsMcpTab === "skills" ? (
                /* Tab 1: Skills 专家库 */
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  {activeSkill && (
                    <div style={{
                      display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px",
                      padding: "10px 12px", borderRadius: "var(--admt-radius-control)",
                      backgroundColor: "var(--colorBrandBackground2)", border: "1px solid var(--colorBrandStroke2)",
                    }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                        <Text size={200} weight="semibold" style={{ color: "var(--colorBrandForeground1)" }}>
                          当前生效技能：{activeSkill.title}
                        </Text>
                        <Text size={100} style={{ color: "var(--colorNeutralForeground3)" }}>
                          {activeSkill.allowedTools?.length
                            ? `可用工具已限定为 ${getToolsForSkill(activeSkill).length} / ${ADMT_BUILTIN_MCP_TOOLS.length} 项`
                            : "纯提示词技能（不限制工具）"}
                        </Text>
                      </div>
                      <Button size="small" appearance="secondary" onClick={handleClearActiveSkill}>
                        清除技能
                      </Button>
                    </div>
                  )}
                  <Text size={200} style={{ color: "var(--colorNeutralForeground3)" }}>
                    选择专家 System Prompt 预设增强专业度；「可执行技能」会同时绑定工具白名单与推荐流程，选中后 AI 只能调用该技能允许的工具：
                  </Text>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", maxHeight: "450px", overflowY: "auto", paddingRight: "4px" }}>
                    {PRESET_AI_SKILLS.map((skill) => (
                      <div
                        key={skill.id}
                        style={{
                          padding: "14px",
                          borderRadius: "var(--admt-radius-control)",
                          border: "1px solid var(--colorNeutralStroke2)",
                          backgroundColor: "var(--colorNeutralBackground2)",
                          display: "flex",
                          flexDirection: "column",
                          gap: "8px",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                          <Text weight="bold" size={300}>
                            {skill.title}
                          </Text>
                          <div style={{ display: "flex", alignItems: "center", gap: "4px", flexShrink: 0 }}>
                            {skill.executable && (
                              <Badge size="small" appearance="filled" color="success">
                                可执行
                              </Badge>
                            )}
                            <Badge size="small" appearance="tint" color="brand">
                              {skill.category}
                            </Badge>
                          </div>
                        </div>
                        <Text size={200} style={{ color: "var(--colorNeutralForeground3)", lineHeight: "1.4" }}>
                          {skill.description}
                        </Text>
                        {skill.executable && skill.allowedTools?.length ? (
                          <Text size={100} style={{ color: "var(--colorBrandForeground1)" }}>
                            绑定 {skill.allowedTools.length} 个工具{skill.steps?.length ? ` · ${skill.steps.length} 步流程` : ""}
                          </Text>
                        ) : null}
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                          {skill.tags.map((t, idx) => (
                            <span key={idx} style={{ fontSize: "11px", padding: "1px 6px", background: "var(--colorNeutralBackground3)", borderRadius: "var(--admt-radius-fine)" }}>
                              #{t}
                            </span>
                          ))}
                        </div>
                        <div style={{ display: "flex", gap: "8px", marginTop: "auto", paddingTop: "6px" }}>
                          <Button size="small" appearance="primary" onClick={() => handleApplySkill(skill, "system")}>
                            {skill.executable ? "启用技能" : "注入为系统设定"}
                          </Button>
                          <Button size="small" appearance="secondary" onClick={() => handleApplySkill(skill, "input")}>
                            插入输入框
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                /* Tab 2: MCP 工具箱 */
                <div style={{ display: "flex", flexDirection: "column", gap: "12px", maxHeight: "460px", overflowY: "auto", paddingRight: "4px" }}>
                  <Text size={200} style={{ color: "var(--colorNeutralForeground3)" }}>
                    支持在无需 AI 触发的情况下，手动选择已注册的 MCP 工具并传参执行，实时验证返回数据或直接带入对话：
                  </Text>

                  {/* 工具选择 */}
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    {ADMT_BUILTIN_MCP_TOOLS.map((t) => (
                      <Button
                        key={t.name}
                        size="small"
                        appearance={selectedMcpTool?.name === t.name ? "primary" : "secondary"}
                        onClick={() => {
                          setSelectedMcpTool(t);
                          setMcpTestResult(null);
                        }}
                      >
                        {t.name}
                      </Button>
                    ))}
                  </div>

                  {selectedMcpTool && (
                    <div style={{ padding: "12px", borderRadius: "var(--admt-radius-control)", backgroundColor: "var(--colorNeutralBackground2)", display: "flex", flexDirection: "column", gap: "10px", border: "1px solid var(--colorNeutralStroke2)" }}>
                      <div>
                        <strong>工具说明：</strong> {selectedMcpTool.description}
                      </div>

                      {selectedMcpTool.name === "admt_execute_adb" && (
                        <div>
                          <label style={{ fontSize: "12px", display: "block", marginBottom: "4px" }}>ADB Shell 指令 (无需输入 adb)：</label>
                          <Input
                            value={mcpParamInputs.command || ""}
                            onChange={(_, d) => setMcpParamInputs((prev) => ({ ...prev, command: d.value }))}
                            placeholder="例如 getprop ro.product.model 或 pm list packages"
                            style={{ width: "100%" }}
                          />
                        </div>
                      )}

                      {selectedMcpTool.name === "admt_reboot_device" && (
                        <div>
                          <label style={{ fontSize: "12px", display: "block", marginBottom: "4px" }}>重启目标模式 (Target)：</label>
                          <Select
                            value={mcpParamInputs.target || "system"}
                            onChange={(_, d) => setMcpParamInputs((prev) => ({ ...prev, target: d.value }))}
                          >
                            <option value="system">重启至系统 (System)</option>
                            <option value="recovery">重启至 Recovery</option>
                            <option value="bootloader">重启至 Bootloader (Fastboot)</option>
                            <option value="edl">重启至 9008 (EDL)</option>
                          </Select>
                        </div>
                      )}

                      {selectedMcpTool.name === "admt_list_packages" && (
                        <div>
                          <label style={{ fontSize: "12px", display: "block", marginBottom: "4px" }}>过滤分类：</label>
                          <Select
                            value={mcpParamInputs.filter || "all"}
                            onChange={(_, d) => setMcpParamInputs((prev) => ({ ...prev, filter: d.value }))}
                          >
                            <option value="all">所有应用 (All)</option>
                            <option value="third_party">第三方用户应用 (3rd-party)</option>
                            <option value="system">系统内置应用 (System)</option>
                          </Select>
                        </div>
                      )}

                      <div style={{ display: "flex", gap: "8px" }}>
                        <Button
                          appearance="primary"
                          disabled={isTestingMcp}
                          icon={isTestingMcp ? <Spinner size="tiny" /> : <Play24Regular />}
                          onClick={handleRunManualMcpTool}
                        >
                          {isTestingMcp ? "正在执行..." : "立即测试执行"}
                        </Button>
                        {mcpTestResult && (
                          <Button appearance="secondary" onClick={handleInsertMcpResultToChat}>
                            将输出结果带入对话
                          </Button>
                        )}
                      </div>

                      {mcpTestResult && (
                        <div
                          style={{
                            padding: "10px",
                            borderRadius: "var(--admt-radius-fine)",
                            backgroundColor: "#1e293b",
                            color: "#f8fafc",
                            fontFamily: "Consolas, monospace",
                            fontSize: "12px",
                            whiteSpace: "pre-wrap",
                            maxHeight: "180px",
                            overflowY: "auto",
                          }}
                        >
                          {JSON.stringify(mcpTestResult, null, 2)}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </DialogContent>

            <DialogActions>
              <Button appearance="secondary" onClick={() => setIsSkillsMcpModalOpen(false)}>
                关闭
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* AI 方案与快速配置弹窗 */}
      <Dialog open={isPresetModalOpen} onOpenChange={(_, data) => !data.open && setIsPresetModalOpen(false)}>
        <DialogSurface style={{ maxWidth: "620px", width: "90vw", borderRadius: "var(--admt-radius-card)" }}>
          <DialogBody>
            <DialogTitle
              action={
                <Button appearance="subtle" icon={<Dismiss24Regular />} onClick={() => setIsPresetModalOpen(false)} />
              }
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Sparkle24Regular style={{ color: "var(--colorBrandForeground1)" }} />
                <span>AI 配置方案管理</span>
              </div>
            </DialogTitle>

            <DialogContent style={{ display: "flex", flexDirection: "column", gap: "16px", marginTop: "8px" }}>
              {/* 分段标签切换 */}
              <div style={{
                display: "flex",
                gap: "6px",
                padding: "3px",
                borderRadius: "var(--admt-radius-pill)",
                backgroundColor: "var(--colorNeutralBackground3)",
                width: "fit-content"
              }}>
                <Button
                  size="small"
                  appearance={presetModalTab === "presets" ? "primary" : "subtle"}
                  onClick={() => setPresetModalTab("presets")}
                  style={{ borderRadius: "var(--admt-radius-pill)", fontSize: "12px", height: "26px" }}
                >
                  多方案选择与切换 ({aiPresets.length})
                </Button>
                <Button
                  size="small"
                  appearance={presetModalTab === "quickConfig" ? "primary" : "subtle"}
                  onClick={() => setPresetModalTab("quickConfig")}
                  style={{ borderRadius: "var(--admt-radius-pill)", fontSize: "12px", height: "26px" }}
                >
                  快捷通道与密钥配置
                </Button>
              </div>

              {presetModalTab === "presets" ? (
                /* Tab 1: 方案列表与保存 */
                <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                  {/* 保存当前为新方案 */}
                  <div style={{
                    padding: "12px 14px",
                    borderRadius: "var(--admt-radius-panel)",
                    backgroundColor: "var(--colorNeutralBackground2)",
                    border: "1px solid var(--colorNeutralStroke2)",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px"
                  }}>
                    <Text size={200} weight="semibold">将当前参数保存为新方案</Text>
                    <div style={{ display: "flex", gap: "8px" }}>
                      <Input
                        value={newPresetNameInput}
                        onChange={(_, d) => setNewPresetNameInput(d.value)}
                        placeholder="例如：DeepSeek 极速版 或 GPT-4o 工作版"
                        style={{ flex: 1 }}
                        size="small"
                      />
                      <Button
                        appearance="primary"
                        icon={<Add24Regular />}
                        size="small"
                        onClick={handleSaveAsPreset}
                        disabled={!newPresetNameInput.trim()}
                      >
                        保存方案
                      </Button>
                    </div>
                  </div>

                  {/* 方案列表 */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px", maxHeight: "280px", overflowY: "auto" }}>
                    <Text size={200} style={{ color: "var(--colorNeutralForeground3)" }}>
                      已保存的方案列表（点击可立即切换）：
                    </Text>
                    {aiPresets.length === 0 ? (
                      <div style={{ padding: "24px 16px", textAlign: "center", color: "var(--colorNeutralForeground4)", fontSize: "13px" }}>
                        暂未保存任何方案，您可以将当前的 API 配置保存为方案以便随时切换。
                      </div>
                    ) : (
                      aiPresets.map(preset => {
                        const isActive = activePresetId === preset.id;
                        return (
                          <div
                            key={preset.id}
                            style={{
                              padding: "10px 14px",
                              borderRadius: "var(--admt-radius-control)",
                              border: isActive ? "1px solid var(--colorBrandStroke1)" : "1px solid var(--colorNeutralStroke2)",
                              backgroundColor: isActive ? "var(--colorBrandBackground2)" : "var(--colorNeutralBackground2)",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              transition: "all 0.15s ease",
                            }}
                          >
                            <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                <Text weight={isActive ? "semibold" : "medium"} size={300}>
                                  {preset.name}
                                </Text>
                                {isActive && (
                                  <Badge size="small" appearance="filled" color="brand">当前生效</Badge>
                                )}
                              </div>
                              <Text size={100} style={{ color: "var(--colorNeutralForeground3)" }}>
                                通道: {preset.provider} | 模型: {preset.model || "默认"}
                              </Text>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                              {!isActive && (
                                <Button
                                  size="small"
                                  appearance="secondary"
                                  onClick={() => {
                                    applyPreset(preset.id);
                                    setStatusBarMessage({
                                      type: "success",
                                      message: `已切换至方案: ${preset.name}`,
                                    });
                                  }}
                                >
                                  应用
                                </Button>
                              )}
                              <Button
                                size="small"
                                appearance="subtle"
                                icon={<Delete24Regular />}
                                onClick={() => {
                                  deletePreset(preset.id);
                                  setStatusBarMessage({
                                    type: "info",
                                    message: `已删除方案: ${preset.name}`,
                                  });
                                }}
                              />
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : (
                /* Tab 2: 快捷参数配置 */
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <Text size={200}>AI 供应商通道：</Text>
                    <Select
                      value={quickProvider}
                      onChange={(_, d) => setQuickProvider(d.value)}
                    >
                      <option value="openai">OpenAI</option>
                      <option value="anthropic">Anthropic (Claude)</option>
                      <option value="google">Google (Gemini)</option>
                      <option value="deepseek">DeepSeek</option>
                      <option value="qwen">阿里通义千问 (Qwen)</option>
                      <option value="zhipu">智谱AI (GLM)</option>
                      <option value="siliconflow">硅基流动 (SiliconFlow)</option>
                      <option value="groq">Groq</option>
                      <option value="nvidia">英伟达 (Nvidia)</option>
                      <option value="local">Local 本地模型 (Ollama)</option>
                    </Select>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <Text size={200}>模型名称 (Model)：</Text>
                    <Input
                      value={quickModel}
                      onChange={(_, d) => setQuickModel(d.value)}
                      placeholder="例如：deepseek-chat, gpt-4o, qwen-turbo..."
                    />
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <Text size={200}>API Key (密钥)：</Text>
                    <Input
                      type="password"
                      value={quickApiKey}
                      onChange={(_, d) => setQuickApiKey(d.value)}
                      placeholder="sk-..."
                    />
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "8px" }}>
                    <Button
                      appearance="subtle"
                      onClick={() => {
                        setIsPresetModalOpen(false);
                        void openSettingsWindow("ai-settings");
                      }}
                      style={{ fontSize: "12px", color: "var(--colorBrandForeground1)" }}
                    >
                      打开完整 AI 设置面板 ↗
                    </Button>

                    <Button
                      appearance="primary"
                      onClick={handleSaveQuickConfig}
                      disabled={isSavingQuickConfig}
                      icon={isSavingQuickConfig ? <Spinner size="tiny" /> : undefined}
                    >
                      {isSavingQuickConfig ? "正在保存..." : "保存并应用当前配置"}
                    </Button>
                  </div>
                </div>
              )}
            </DialogContent>

            <DialogActions>
              <Button appearance="secondary" onClick={() => setIsPresetModalOpen(false)}>
                关闭
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* 开启自动执行前的强制免责协议 */}
      <Dialog
        open={isAutoExecuteDisclaimerOpen}
        onOpenChange={(_, data) => {
          if (!data.open) {
            setIsAutoExecuteDisclaimerOpen(false);
            setHasReadAutoExecuteDisclaimer(false);
            setAutoExecuteDisclaimerChecked(false);
          }
        }}
      >
        <DialogSurface style={{ maxWidth: "580px", width: "90vw", borderRadius: "var(--admt-radius-card)" }}>
          <DialogBody>
            <DialogTitle style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <ShieldError24Regular style={{ color: "var(--colorPaletteRedForeground1)" }} />
              自动执行工具命令 · 免责协议
            </DialogTitle>
            <DialogContent style={{ display: "flex", flexDirection: "column", gap: "10px", marginTop: "6px" }}>
              <div
                ref={autoExecuteDisclaimerRef}
                onScroll={handleDisclaimerScroll}
                tabIndex={0}
                style={{
                  maxHeight: "46vh",
                  overflowY: "auto",
                  padding: "12px 14px",
                  borderRadius: "var(--admt-radius-control)",
                  border: "1px solid var(--colorNeutralStroke2)",
                  backgroundColor: "var(--colorNeutralBackground2)",
                  fontSize: "12.5px",
                  lineHeight: 1.75,
                  color: "var(--colorNeutralForeground2)",
                  outline: "none",
                }}
              >
                <p style={{ margin: "0 0 8px" }}>
                  当您在「智能代理模式」中开启「自动执行工具命令」后，AI 助手将无需逐条人工确认，自动调用 ADMT 提供的本地工具，包括但不限于：ADB / Fastboot 命令、设备文件读写、应用安装/卸载、截屏与屏幕操作、宿主机 CMD / PowerShell 命令、Chrome 浏览器自动化操作、刷机与 Root 修补脚本改写等。
                </p>
                <p style={{ margin: "0 0 8px" }}>
                  自动执行可能因模型理解偏差、参数错误、设备状态异常、驱动或固件版本差异、网络波动等原因，造成设备数据丢失、应用异常、系统损坏、设备变砖、防回滚（ARB）触发、电脑系统配置被修改等直接或间接后果，部分操作可能不可逆。
                </p>
                <p style={{ margin: "0 0 8px" }}>
                  开启前请务必确认：您已了解相关操作风险；已对重要数据做好备份；清楚当前连接的设备与目标操作；并对 AI 自动执行的全部命令及其后果自行承担责任。
                </p>
                <p style={{ margin: "0 0 8px" }}>
                  建议仅在可信环境与可控设备上使用自动执行。涉及刷机、格式化、清除数据、Root 修补、卸载应用、修改系统配置等高风险操作前，请先关闭自动执行，逐项人工确认后再执行。
                </p>
                <p style={{ margin: "0 0 8px" }}>
                  ADMT 仅提供工具与执行通道，不对因使用自动执行功能导致的任何直接或间接损失承担责任。您可以随时在「运行与执行策略」下拉框中关闭自动执行；关闭「MCP 协同」时自动执行也会同步关闭。
                </p>
                <p style={{ margin: 0 }}>
                  继续操作即表示您已完整阅读、理解并同意上述全部内容。若您不同意，请点击「取消」，保持默认的逐项人工确认模式。
                </p>
              </div>
              {!hasReadAutoExecuteDisclaimer && (
                <Text size={100} style={{ color: "var(--colorPaletteRedForeground1)" }}>
                  请向上滚动并阅读完整免责协议后再勾选同意
                </Text>
              )}
              <Checkbox
                checked={autoExecuteDisclaimerChecked}
                disabled={!hasReadAutoExecuteDisclaimer}
                onChange={(_, data) => setAutoExecuteDisclaimerChecked(Boolean(data.checked))}
                label="我已完整阅读、理解并同意上述免责协议"
              />
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => {
                  setIsAutoExecuteDisclaimerOpen(false);
                  setHasReadAutoExecuteDisclaimer(false);
                  setAutoExecuteDisclaimerChecked(false);
                }}
              >
                取消
              </Button>
              <Button
                appearance="primary"
                disabled={!hasReadAutoExecuteDisclaimer || !autoExecuteDisclaimerChecked}
                onClick={handleAcceptAutoExecuteDisclaimer}
              >
                同意并开启自动执行
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
};

export default AIChatPanel;

