import React, {
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
} from "react";
import {
  makeStyles,
  shorthands,
  mergeClasses,
  Text,
  Input,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogBody,
  DialogSurface,
  DialogActions,
  Field,
  Tooltip,
} from "@fluentui/react-components";
import {
  Play20Regular,
  Delete20Regular,
  Copy20Regular,
  Checkmark20Regular,
  Search20Regular,
  ChevronDown16Regular,
  Edit20Regular,
  Add20Regular,
  Save20Regular,
  Dismiss20Regular,
  Apps20Regular,
  WindowConsole20Regular,
} from "@fluentui/react-icons";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { useDeviceStore } from "../../stores/deviceStore";
import { useDeviceService } from "../../services/deviceService";
import { confirm } from "../../services/confirmService";
import { DeviceInfo, DeviceMode } from "../../types/device";
import {
  loadAdbCommandsConfig,
  saveAdbCommandsConfig,
  watchConfigFile,
  AdbCommandsConfig,
  AdbCommand,
  CommandCategory,
  filterCommandsBySearchTerm,
  flattenCommands,
  loadFastbootCommandsConfig,
  saveFastbootCommandsConfig,
  watchFastbootConfigFile,
  loadPowerShellCommandsConfig,
  savePowerShellCommandsConfig,
  loadCmdCommandsConfig,
  saveCmdCommandsConfig,
} from "../../utils/configLoader";
import { useAppStore } from "../../stores/appStore";
import { useTranslation } from "react-i18next";
import InteractiveTerminal, {
  type InteractiveTerminalHandle,
} from "../Console/InteractiveTerminal";
import CommandInput from "./CommandInput";
import {
  loadCommandHistory,
  pushCommandHistory,
  type CommandHistoryMap,
} from "../../utils/commandHistory";
import { logService } from '../../services/logService';


const useStyles = makeStyles({
  container: {
    display: "flex",
    flexDirection: "column",
    height: "100%",
    width: "100%",
    boxSizing: "border-box",
    padding: "16px 20px",
    gap: "12px",
    backgroundColor: "var(--colorNeutralBackground1)",
    overflow: "hidden",
  },
  // Top Header / Toolbar
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "nowrap",
    gap: "12px",
    flexShrink: 0,
  },
  headerLeft: {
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
  modeSwitcher: {
    display: "inline-flex",
    alignItems: "center",
    backgroundColor: "var(--colorNeutralBackground3)",
    padding: "2px",
    borderRadius: "var(--admt-radius-pill)",
    gap: "2px",
  },
  modeTab: {
    padding: "3px 12px",
    borderRadius: "var(--admt-radius-pill)",
    fontSize: "11px",
    fontWeight: "600",
    cursor: "pointer",
    userSelect: "none",
    color: "var(--colorNeutralForeground3)",
    transition: "all 0.15s cubic-bezier(0.16, 1, 0.3, 1)",
    letterSpacing: "0.02em",
    "&:hover": {
      color: "var(--colorNeutralForeground1)",
    },
  },
  modeTabActiveAdb: {
    backgroundColor: "var(--colorNeutralBackground1)",
    color: "var(--colorBrandForeground1)",
    boxShadow: "0 1px 3px rgba(0, 0, 0, 0.08)",
  },
  modeTabActiveFastboot: {
    backgroundColor: "var(--colorNeutralBackground1)",
    color: "var(--colorPalettePurpleForeground2)",
    boxShadow: "0 1px 3px rgba(0, 0, 0, 0.08)",
  },
  modeTabActivePs: {
    backgroundColor: "var(--colorNeutralBackground1)",
    color: "var(--colorPaletteBlueForeground2)",
    boxShadow: "0 1px 3px rgba(0, 0, 0, 0.08)",
  },
  modeTabActiveCmd: {
    backgroundColor: "var(--colorNeutralBackground1)",
    color: "var(--colorPaletteMarigoldForeground1)",
    boxShadow: "0 1px 3px rgba(0, 0, 0, 0.08)",
  },
  // Device Selector Dropdown Button
  deviceSelectorWrapper: {
    position: "relative",
  },
  deviceSelectorBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: "8px",
    height: "32px",
    padding: "0 12px",
    borderRadius: "var(--admt-radius-control)",
    backgroundColor: "var(--colorNeutralBackground2)",
    border: "1px solid var(--colorNeutralStroke2)",
    fontSize: "12px",
    color: "var(--colorNeutralForeground1)",
    cursor: "pointer",
    userSelect: "none",
    transition: "all 0.15s ease",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground3)",
      ...shorthands.borderColor("var(--colorNeutralStroke1)"),
    },
  },
  statusDot: {
    width: "7px",
    height: "7px",
    borderRadius: "50%",
    flexShrink: 0,
  },
  deviceDropdownMenu: {
    position: "absolute",
    top: "calc(100% + 4px)",
    right: 0,
    minWidth: "min(260px, 90vw)",
    backgroundColor: "var(--colorNeutralBackground1)",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-control)",
    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.12)",
    zIndex: 1000,
    maxHeight: "300px",
    overflowY: "auto",
    padding: "4px",
  },
  deviceDropdownItem: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "8px 10px",
    borderRadius: "var(--admt-radius-fine)",
    cursor: "pointer",
    fontSize: "12px",
    transition: "background-color 0.12s ease",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground2)",
    },
  },
  deviceDropdownItemSelected: {
    backgroundColor: "var(--colorNeutralBackground3)",
    fontWeight: "600",
  },
  headerRight: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
  },
  actionBtn: {
    minWidth: "32px",
    height: "32px",
    padding: "0 8px",
    borderRadius: "var(--admt-radius-control)",
    color: "var(--colorNeutralForeground2)",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground3)",
      color: "var(--colorNeutralForeground1)",
    },
  },
  actionBtnActive: {
    backgroundColor: "rgba(0, 113, 227, 0.12)",
    color: "var(--colorBrandForeground1)",
  },

  // Terminal Window Container
  terminalCard: {
    display: "flex",
    flexDirection: "column",
    flex: "1 1 0",
    minHeight: 0,
    backgroundColor: "var(--colorNeutralBackground2)",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-card)",
    overflow: "hidden",
  },
  // Inline Search Bar inside Terminal
  searchToolbar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "6px 12px",
    borderBottom: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground1)",
    gap: "8px",
  },
  searchInput: {
    flex: 1,
    maxWidth: "320px",
    height: "28px",
    fontSize: "12px",
  },
  searchMatchesText: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
    whiteSpace: "nowrap",
  },
  // 搜索命中高亮（当前项加深）
  searchMark: {
    backgroundColor: "rgba(0, 113, 227, 0.16)",
    color: "inherit",
    borderRadius: "var(--admt-radius-fine)",
  },
  searchMarkActive: {
    backgroundColor: "rgba(0, 113, 227, 0.42)",
    color: "var(--colorNeutralForegroundOnBrand)",
    borderRadius: "var(--admt-radius-fine)",
  },
  // 终端屏幕容器（承载选中复制的浮动按钮定位）
  terminalScreenWrapper: {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    flex: "1 1 0",
    minHeight: 0,
  },
  copySelectionBtn: {
    position: "absolute",
    top: "8px",
    right: "14px",
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    height: "26px",
    padding: "0 10px",
    borderRadius: "var(--admt-radius-pill)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground1)",
    color: "var(--colorNeutralForeground2)",
    fontSize: "11px",
    cursor: "pointer",
    boxShadow: "0 4px 12px rgba(0, 0, 0, 0.14)",
    zIndex: 5,
    userSelect: "none",
    "&:hover": {
      color: "var(--colorNeutralForeground1)",
    },
  },

  // Terminal Screen (Log & Output Stream)
  terminalScreen: {
    flex: "1 1 0",
    minHeight: 0,
    overflowY: "auto",
    overflowX: "auto",
    padding: "12px 14px",
    fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, 'Cascadia Code', monospace",
    fontSize: "12.5px",
    lineHeight: "1.55",
    color: "var(--colorNeutralForeground1)",
    userSelect: "text",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  },
  terminalIntro: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    color: "var(--colorNeutralForeground3)",
    padding: "20px 8px",
    fontSize: "12px",
  },
  terminalIntroTitle: {
    fontSize: "13px",
    fontWeight: "600",
    color: "var(--colorNeutralForeground2)",
  },

  // Bottom Command Prompt Input Bar
  promptBar: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "8px 12px",
    borderTop: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground1)",
  },
  promptPrefix: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    fontSize: "12px",
    fontWeight: "600",
    color: "var(--colorNeutralForeground3)",
    userSelect: "none",
    flexShrink: 0,
  },
  promptPrefixTarget: {
    color: "var(--colorBrandForeground1)",
  },
  runButton: {
    height: "32px",
    padding: "0 14px",
    borderRadius: "var(--admt-radius-control)",
    fontSize: "12px",
    fontWeight: "600",
  },

  // Quick Command Modal Grid & Cards
  dialogBody: {
    maxHeight: "65vh",
    overflowY: "auto",
    padding: "8px 0",
  },
  categorySection: {
    marginBottom: "18px",
  },
  categoryHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "6px 10px",
    backgroundColor: "var(--colorNeutralBackground3)",
    borderRadius: "var(--admt-radius-control)",
    marginBottom: "8px",
  },
  categoryTitle: {
    fontSize: "13px",
    fontWeight: "600",
    color: "var(--colorNeutralForeground1)",
  },
  commandGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
    gap: "8px",
  },
  commandCard: {
    display: "flex",
    flexDirection: "column",
    padding: "10px 12px",
    backgroundColor: "var(--colorNeutralBackground2)",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-control)",
    transition: "all 0.15s ease",
    "&:hover": {
      ...shorthands.borderColor("var(--colorNeutralStroke1)"),
      backgroundColor: "var(--colorNeutralBackground3)",
    },
  },
  commandCardLabel: {
    fontSize: "13px",
    fontWeight: "600",
    color: "var(--colorNeutralForeground1)",
    marginBottom: "4px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  commandCardCode: {
    fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    fontSize: "11px",
    color: "var(--colorBrandForeground1)",
    backgroundColor: "rgba(0, 113, 227, 0.06)",
    padding: "2px 6px",
    borderRadius: "var(--admt-radius-fine)",
    marginBottom: "6px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  commandCardDesc: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground3)",
    marginBottom: "8px",
    lineHeight: "1.4",
  },
  commandCardFooter: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    marginTop: "auto",
  },
});

export interface CommandExecutePanelProps {
  onClose?: () => void;
  initialCommand?: string | null;
  onClearInitialCommand?: () => void;
}

export const CommandExecutePanel: React.FC<CommandExecutePanelProps> = ({
  onClose,
  initialCommand,
  onClearInitialCommand,
}) => {
  const styles = useStyles();
  const { t } = useTranslation();
  const { devices, selectedDevice, selectDevice } = useDeviceStore();
  const { deviceService } = useDeviceService();
  const { setStatusBarMessage } = useAppStore();

  const [isDeviceDropdownOpen, setIsDeviceDropdownOpen] = useState(false);
  const [command, setCommand] = useState("");
  const [output, setOutput] = useState("");
  const [isExecuting, setIsExecuting] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const [currentMatchIndex, setCurrentMatchIndex] = useState(0);

  // 按命令行模式分别保存历史（持久化，重启后仍可用 ↑ 调出）
  const [historyMap, setHistoryMap] = useState<CommandHistoryMap>(() => loadCommandHistory());

  // Quick commands modal & config
  const [isQuickCommandDialogOpen, setIsQuickCommandDialogOpen] = useState(false);
  const [quickCmdSearch, setQuickCmdSearch] = useState("");
  const [commandsConfig, setCommandsConfig] = useState<AdbCommandsConfig | null>(null);

  // Edit / Add command dialog
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingCommand, setEditingCommand] = useState<AdbCommand | null>(null);
  const [editingCategory, setEditingCategory] = useState<CommandCategory | null>(null);
  const [isAddingNewCommand, setIsAddingNewCommand] = useState(false);
  const [isAddingNewCategory, setIsAddingNewCategory] = useState(false);
  const [editForm, setEditForm] = useState({
    id: "",
    label: "",
    command: "",
    description: "",
  });
  const [categoryForm, setCategoryForm] = useState({
    id: "",
    name: "",
    description: "",
  });

  const [isCopiedOutput, setIsCopiedOutput] = useState(false);
  const outputScreenRef = useRef<HTMLDivElement>(null);
  const deviceDropdownRef = useRef<HTMLDivElement>(null);

  // 选中区域复制
  const [selectedText, setSelectedText] = useState("");
  const [isCopiedSelection, setIsCopiedSelection] = useState(false);

  // Device mode & status helpers
  const isDeviceFastboot =
    selectedDevice?.mode === "fastboot" || selectedDevice?.mode === "fastbootd";

  const [terminalMode, setTerminalMode] = useState<"adb" | "fastboot" | "powershell" | "cmd">(() =>
    isDeviceFastboot ? "fastboot" : "adb"
  );

  // PowerShell / CMD 默认使用真实 PTY 会话；仅在 PTY 不可用时回退到一次性指令模式
  const [legacyShellMode, setLegacyShellMode] = useState(false);
  const [ptyInitialCommand, setPtyInitialCommand] = useState<string | null>(null);

  const isFastbootMode = terminalMode === "fastboot";
  const isPtyMode =
    (terminalMode === "powershell" || terminalMode === "cmd") && !legacyShellMode;
  const ptyTerminalRef = useRef<InteractiveTerminalHandle>(null);

  // Automatically adapt mode when device connects/switches mode (unless currently in SSH / PowerShell / CMD)
  useEffect(() => {
    if (selectedDevice?.mode === "fastboot" || selectedDevice?.mode === "fastbootd") {
      setTerminalMode((prev) => (prev === "powershell" || prev === "cmd" ? prev : "fastboot"));
    } else if (selectedDevice?.mode === "sys" || selectedDevice?.mode === "rec") {
      setTerminalMode((prev) => (prev === "powershell" || prev === "cmd" ? prev : "adb"));
    }
  }, [selectedDevice?.mode]);

  const getDeviceDisplayName = (device: DeviceInfo | null) => {
    if (!device) return t("command_panel.device_unknown", "未知设备");
    return device.properties?.model || device.serial;
  };

  const getDeviceModeLabel = (mode?: DeviceMode) => {
    switch (mode) {
      case "sys":
        return "系统模式";
      case "rec":
        return "Recovery";
      case "fastboot":
        return "Fastboot";
      case "fastbootd":
        return "Fastbootd";
      case "sideload":
        return "Sideload";
      case "edl":
        return "EDL";
      case "unauthorized":
        return "未授权";
      case "offline":
        return "离线";
      default:
        return "未知状态";
    }
  };

  const getDeviceStatusColor = (device?: DeviceInfo | null) => {
    if (!device || !device.connected) return "#9ca3af";
    switch (device.mode) {
      case "sys":
        return "#10b981"; // green
      case "rec":
        return "#f59e0b"; // amber
      case "fastboot":
      case "fastbootd":
        return "#8b5cf6"; // purple
      case "sideload":
        return "#06b6d4"; // cyan
      case "edl":
      case "unauthorized":
        return "#ef4444"; // red
      default:
        return "#6b7280";
    }
  };

  // Close device dropdown on outer click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        deviceDropdownRef.current &&
        !deviceDropdownRef.current.contains(e.target as Node)
      ) {
        setIsDeviceDropdownOpen(false);
      }
    };
    if (isDeviceDropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isDeviceDropdownOpen]);

  // Load config & watch changes
  useEffect(() => {
    let stopWatching: (() => void) | undefined;

    const loadConfig = async () => {
      try {
        let conf;
        if (terminalMode === "fastboot") {
          conf = await loadFastbootCommandsConfig();
          stopWatching = await watchFastbootConfigFile((newConf) => {
            setCommandsConfig(newConf);
          });
        } else if (terminalMode === "powershell") {
          conf = await loadPowerShellCommandsConfig();
        } else if (terminalMode === "cmd") {
          conf = await loadCmdCommandsConfig();
        } else {
          conf = await loadAdbCommandsConfig();
          stopWatching = await watchConfigFile((newConf) => {
            setCommandsConfig(newConf);
          });
        }
        setCommandsConfig(conf);
      } catch (err) {
        logService.error("加载命令配置失败:", 'CommandExecutePanel', err);
      }
    };

    loadConfig();

    return () => {
      if (stopWatching) stopWatching();
    };
  }, [terminalMode]);

  // Listen for AI assistant command triggers
  useEffect(() => {
    const setupListener = async () => {
      const unlisten = await listen<{ command: string }>(
        "execute-command-from-ai",
        (event) => {
          if (event.payload && event.payload.command) {
            let aiCmd = event.payload.command.trim();
            if (aiCmd.startsWith("adb ")) aiCmd = aiCmd.substring(4).trim();
            else if (aiCmd.startsWith("fastboot ")) aiCmd = aiCmd.substring(9).trim();
            aiCmd = aiCmd.replace(/^-s\s+(?:"[^"]*"|\S+)\s+/, "");
            executeCommand(aiCmd);
          }
        }
      );
      // 新建命令行窗口时，AI 注入的命令可能在监听器注册前写入待执行队列
      try {
        const pending = localStorage.getItem("admt-pending-command-line-command");
        if (pending) {
          localStorage.removeItem("admt-pending-command-line-command");
          let aiCmd = pending.trim();
          if (aiCmd.startsWith("adb ")) aiCmd = aiCmd.substring(4).trim();
          else if (aiCmd.startsWith("fastboot ")) aiCmd = aiCmd.substring(9).trim();
          aiCmd = aiCmd.replace(/^-s\s+(?:"[^"]*"|\S+)\s*/, "");
          if (aiCmd) executeCommand(aiCmd);
        }
      } catch {
        // localStorage 不可用时忽略
      }
      return unlisten;
    };

    let disposed = false;
    let unlistenFn: (() => void) | undefined;
    setupListener().then((fn) => {
      if (disposed) { fn(); return; }
      unlistenFn = fn;
    }).catch((error) => { logService.error("未处理的异步操作失败", "CommandExecutePanel", error instanceof Error ? error : { error: String(error) }); });

    return () => {
      disposed = true;
      if (unlistenFn) unlistenFn();
    };
  }, [selectedDevice]);

  // Sync selected device automatically if list changes
  useEffect(() => {
    if (devices.length === 0 && selectedDevice) {
      selectDevice(null);
    } else if (devices.length > 0 && !selectedDevice) {
      selectDevice(devices[0]);
    }
  }, [devices, selectedDevice, selectDevice]);

  // Auto scroll output screen to bottom
  useEffect(() => {
    if (outputScreenRef.current) {
      outputScreenRef.current.scrollTop = outputScreenRef.current.scrollHeight;
    }
  }, [output]);

  // Search match calculations
  const searchMatches = useMemo(() => {
    if (!searchTerm.trim() || !output) return [];
    const regex = new RegExp(
      searchTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "gi"
    );
    const matches: Array<{ index: number; text: string; length: number }> = [];
    let match;
    while ((match = regex.exec(output)) !== null) {
      matches.push({
        index: match.index,
        text: match[0],
        length: match[0].length,
      });
    }
    return matches;
  }, [output, searchTerm]);

  // 将输出按匹配位置切分为片段，用于高亮渲染；无搜索词时返回 null（走纯文本渲染）
  const outputSegments = useMemo(() => {
    if (!searchTerm.trim() || searchMatches.length === 0 || !output) return null;
    const segments: Array<{ text: string; matchIndex: number | null }> = [];
    let cursor = 0;
    searchMatches.forEach((m, i) => {
      if (m.index > cursor) {
        segments.push({ text: output.slice(cursor, m.index), matchIndex: null });
      }
      segments.push({ text: output.slice(m.index, m.index + m.length), matchIndex: i });
      cursor = m.index + m.length;
    });
    if (cursor < output.length) {
      segments.push({ text: output.slice(cursor), matchIndex: null });
    }
    return segments;
  }, [output, searchTerm, searchMatches]);

  // 滚动到指定序号的匹配项
  const scrollToMatch = useCallback((idx: number) => {
    const el = outputScreenRef.current?.querySelector<HTMLElement>(`[data-match="${idx}"]`);
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, []);

  // 搜索词变化时重置并定位到第一个匹配
  useEffect(() => {
    if (searchTerm.trim() && searchMatches.length > 0) {
      setCurrentMatchIndex(0);
      requestAnimationFrame(() => scrollToMatch(0));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTerm]);

  // 搜索框键盘导航：Enter 下一个匹配，Shift+Enter 上一个
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && searchMatches.length > 0) {
      e.preventDefault();
      const dir = e.shiftKey ? -1 : 1;
      const next = (currentMatchIndex + dir + searchMatches.length) % searchMatches.length;
      setCurrentMatchIndex(next);
      scrollToMatch(next);
    } else if (e.key === "Escape") {
      setShowSearch(false);
      setSearchTerm("");
    }
  };

  // 在输出区内选中文本后显示浮动复制按钮
  const handleOutputMouseUp = useCallback(() => {
    const sel = window.getSelection();
    const text = sel?.toString() ?? "";
    if (
      text &&
      outputScreenRef.current &&
      sel?.anchorNode &&
      outputScreenRef.current.contains(sel.anchorNode)
    ) {
      setSelectedText(text);
      setIsCopiedSelection(false);
    } else {
      setSelectedText("");
    }
  }, []);

  // 复制选中的输出内容
  const handleCopySelection = useCallback(async () => {
    if (!selectedText) return;
    try {
      await navigator.clipboard.writeText(selectedText);
      setIsCopiedSelection(true);
      setTimeout(() => {
        setIsCopiedSelection(false);
        setSelectedText("");
        window.getSelection()?.removeAllRanges();
      }, 1200);
    } catch (e) {
      logService.error("复制选中内容失败:", 'CommandExecutePanel', e);
    }
  }, [selectedText]);

  // 联想词库：当前模式的快捷命令库 + 该模式的历史
  const libraryCommands = useMemo(
    () => flattenCommands(commandsConfig?.categories ?? []).map((item) => item.command),
    [commandsConfig]
  );
  const currentHistory = historyMap[terminalMode] ?? [];

  // Filtered quick commands
  const filteredCategories = useMemo(() => {
    if (!commandsConfig) return [];
    return filterCommandsBySearchTerm(commandsConfig.categories, quickCmdSearch);
  }, [commandsConfig, quickCmdSearch]);

  // Execute Command
  const executeCommand = async (cmdToRun?: string) => {
    let rawCmd = (cmdToRun !== undefined ? cmdToRun : command).trim();

    if (!rawCmd) {
      setStatusBarMessage({
        type: "error",
        message: t("command_panel.command_empty", "命令不能为空"),
      });
      return;
    }

    // 自动剥离命令头部的 adb / fastboot / powershell / cmd 前缀，并自适应匹配对应模式
    let effectiveMode = terminalMode;
    const prefixMatch = rawCmd.match(/^(adb|fastboot|powershell|cmd)(?:\s+|$)/i);
    if (prefixMatch) {
      const prefix = prefixMatch[1].toLowerCase() as "adb" | "fastboot" | "powershell" | "cmd";
      rawCmd = rawCmd.replace(/^(?:adb|fastboot|powershell|cmd)(?:\s*)/i, "").trim();
      effectiveMode = prefix;
      if (terminalMode !== prefix) {
        setTerminalMode(prefix);
      }
    }

    // 会话型命令统一转到本地交互终端，避免被当成 ADB 指令执行
    if (
      /^(?:ssh|sftp|telnet|ftp|plink)(?:\.exe)?\s/i.test(rawCmd) &&
      effectiveMode !== "powershell" &&
      effectiveMode !== "cmd"
    ) {
      effectiveMode = "powershell";
      setTerminalMode("powershell");
    }

    // 若剥离前缀后为空，提供默认帮助参数
    if (!rawCmd) {
      if (effectiveMode === "powershell") {
        rawCmd = "$PSVersionTable.PSVersion";
      } else if (effectiveMode === "cmd") {
        rawCmd = "ver";
      } else {
        rawCmd = "help";
      }
    }

    // 保存用户输入，按实际执行的模式归入对应历史
    const historyItem = cmdToRun !== undefined ? cmdToRun.trim() : command.trim();
    setHistoryMap((prev) => pushCommandHistory(prev, effectiveMode, historyItem));
    setCommand("");
    setIsExecuting(true);

    // PowerShell / CMD 已是常驻 PTY 会话：快捷命令库与 AI 注入的命令直接送入会话，
    // 不再走一次性管道，也不会转交独立系统窗口。
    if ((effectiveMode === "powershell" || effectiveMode === "cmd") && !legacyShellMode) {
      setIsExecuting(false);
      setPtyInitialCommand(rawCmd);
      return;
    }

    const time = new Date().toLocaleTimeString("zh-CN", { hour12: false });
    const parts = rawCmd.split(/\s+/).filter(Boolean);
    const commandName = parts[0] || "";
    const args = parts.slice(1);

    const isGlobalAdb =
      !selectedDevice ||
      ["devices", "connect", "disconnect", "kill-server", "start-server", "version", "help", "pair", "mdns", "server"].includes(
        commandName.toLowerCase()
      );
    const isGlobalFastboot =
      !selectedDevice ||
      ["devices", "help", "version"].includes(commandName.toLowerCase());

    let promptHeader = "";
    if (effectiveMode === "powershell") {
      promptHeader = `\n[${time}] PS> ${rawCmd}\n`;
    } else if (effectiveMode === "cmd") {
      promptHeader = `\n[${time}] C:\\> ${rawCmd}\n`;
    } else if (effectiveMode === "fastboot") {
      const serialPart = !isGlobalFastboot && selectedDevice ? ` -s ${selectedDevice.serial}` : "";
      promptHeader = `\n[${time}] $ fastboot${serialPart} ${rawCmd}\n`;
    } else {
      const serialPart = !isGlobalAdb && selectedDevice ? ` -s ${selectedDevice.serial}` : "";
      promptHeader = `\n[${time}] $ adb${serialPart} ${rawCmd}\n`;
    }

    // 会话型命令（ssh / sftp / telnet 等）可能需要 yes/no 或密码输入，
    // 后端会转交独立终端窗口。此处先给出即时说明，避免等待期间输出区一片空白。
    const isHostShell = effectiveMode === "powershell" || effectiveMode === "cmd";
    const isSessionCommand = /^(?:ssh|sftp|telnet|ftp|plink)(?:\.exe)?\s/i.test(rawCmd.trim());
    const sessionHint =
      isHostShell && isSessionCommand
        ? "[提示] 兼容模式无法承载交互输入，请切换到交互终端执行。\n"
        : "";

    setOutput((prev) => prev + promptHeader + sessionHint);

    try {
      let result: { success: boolean; output?: string; error?: string };
      if (effectiveMode === "powershell" || effectiveMode === "cmd") {
        result = await invoke<{ success: boolean; output: string; error?: string; exit_code?: number }>(
          "execute_host_command",
          { command: rawCmd, shell: effectiveMode, interactive: !isSessionCommand }
        );
      } else if (effectiveMode === "fastboot") {
        const targetSerial = isGlobalFastboot ? "" : selectedDevice?.serial || "";
        result = await deviceService.executeFastbootCommand(
          targetSerial,
          commandName,
          args,
          30
        );
      } else {
        if (isGlobalAdb) {
          result = await deviceService.executeAdbCommandDirect(
            commandName,
            args,
            30
          );
        } else {
          result = await deviceService.executeAdbCommand(
            selectedDevice!.serial,
            commandName,
            args,
            30
          );
        }
      }

      if (result.success) {
        setOutput((prev) => prev + (result.output ? result.output.trim() + "\n" : "[执行成功，无返回内容]\n"));
        setStatusBarMessage({
          type: "success",
          message: `已执行: ${rawCmd}`,
        });
      } else {
        const errorText = result.error || "命令执行失败";
        setOutput((prev) => prev + `[ERROR] ${errorText}\n`);
        setStatusBarMessage({
          type: "error",
          message: errorText,
        });
      }
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      setOutput((prev) => prev + `[ERROR] ${errorMsg}\n`);
      setStatusBarMessage({
        type: "error",
        message: errorMsg,
      });
    } finally {
      setIsExecuting(false);
    }
  };

  // Handle initialCommand passed from modal
  useEffect(() => {
    if (initialCommand && initialCommand.trim()) {
      let aiCmd = initialCommand.trim();
      if (aiCmd.startsWith("adb ")) aiCmd = aiCmd.substring(4).trim();
      else if (aiCmd.startsWith("fastboot ")) aiCmd = aiCmd.substring(9).trim();
      else if (aiCmd.startsWith("powershell ")) {
        setTerminalMode("powershell");
        aiCmd = aiCmd.substring(11).trim();
      } else if (aiCmd.startsWith("cmd ")) {
        setTerminalMode("cmd");
        aiCmd = aiCmd.substring(4).trim();
      }
      aiCmd = aiCmd.replace(/^-s\s+(?:"[^"]*"|\S+)\s+/, "");
      executeCommand(aiCmd);
      onClearInitialCommand?.();
    }
  }, [initialCommand, onClearInitialCommand]);

  // Copy output
  const handleCopyOutput = useCallback(async () => {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setIsCopiedOutput(true);
      setTimeout(() => setIsCopiedOutput(false), 2000);
    } catch (e) {
      logService.error("复制输出失败:", 'CommandExecutePanel', e);
    }
  }, [output]);

  // Clear output
  const handleClearOutput = useCallback(() => {
    setOutput("");
  }, []);

  // Quick Command Action Handlers
  const handleRunQuickCommand = (cmd: AdbCommand) => {
    setIsQuickCommandDialogOpen(false);
    executeCommand(cmd.command);
  };

  const handleEditQuickCommand = (cmd: AdbCommand, cat: CommandCategory) => {
    setEditingCommand(cmd);
    setEditingCategory(cat);
    setEditForm({
      id: cmd.id,
      label: cmd.label,
      command: cmd.command,
      description: cmd.description || "",
    });
    setIsAddingNewCommand(false);
    setIsAddingNewCategory(false);
    setIsEditDialogOpen(true);
  };

  const handleOpenAddCommand = (cat: CommandCategory) => {
    setEditingCategory(cat);
    setEditForm({
      id: `cmd_${Date.now()}`,
      label: "",
      command: "",
      description: "",
    });
    setIsAddingNewCommand(true);
    setIsAddingNewCategory(false);
    setIsEditDialogOpen(true);
  };

  const handleOpenAddCategory = () => {
    setCategoryForm({
      id: `cat_${Date.now()}`,
      name: "",
      description: "",
    });
    setIsAddingNewCategory(true);
    setIsAddingNewCommand(false);
    setIsEditDialogOpen(true);
  };

  const getSaveCommandsConfigFn = () => {
    if (terminalMode === "fastboot") return saveFastbootCommandsConfig;
    if (terminalMode === "powershell") return savePowerShellCommandsConfig;
    if (terminalMode === "cmd") return saveCmdCommandsConfig;
    return saveAdbCommandsConfig;
  };

  const handleSaveCommandOrCategory = async () => {
    if (!commandsConfig) return;

    try {
      const updatedConfig = { ...commandsConfig };

      if (isAddingNewCategory) {
        const newCat: CommandCategory = {
          id: categoryForm.id || `cat_${Date.now()}`,
          name: categoryForm.name,
          description: categoryForm.description,
          commands: [],
        };
        updatedConfig.categories.push(newCat);
      } else if (isAddingNewCommand && editingCategory) {
        const catIdx = updatedConfig.categories.findIndex((c) => c.id === editingCategory.id);
        if (catIdx !== -1) {
          updatedConfig.categories[catIdx].commands.push({
            id: editForm.id || `cmd_${Date.now()}`,
            label: editForm.label,
            command: editForm.command,
            description: editForm.description,
          });
        }
      } else if (editingCommand && editingCategory) {
        const catIdx = updatedConfig.categories.findIndex((c) => c.id === editingCategory.id);
        if (catIdx !== -1) {
          const cmdIdx = updatedConfig.categories[catIdx].commands.findIndex((c) => c.id === editingCommand.id);
          if (cmdIdx !== -1) {
            updatedConfig.categories[catIdx].commands[cmdIdx] = {
              ...updatedConfig.categories[catIdx].commands[cmdIdx],
              ...editForm,
            };
          }
        }
      }

      const saveFn = getSaveCommandsConfigFn();
      const success = await saveFn(updatedConfig);

      if (success) {
        setCommandsConfig(updatedConfig);
        setIsEditDialogOpen(false);
        setStatusBarMessage({
          type: "success",
          message: "配置已保存",
        });
      }
    } catch (err) {
      logService.error("保存命令配置失败:", 'CommandExecutePanel', err);
    }
  };

  const handleDeleteQuickCommand = async (cmd: AdbCommand, cat: CommandCategory) => {
    if (!commandsConfig) return;
    if (!(await confirm({ message: `确定要删除快捷命令 "${cmd.label}" 吗？`, danger: true }))) return;

    try {
      const updatedConfig = { ...commandsConfig };
      const catIdx = updatedConfig.categories.findIndex((c) => c.id === cat.id);
      if (catIdx !== -1) {
        updatedConfig.categories[catIdx].commands = updatedConfig.categories[catIdx].commands.filter(
          (c) => c.id !== cmd.id
        );
        const saveFn = getSaveCommandsConfigFn();
        await saveFn(updatedConfig);
        setCommandsConfig(updatedConfig);
      }
    } catch (err) {
      logService.error("删除命令失败:", 'CommandExecutePanel', err);
    }
  };

  const handleDeleteCategory = async (cat: CommandCategory) => {
    if (!commandsConfig) return;
    if (cat.commands.length > 0) {
      setStatusBarMessage({
        type: "warning",
        message: "请先删除该分类下的所有命令",
      });
      return;
    }
    if (!(await confirm({ message: `确定要删除分类 "${cat.name}" 吗？`, danger: true }))) return;

    try {
      const updatedConfig = { ...commandsConfig };
      updatedConfig.categories = updatedConfig.categories.filter((c) => c.id !== cat.id);
      const saveFn = getSaveCommandsConfigFn();
      await saveFn(updatedConfig);
      setCommandsConfig(updatedConfig);
    } catch (err) {
      logService.error("删除分类失败:", 'CommandExecutePanel', err);
    }
  };

  return (
    <div className={mergeClasses(styles.container, "admt-window-flat")}>
      {/* 顶部控制与设备栏 */}
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          <Text className={styles.title}>{t("main.command_line", "命令行工具")}</Text>

          {/* 设备选择器 */}
          <div className={styles.deviceSelectorWrapper} ref={deviceDropdownRef}>
            <div
              className={styles.deviceSelectorBtn}
              onClick={() => {
                if (terminalMode !== "powershell" && terminalMode !== "cmd") {
                  setIsDeviceDropdownOpen(!isDeviceDropdownOpen);
                }
              }}
              style={{
                cursor: (terminalMode === "powershell" || terminalMode === "cmd") ? "default" : "pointer",
              }}
              title={
                (terminalMode === "powershell" || terminalMode === "cmd")
                  ? "当前处于本地系统终端模式，直接在电脑本机运行命令"
                  : "点击切换目标 Android 设备"
              }
            >
              <span
                className={styles.statusDot}
                style={{
                  backgroundColor:
                    (terminalMode === "powershell" || terminalMode === "cmd")
                      ? "#0284c7"
                      : getDeviceStatusColor(selectedDevice),
                }}
              />
              <span>
                {(terminalMode === "powershell" || terminalMode === "cmd")
                  ? "本地主机 (Windows 宿主环境)"
                  : selectedDevice
                  ? `${getDeviceDisplayName(selectedDevice)} (${selectedDevice.serial})`
                  : "未连接设备"}
              </span>
              {(terminalMode !== "powershell" && terminalMode !== "cmd") && <ChevronDown16Regular />}
            </div>

            {isDeviceDropdownOpen && (
              <div className={styles.deviceDropdownMenu}>
                {devices.length === 0 ? (
                  <div className={styles.deviceDropdownItem} style={{ color: "var(--colorNeutralForeground3)" }}>
                    未发现可用设备
                  </div>
                ) : (
                  devices.map((d) => (
                    <div
                      key={d.serial}
                      className={mergeClasses(
                        styles.deviceDropdownItem,
                        selectedDevice?.serial === d.serial && styles.deviceDropdownItemSelected
                      )}
                      onClick={() => {
                        selectDevice(d);
                        setIsDeviceDropdownOpen(false);
                      }}
                    >
                      <span
                        className={styles.statusDot}
                        style={{ backgroundColor: getDeviceStatusColor(d) }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div>{getDeviceDisplayName(d)}</div>
                        <div style={{ fontSize: "11px", color: "var(--colorNeutralForeground3)" }}>
                          {d.serial} · {getDeviceModeLabel(d.mode)}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* 模式切换器 */}
          <div className={styles.modeSwitcher}>
            <div
              className={mergeClasses(
                styles.modeTab,
                terminalMode === "adb" && styles.modeTabActiveAdb
              )}
              onClick={() => setTerminalMode("adb")}
              title="Android 调试桥命令行"
            >
              ADB
            </div>
            <div
              className={mergeClasses(
                styles.modeTab,
                terminalMode === "fastboot" && styles.modeTabActiveFastboot
              )}
              onClick={() => setTerminalMode("fastboot")}
              title="Fastboot 刷机与引导命令行"
            >
              FASTBOOT
            </div>
            <div
              className={mergeClasses(
                styles.modeTab,
                terminalMode === "powershell" && styles.modeTabActivePs
              )}
              onClick={() => setTerminalMode("powershell")}
              title="Windows 本机 PowerShell 终端"
            >
              POWERSHELL
            </div>
            <div
              className={mergeClasses(
                styles.modeTab,
                terminalMode === "cmd" && styles.modeTabActiveCmd
              )}
              onClick={() => setTerminalMode("cmd")}
              title="Windows 本机命令提示符 (CMD)"
            >
              CMD
            </div>

          </div>
        </div>

        {/* 顶部快捷操作 */}
        <div className={styles.headerRight}>
          {(terminalMode === "powershell" || terminalMode === "cmd") && (
            <Tooltip
              content={legacyShellMode ? "切换到内置交互终端" : "切换到一次性指令模式"}
              relationship="label"
            >
              <Button
                appearance="subtle"
                icon={<WindowConsole20Regular />}
                className={mergeClasses(
                  styles.actionBtn,
                  !legacyShellMode && styles.actionBtnActive
                )}
                onClick={() => setLegacyShellMode(!legacyShellMode)}
              >
                {legacyShellMode ? "交互终端" : "兼容模式"}
              </Button>
            </Tooltip>
          )}

          <Tooltip content="快捷命令库" relationship="label">
            <Button
              appearance="subtle"
              icon={<Apps20Regular />}
              className={styles.actionBtn}
              onClick={() => setIsQuickCommandDialogOpen(true)}
            >
              快捷命令
            </Button>
          </Tooltip>

          {/* 交互模式下，查找 / 复制直接转交给内置终端 */}
          <Tooltip
            content={isPtyMode ? "在终端中查找" : showSearch ? "收起搜索" : "在输出中搜索"}
            relationship="label"
          >
            <Button
              appearance="subtle"
              icon={<Search20Regular />}
              className={mergeClasses(
                styles.actionBtn,
                !isPtyMode && showSearch && styles.actionBtnActive
              )}
              onClick={() =>
                isPtyMode ? ptyTerminalRef.current?.toggleSearch() : setShowSearch(!showSearch)
              }
            />
          </Tooltip>

          <Tooltip
            content={
              isPtyMode
                ? "复制输出内容"
                : isCopiedOutput
                  ? "已复制输出内容"
                  : "复制全部输出"
            }
            relationship="label"
          >
            <Button
              appearance="subtle"
              icon={
                !isPtyMode && isCopiedOutput ? (
                  <Checkmark20Regular style={{ color: "var(--colorStatusSuccessForeground1)" }} />
                ) : (
                  <Copy20Regular />
                )
              }
              className={styles.actionBtn}
              onClick={() =>
                isPtyMode ? ptyTerminalRef.current?.copy() : handleCopyOutput()
              }
              disabled={!isPtyMode && !output}
            />
          </Tooltip>

          {!isPtyMode && (
            <Tooltip content="清空终端屏幕" relationship="label">
              <Button
                appearance="subtle"
                icon={<Delete20Regular />}
                className={styles.actionBtn}
                onClick={handleClearOutput}
                disabled={!output}
              />
            </Tooltip>
          )}

          {onClose && (
            <Tooltip content="关闭终端" relationship="label">
              <Button
                appearance="subtle"
                icon={<Dismiss20Regular />}
                className={styles.actionBtn}
                onClick={onClose}
              />
            </Tooltip>
          )}
        </div>
      </div>

      {/* 终端主体卡片 */}
      <div className={styles.terminalCard}>
        {isPtyMode ? (
          <InteractiveTerminal
            ref={ptyTerminalRef}
            shell={terminalMode === "cmd" ? "cmd" : "powershell"}
            mode={terminalMode === "cmd" ? "cmd" : "powershell"}
            history={currentHistory}
            libraryCommands={libraryCommands}
            onCommandExecuted={(value) =>
              setHistoryMap((prev) => pushCommandHistory(prev, terminalMode, value))
            }
            initialCommand={ptyInitialCommand}
            onInitialCommandSent={() => setPtyInitialCommand(null)}
            onFallback={() => setLegacyShellMode(true)}
          />
        ) : (
        <>
        {/* 搜索工具条（按需展开） */}
        {showSearch && (
          <div className={styles.searchToolbar}>
            <Input
              placeholder="搜索终端输出内容..."
              value={searchTerm}
              onChange={(_, data) => setSearchTerm(data.value)}
              onKeyDown={handleSearchKeyDown}
              contentBefore={<Search20Regular />}
              contentAfter={
                searchTerm ? (
                  <Button
                    appearance="transparent"
                    size="small"
                    icon={<Dismiss20Regular />}
                    onClick={() => setSearchTerm("")}
                    style={{ minWidth: "20px", padding: 0 }}
                  />
                ) : undefined
              }
              className={styles.searchInput}
            />

            {searchTerm && (
              <span className={styles.searchMatchesText}>
                {searchMatches.length > 0
                  ? `${currentMatchIndex + 1} / ${searchMatches.length} 项匹配（Enter 下一个，Shift+Enter 上一个）`
                  : "无匹配项"}
              </span>
            )}
          </div>
        )}

        {/* 终端日志流展示（外层承载选中复制浮动按钮） */}
        <div className={styles.terminalScreenWrapper}>
          <div
            className={styles.terminalScreen}
            ref={outputScreenRef}
            onMouseUp={handleOutputMouseUp}
          >
            {!output ? (
              <div className={styles.terminalIntro}>
                <span className={styles.terminalIntroTitle}>ADMT Terminal Console</span>
                <span>
                  • 当前目标: {terminalMode === "powershell" || terminalMode === "cmd" ? "本地主机 (Windows 宿主环境)" : selectedDevice ? `${getDeviceDisplayName(selectedDevice)} (${selectedDevice.serial})` : "全局执行模式 (未指定单设备)"}
                </span>
                <span>
                  • 运行模式: {terminalMode === "powershell" ? "Windows PowerShell 宿主环境" : terminalMode === "cmd" ? "Windows 命令提示符 (CMD)" : terminalMode === "fastboot" ? "Fastboot Protocol" : "Android Debug Bridge (ADB)"}
                </span>
                <span>• 命令输入: 支持直接输入命令或携带 adb / fastboot / powershell / cmd 前缀（系统将自动识别并去除前缀）</span>
                <span>• 快捷键支持: 按 [Enter] 立即执行命令，按 [↑ / ↓] 键快速切换历史命令</span>
              </div>
            ) : outputSegments ? (
              outputSegments.map((seg, i) =>
                seg.matchIndex === null ? (
                  <span key={i}>{seg.text}</span>
                ) : (
                  <mark
                    key={i}
                    data-match={seg.matchIndex}
                    className={
                      seg.matchIndex === currentMatchIndex
                        ? styles.searchMarkActive
                        : styles.searchMark
                    }
                  >
                    {seg.text}
                  </mark>
                )
              )
            ) : (
              output
            )}
          </div>

          {selectedText && (
            <button
              className={styles.copySelectionBtn}
              onClick={handleCopySelection}
              title="复制选中内容"
            >
              {isCopiedSelection ? <Checkmark20Regular /> : <Copy20Regular />}
              {isCopiedSelection ? "已复制" : "复制"}
            </button>
          )}
        </div>

        {/* 底部命令行输入栏 */}
        <div className={styles.promptBar}>
          <div className={styles.promptPrefix}>
            <span>{terminalMode === "powershell" ? "PS>" : terminalMode === "cmd" ? "C:\\>" : "$"}</span>
            <span className={styles.promptPrefixTarget}>
              {terminalMode}
            </span>
          </div>

          <CommandInput
            mode={terminalMode}
            value={command}
            onChange={setCommand}
            onSubmit={(value) => void executeCommand(value)}
            history={currentHistory}
            libraryCommands={libraryCommands}
            placeholder={
              terminalMode === "powershell"
                ? "输入 PowerShell 命令 (Tab 补齐 · ↑ 历史，如 Get-Process, ipconfig)..."
                : terminalMode === "cmd"
                ? "输入 CMD 命令 (Tab 补齐 · ↑ 历史，如 ping, ipconfig, tasklist)..."
                : terminalMode === "fastboot"
                ? "输入 Fastboot 命令 (Tab 补齐 · ↑ 历史，如 devices, oem unlock)..."
                : "输入 ADB 命令 (Tab 补齐 · ↑ 历史，如 devices, shell getprop)..."
            }
            disabled={isExecuting}
          />

          <Button
            appearance="primary"
            icon={<Play20Regular />}
            onClick={() => executeCommand()}
            disabled={isExecuting || !command.trim()}
            className={styles.runButton}
          >
            {isExecuting ? "执行中..." : "执行"}
          </Button>
        </div>
        </>
        )}
      </div>

      {/* 快捷命令对话框 */}
      <Dialog
        open={isQuickCommandDialogOpen}
        onOpenChange={(_, data) => setIsQuickCommandDialogOpen(data.open)}
        modalType="modal"
      >
        <DialogSurface style={{ width: "880px", maxWidth: "90vw", borderRadius: "var(--admt-radius-card)" }}>
          <DialogBody>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
              <DialogTitle>
                快捷命令库 ({terminalMode.toUpperCase()})
              </DialogTitle>
            </div>

            <DialogContent className={styles.dialogBody}>
              {/* 搜索与添加分类 */}
              <div style={{ display: "flex", gap: "8px", marginBottom: "16px", alignItems: "center" }}>
                <Input
                  placeholder="搜索快捷命令名称、指令或描述..."
                  value={quickCmdSearch}
                  onChange={(_, data) => setQuickCmdSearch(data.value)}
                  contentBefore={<Search20Regular />}
                  style={{ flex: 1 }}
                />
                <Button appearance="primary" icon={<Add20Regular />} onClick={handleOpenAddCategory}>
                  添加分类
                </Button>
              </div>

              {filteredCategories.map((category) => (
                <div key={category.id} className={styles.categorySection}>
                  <div className={styles.categoryHeader}>
                    <span className={styles.categoryTitle}>{category.name}</span>
                    <div style={{ display: "flex", gap: "4px" }}>
                      <Button
                        appearance="subtle"
                        size="small"
                        icon={<Add20Regular />}
                        onClick={() => handleOpenAddCommand(category)}
                      >
                        添加命令
                      </Button>
                      <Button
                        appearance="subtle"
                        size="small"
                        icon={<Delete20Regular />}
                        onClick={() => handleDeleteCategory(category)}
                        disabled={category.commands.length > 0}
                        title={category.commands.length > 0 ? "请先删除分类下的命令" : "删除分类"}
                      />
                    </div>
                  </div>

                  <div className={styles.commandGrid}>
                    {category.commands.map((cmd) => (
                      <div key={cmd.id} className={styles.commandCard}>
                        <div className={styles.commandCardLabel} title={cmd.label}>
                          {cmd.label}
                        </div>
                        <div className={styles.commandCardCode} title={cmd.command}>
                          {cmd.command}
                        </div>
                        {cmd.description && (
                          <div className={styles.commandCardDesc} title={cmd.description}>
                            {cmd.description}
                          </div>
                        )}

                        <div className={styles.commandCardFooter}>
                          <Button
                            appearance="primary"
                            size="small"
                            icon={<Play20Regular />}
                            onClick={() => handleRunQuickCommand(cmd)}
                            style={{ flex: 1 }}
                          >
                            运行
                          </Button>
                          <Button
                            appearance="subtle"
                            size="small"
                            icon={<Edit20Regular />}
                            onClick={() => handleEditQuickCommand(cmd, category)}
                          />
                          <Button
                            appearance="subtle"
                            size="small"
                            icon={<Delete20Regular />}
                            onClick={() => handleDeleteQuickCommand(cmd, category)}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {filteredCategories.length === 0 && (
                <div style={{ textAlign: "center", padding: "40px", color: "var(--colorNeutralForeground3)" }}>
                  没有找到匹配的快捷命令
                </div>
              )}
            </DialogContent>

            <DialogActions>
              <Button appearance="subtle" onClick={() => setIsQuickCommandDialogOpen(false)}>
                关闭
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* 新增/编辑命令或分类对话框 */}
      <Dialog
        open={isEditDialogOpen}
        onOpenChange={(_, data) => {
          if (!data.open) setIsEditDialogOpen(false);
        }}
        modalType="modal"
      >
        <DialogSurface style={{ borderRadius: "var(--admt-radius-card)" }}>
          <DialogBody>
            <DialogTitle>
              {isAddingNewCategory
                ? "添加新分类"
                : isAddingNewCommand
                ? "添加新快捷命令"
                : "编辑快捷命令"}
            </DialogTitle>

            <DialogContent className={styles.dialogBody}>
              {isAddingNewCategory ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  <Field label="分类名称:">
                    <Input
                      value={categoryForm.name}
                      onChange={(_, data) => setCategoryForm({ ...categoryForm, name: data.value })}
                      placeholder="如: 系统调试、分区操作"
                    />
                  </Field>
                  <Field label="分类描述 (可选):">
                    <Input
                      value={categoryForm.description}
                      onChange={(_, data) => setCategoryForm({ ...categoryForm, description: data.value })}
                      placeholder="简短说明分类用途"
                    />
                  </Field>
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  <Field label="命令名称:">
                    <Input
                      value={editForm.label}
                      onChange={(_, data) => setEditForm({ ...editForm, label: data.value })}
                      placeholder="如: 获取设备型号"
                    />
                  </Field>
                  <Field label="执行指令 (无需带 adb / fastboot 前缀):">
                    <Input
                      value={editForm.command}
                      onChange={(_, data) => setEditForm({ ...editForm, command: data.value })}
                      placeholder="如: shell getprop ro.product.model"
                    />
                  </Field>
                  <Field label="功能描述 (可选):">
                    <Input
                      value={editForm.description}
                      onChange={(_, data) => setEditForm({ ...editForm, description: data.value })}
                      placeholder="简要说明指令的作用"
                    />
                  </Field>
                </div>
              )}
            </DialogContent>

            <DialogActions>
              <Button appearance="subtle" onClick={() => setIsEditDialogOpen(false)}>
                取消
              </Button>
              <Button
                appearance="primary"
                icon={<Save20Regular />}
                onClick={handleSaveCommandOrCategory}
                disabled={
                  isAddingNewCategory
                    ? !categoryForm.name.trim()
                    : !editForm.label.trim() || !editForm.command.trim()
                }
              >
                保存
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
};

export default CommandExecutePanel;
