import React, { useState, useEffect, useMemo, useCallback } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import {
  makeStyles,
  shorthands,
  Text,
  Button,
  Input,
  Badge,
  Spinner,
  Dialog,
  DialogSurface,
  DialogTitle,
  DialogBody,
  DialogActions,
  Checkbox,
  Tooltip,
  Dropdown,
  Option,
} from "@fluentui/react-components";
import {Search24Regular, ArrowReset24Regular, BrainCircuit24Regular, ArrowDownload24Regular, Delete24Regular, Play24Regular, Flash24Regular, Copy24Regular, Checkmark24Regular, Power24Regular, Wrench24Regular, Box24Regular} from "@fluentui/react-icons";
import { DeviceInfo } from "../../types/device";
import {
  FastbootPartitionItem,
  PartitionImageInspection,
} from "../../types/fastbootPartition";
import { fastbootPartitionService } from "../../services/fastbootPartitionService";
import { deviceService } from "../../services/deviceService";
import { logService } from "../../services/logService";
import { AIImageInspectorModal } from "./AIImageInspectorModal";
import OperationLogDialog from "../Common/OperationLogDialog";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../stores/appStore";
import { verifySecurityAction } from "../Common/SecurityVerificationDialog";

const useStyles = makeStyles({
  container: {
    height: "100%",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
    overflow: "hidden",
  },
  guidanceContainer: {
    height: "100%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "24px",
    boxSizing: "border-box",
  },
  guidanceCard: {
    maxWidth: "540px",
    width: "100%",
    borderRadius: "var(--admt-radius-card)",
    backgroundColor: "var(--colorNeutralBackground2)",
    border: "1px solid var(--colorNeutralStroke2)",
    padding: "32px 28px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    textAlign: "center",
    gap: "18px",
  },
  guidanceIcon: {
    width: "60px",
    height: "60px",
    borderRadius: "var(--admt-radius-card)",
    backgroundColor: "var(--colorBrandBackground2)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "var(--colorBrandForeground1)",
  },
  deviceInfoBox: {
    width: "100%",
    padding: "12px 16px",
    borderRadius: "var(--admt-radius-panel)",
    backgroundColor: "var(--colorNeutralBackground1)",
    border: "1px solid var(--colorNeutralStroke2)",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    boxSizing: "border-box",
  },
  headerCard: {
    padding: "14px 18px",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: "12px 16px",
    flexShrink: 0,
    backgroundColor: "var(--colorNeutralBackground1)",
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
  },
  headerTitleBlock: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    minWidth: 0,
  },
  headerTitleRow: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexWrap: "wrap",
  },
  headerSubtitle: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground2)",
  },
  headerActions: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: "10px",
    flex: 1,
    minWidth: "280px",
  },
  headerSearch: {
    flex: 1,
    maxWidth: "360px",
  },
  mainLayout: {
    flex: 1,
    display: "grid",
    gridTemplateColumns: "minmax(0, 1.2fr) minmax(0, 1fr)",
    gap: "16px",
    minHeight: 0,
    overflow: "hidden",
  },
  leftPanel: {
    display: "flex",
    flexDirection: "column",
    gap: "14px",
    backgroundColor: "var(--colorNeutralBackground1)",
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    padding: "16px 18px",
    minHeight: 0,
    overflow: "hidden",
  },
  rightPanel: {
    display: "flex",
    flexDirection: "column",
    gap: "14px",
    backgroundColor: "var(--colorNeutralBackground1)",
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    padding: "16px 18px",
    minHeight: 0,
    overflowY: "auto",
  },
  categoryChips: {
    display: "flex",
    gap: "8px",
    overflowX: "auto",
    paddingBottom: "2px",
    flexShrink: 0,
  },
  categoryChip: {
    fontSize: "12px",
    lineHeight: "1",
    padding: "8px 14px",
    borderRadius: "var(--admt-radius-pill)",
    cursor: "pointer",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground2)",
    color: "var(--colorNeutralForeground2)",
    transition: "background-color 0.2s, color 0.2s",
    whiteSpace: "nowrap",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
      color: "var(--colorNeutralForeground1)",
    },
  },
  categoryChipActive: {
    backgroundColor: "var(--colorBrandBackground2)",
    color: "var(--colorBrandForeground1)",
    ...shorthands.borderColor("var(--colorBrandStroke2)"),
    fontWeight: 600,
  },
  selectionBar: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
    flexShrink: 0,
  },
  partitionListContainer: {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    paddingRight: "4px",
  },
  partitionRow: {
    display: "flex",
    alignItems: "center",
    gap: "14px",
    padding: "12px 14px",
    borderRadius: "var(--admt-radius-control)",
    backgroundColor: "var(--colorNeutralBackground2)",
    border: "1px solid var(--colorNeutralStroke2)",
    transition: "background-color 0.15s ease, border-color 0.15s ease",
    cursor: "pointer",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
      ...shorthands.borderColor("var(--colorBrandStroke2)"),
    },
  },
  partitionRowActive: {
    backgroundColor: "var(--colorBrandBackground2)",
    ...shorthands.borderColor("var(--colorBrandStroke1)"),
  },
  partitionMainInfo: {
    display: "flex",
    flexDirection: "column",
    gap: "3px",
    flex: 1,
    minWidth: 0,
  },
  partitionName: {
    fontSize: "14px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground1)",
  },
  partitionDesc: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground2)",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  partitionMeta: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    flexShrink: 0,
  },
  partitionSize: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground2)",
    fontVariantNumeric: "tabular-nums",
    minWidth: "72px",
    textAlign: "right",
    flexShrink: 0,
  },
  partitionActions: {
    display: "flex",
    alignItems: "center",
    gap: "2px",
    flexShrink: 0,
  },
  sectionCard: {
    backgroundColor: "var(--colorNeutralBackground2)",
    borderRadius: "var(--admt-radius-panel)",
    padding: "16px 18px",
    border: "1px solid var(--colorNeutralStroke2)",
    display: "flex",
    flexDirection: "column",
    gap: "14px",
    flexShrink: 0,
  },
  sectionHeader: {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: "12px",
  },
  sectionHeading: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    flexWrap: "wrap",
  },
  sectionTitle: {
    fontWeight: 600,
    fontSize: "14px",
    color: "var(--colorNeutralForeground1)",
  },
  sectionSubtitle: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground2)",
    marginTop: "2px",
  },
  sectionIcon: {
    color: "var(--colorBrandForeground1)",
    flexShrink: 0,
  },
  fieldLabel: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground2)",
    display: "block",
    marginBottom: "6px",
  },
  filePickRow: {
    display: "flex",
    gap: "8px",
    alignItems: "center",
  },
  actionGrid: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "10px",
  },
  optionStack: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  batchChipsContainer: {
    display: "flex",
    flexWrap: "wrap",
    gap: "8px",
    maxHeight: "140px",
    overflowY: "auto",
    padding: "8px 10px",
    backgroundColor: "var(--colorNeutralBackground1)",
    borderRadius: "var(--admt-radius-control)",
    border: "1px solid var(--colorNeutralStroke2)",
  },
  logSection: {
    flex: 1,
    minHeight: 0,
  },
  logBox: {
    flex: 1,
    minHeight: 0,
    fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, "Cascadia Code", monospace',
    fontSize: "12px",
    backgroundColor: "var(--colorNeutralBackground1)",
    borderRadius: "var(--admt-radius-control)",
    padding: "12px 14px",
    border: "1px solid var(--colorNeutralStroke2)",
    overflowY: "auto",
    whiteSpace: "pre-wrap",
    wordBreak: "break-all",
    lineHeight: "1.6",
    color: "var(--colorNeutralForeground2)",
  },
  listEmpty: {
    textAlign: "center",
    padding: "48px 16px",
    color: "var(--colorNeutralForeground3)",
    fontSize: "13px",
  },
});

interface FastbootPartitionManagerCardProps {
  device: DeviceInfo | null;
  onFastbootRequired?: () => void;
}

export const FastbootPartitionManagerCard: React.FC<
  FastbootPartitionManagerCardProps
> = ({ device, onFastbootRequired }) => {
  const styles = useStyles();
  const { t } = useTranslation();
  const { setStatusBarMessage, clearStatusBarMessage } = useAppStore();

  const [isLoading, setIsLoading] = useState(false);
  const [partitions, setPartitions] = useState<FastbootPartitionItem[]>([]);
  const [currentSlot, setCurrentSlot] = useState<string | undefined>(undefined);
  const [isAbDevice, setIsAbDevice] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  // 联动状态栏提示演示模式
  useEffect(() => {
    const isDisconnected = !device || !device.connected;
    if (isDisconnected) {
      setStatusBarMessage({
        type: "info",
        source: "fastboot-partition:demo",
        message: "当前为演示模式：未连接设备，显示预置标准核心分区表，连接设备并进入 Fastboot 即可执行底层操作。",
        duration: 0,
      });
    } else {
      clearStatusBarMessage("fastboot-partition:demo");
    }

    return () => {
      clearStatusBarMessage("fastboot-partition:demo");
    };
  }, [device?.connected, setStatusBarMessage, clearStatusBarMessage]);

  // 多选与当前激活分区
  const [selectedPartitionNames, setSelectedPartitionNames] = useState<Set<string>>(new Set());
  const [activePartition, setActivePartition] = useState<FastbootPartitionItem | null>(null);
  const [copiedPartitionName, setCopiedPartitionName] = useState<string | null>(null);
  const [isRebooting, setIsRebooting] = useState(false);

  // 待刷入镜像路径
  const [flashImagePath, setFlashImagePath] = useState<string>("");

  // 待解包/解析的镜像路径 (可自动关联提取的镜像或本地自选镜像)
  const [localInspectPath, setLocalInspectPath] = useState<string>("");
  const [isInspecting, setIsInspecting] = useState<boolean>(false);
  const [isUnpacking, setIsUnpacking] = useState<boolean>(false);
  const [inspectionResult, setInspectionResult] = useState<PartitionImageInspection | null>(null);
  const [showAIModal, setShowAIModal] = useState<boolean>(false);

  // 刷写选项
  const [targetSlot, setTargetSlot] = useState<string>("current");
  const [disableVerity, setDisableVerity] = useState<boolean>(false);
  const [disableVerification, setDisableVerification] = useState<boolean>(false);

  // 操作日志弹窗状态
  const [logDialogOpen, setLogDialogOpen] = useState(false);
  const [logDialogTitle, setLogDialogTitle] = useState("");

  // 执行状态与日志
  const [isExecuting, setIsExecuting] = useState<boolean>(false);
  const [executionLogs, setExecutionLogs] = useState<string>("");
  const [eraseDialogOpen, setEraseDialogOpen] = useState<boolean>(false);
  const [partitionToErase, setPartitionToErase] = useState<FastbootPartitionItem | null>(null);
  const [batchEraseDialogOpen, setBatchEraseDialogOpen] = useState<boolean>(false);

  // 检查设备连接与模式
  const isFastbootMode = device?.mode === "fastboot" || device?.mode === "fastbootd";
  const isAdbMode = device?.mode === "sys" || device?.mode === "rec";
  const deviceSerial = device?.serial || "";
  const deviceDisplayName =
    device?.properties?.marketName ||
    device?.properties?.model ||
    device?.properties?.productName ||
    device?.properties?.deviceName ||
    deviceSerial ||
    "未连接设备";

  // 操作拦截与提示状态
  const [fastbootPromptOpen, setFastbootPromptOpen] = useState(false);
  const [fastbootPromptAction, setFastbootPromptAction] = useState("");

  const checkFastbootOrPrompt = useCallback(
    (actionName: string): boolean => {
      if (!isFastbootMode) {
        setFastbootPromptAction(actionName);
        setFastbootPromptOpen(true);
        return false;
      }
      return true;
    },
    [isFastbootMode]
  );

  const appendLog = useCallback((msg: string) => {
    const time = new Date().toLocaleTimeString();
    setExecutionLogs((prev) => `${prev ? prev + "\n" : ""}[${time}] ${msg}`);
    // 同步写入日志查看器「刷写/固件」分类，便于回看与导出
    const level = /失败|错误|error|Error|Unable|denied/.test(msg) ? "error" : "info";
    logService.logStructured({
      level,
      category: "firmware",
      message: msg,
      source: "分区管理",
    });
  }, []);

  /** 打开操作日志弹窗（同线刷弹窗样式） */
  const openLogDialog = (title: string) => {
    setLogDialogTitle(title);
    setLogDialogOpen(true);
  };

  /** fetch 失败后的自动回退：必要时重启至系统，等待 ADB 上线后用 ADB+Root 提取 */
  const extractViaAdb = async (partition: string, savePath: string): Promise<boolean> => {
    if (!deviceSerial) {
      appendLog(" 未连接设备，无法使用 ADB 提取");
      return false;
    }

    if (!isAdbMode) {
      appendLog(" 设备不支持 fastboot fetch，自动重启至系统后改用 ADB+Root 提取（需已 Root）...");
      try {
        await invoke("reboot_device", { serial: deviceSerial, mode: "system" });
      } catch (e: any) {
        appendLog(` 重启至系统失败: ${e?.message || e}`);
        return false;
      }

      // 等待设备以 ADB 模式上线（同序列号优先；否则取唯一在线 ADB 设备）
      let adbSerial: string | null = null;
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const list = await deviceService.scanDevices().catch(() => []);
        const same = list.find(
          (d) => d.connected && d.serial === deviceSerial && (d.mode === "sys" || d.mode === "rec"),
        );
        if (same) {
          adbSerial = same.serial;
          break;
        }
        const adbDevices = list.filter((d) => d.connected && (d.mode === "sys" || d.mode === "rec"));
        if (adbDevices.length === 1) {
          adbSerial = adbDevices[0].serial;
          break;
        }
      }
      if (!adbSerial) {
        appendLog(" 等待设备重启至系统超时，请稍后重试或手动连接");
        return false;
      }
      appendLog(` 设备已回到系统 (ADB: ${adbSerial})，开始提取...`);
      const res = await fastbootPartitionService.extractPartitionViaAdb(adbSerial, partition, savePath);
      if (res.success) {
        appendLog(` ADB 提取成功: ${savePath}`);
        appendLog(" 提示：设备当前处于系统模式，可使用重启入口重新进入 Fastboot");
        return true;
      }
      appendLog(` ADB 提取失败: ${res.error || "未知错误"}`);
      return false;
    }

    // 设备已在 ADB 模式：直接提取
    const res = await fastbootPartitionService.extractPartitionViaAdb(deviceSerial, partition, savePath);
    if (res.success) {
      appendLog(` ADB 提取成功: ${savePath}`);
      return true;
    }
    appendLog(` ADB 提取失败: ${res.error || "未知错误"}`);
    return false;
  };

  /** 统一提取入口：优先 fastboot fetch，失败自动回退 ADB+Root 提取 */
  const fetchPartitionSmart = async (partition: string, savePath: string): Promise<boolean> => {
    if (isFastbootMode && deviceSerial) {
      setIsExecuting(true);
      appendLog(` 正在从设备提取分区 [${partition}] (fastboot fetch)...`);
      const res = await fastbootPartitionService
        .fetchPartition(deviceSerial, partition, savePath)
        .catch((e: any) => ({ success: false, error: String(e?.message || e) }));
      setIsExecuting(false);
      if (res.success) return true;
      appendLog(` fastboot fetch 失败：${(res as any).error || "未知错误"}`);
    }
    return extractViaAdb(partition, savePath);
  };

  // 加载分区列表
  const loadPartitions = useCallback(async () => {
    setIsLoading(true);
    appendLog(` 正在探测设备分区表 (Serial: ${deviceSerial || "默认设备"})...`);

    try {
      const res = await fastbootPartitionService.getFastbootPartitions(deviceSerial);
      setPartitions(res.partitions);
      setCurrentSlot(res.currentSlot);
      setIsAbDevice(res.isAbDevice);
      appendLog(` 成功获取 ${res.partitions.length} 个分区定义。`);

      if (res.partitions.length > 0) {
        setActivePartition((prev) => {
          if (prev && res.partitions.some((p) => p.name === prev.name)) {
            return res.partitions.find((p) => p.name === prev.name) || prev;
          }
          return res.partitions[0];
        });
      }
    } catch (e: any) {
      appendLog(` 获取分区列表失败: ${e?.message || e}`);
    } finally {
      setIsLoading(false);
    }
  }, [deviceSerial, appendLog]);

  useEffect(() => {
    if (deviceSerial && isFastbootMode) {
      loadPartitions();
    } else {
      setPartitions([]);
    }
  }, [deviceSerial, isFastbootMode, loadPartitions]);

  // 当激活分区改变时，自动适配参数
  useEffect(() => {
    if (activePartition) {
      const name = activePartition.name.toLowerCase();
      if (name.includes("vbmeta")) {
        setDisableVerity(true);
        setDisableVerification(true);
      }
    }
  }, [activePartition?.name]);

  // 一键重启进入 Fastboot / Fastbootd 模式
  const handleRebootToFastboot = async (targetMode: "bootloader" | "fastboot" | "recovery" = "bootloader") => {
    if (!device?.serial) return;
    setIsRebooting(true);
    const modeName = targetMode === "bootloader" ? "Fastboot 模式" : targetMode === "fastboot" ? "Fastbootd 模式" : "Recovery 模式";
    appendLog(` 正在发送重启指令进入 ${modeName}...`);
    try {
      await invoke("reboot_device", { serial: device.serial, mode: targetMode });
      appendLog(` 重启命令已下发，请稍候设备进入 ${modeName} 并自动重连...`);
      setTimeout(() => {
        setIsRebooting(false);
      }, 5000);
    } catch (e: any) {
      appendLog(` 重启失败: ${e?.message || e}`);
      setIsRebooting(false);
    }
  };

  // 切换单项多选勾选状态
  const togglePartitionSelection = (name: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSelectedPartitionNames((prev) => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  };

  // 全选/反选当前过滤出的分区
  const toggleSelectAllFiltered = () => {
    const allFilteredNames = filteredPartitions.map((p) => p.name);
    const isAllSelected = allFilteredNames.every((name) => selectedPartitionNames.has(name));

    setSelectedPartitionNames((prev) => {
      const next = new Set(prev);
      if (isAllSelected) {
        allFilteredNames.forEach((n) => next.delete(n));
      } else {
        allFilteredNames.forEach((n) => next.add(n));
      }
      return next;
    });
  };

  // 选择刷入镜像文件
  const handleSelectFlashImage = async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [
          { name: "Android 镜像文件 (*.img;*.bin;*.raw)", extensions: ["img", "bin", "raw"] },
          { name: "所有文件 (*.*)", extensions: ["*"] },
        ],
      });
      if (selected && typeof selected === "string") {
        setFlashImagePath(selected);
        appendLog(` 已选择刷入镜像文件: ${selected} (目标分区: ${activePartition?.name || "未指定"})`);
      }
    } catch (e: any) {
      appendLog(` 选择文件失败: ${e?.message || e}`);
    }
  };

  // 获取目标分区镜像文件路径 (如果未选择本地镜像，则自动从设备提取或提示保存)
  const ensurePartitionImage = async (partName: string): Promise<string | null> => {
    if (localInspectPath) return localInspectPath;
    if (flashImagePath && flashImagePath.toLowerCase().includes(partName.toLowerCase())) {
      return flashImagePath;
    }

    if (!isFastbootMode) {
      appendLog(" 设备不在 Fastboot 模式，且未指定本地镜像文件");
      setFastbootPromptAction(`从设备在线提取 [${partName}] 镜像用于分析`);
      setFastbootPromptOpen(true);
      return null;
    }

    try {
      appendLog(` 正在自动从设备提取 [${partName}] 分区镜像...`);
      const savePath = await save({
        defaultPath: `${partName}_extracted.img`,
        filters: [{ name: "镜像文件 (*.img)", extensions: ["img"] }],
        title: `保存提取出的 [${partName}] 分区镜像`,
      });

      if (!savePath) {
        appendLog(" 已取消提取");
        return null;
      }

      const ok = await fetchPartitionSmart(partName, savePath);
      if (ok) {
        appendLog(` 分区 [${partName}] 提取成功: ${savePath}`);
        setLocalInspectPath(savePath);
        return savePath;
      }
      return null;
    } catch (e: any) {
      setIsExecuting(false);
      appendLog(` 提取异常: ${e?.message || e}`);
      return null;
    }
  };

  // 一键解包选中的分区 (独立按钮)
  const handleAutoUnpackSelected = async () => {
    if (!activePartition) return;
    const part = activePartition.name;
    openLogDialog(`一键解包 [${part}]`);
    setIsUnpacking(true);

    try {
      // 1. 确保已有分区镜像
      const imgPath = await ensurePartitionImage(part);
      if (!imgPath) {
        setIsUnpacking(false);
        return;
      }

      // 2. 选择解包输出目录
      const outputDir = await open({
        directory: true,
        multiple: false,
        title: `选择解包 [${part}] 产物保存目录`,
      });

      if (!outputDir || typeof outputDir !== "string") {
        setIsUnpacking(false);
        return;
      }

      const targetOut = `${outputDir}/${part}_unpacked`;
      appendLog(` 正在深度解包 [${part}] 镜像组件到: ${targetOut}...`);

      const res = await fastbootPartitionService.unpackPartitionImage(imgPath, targetOut);
      if (res.success) {
        appendLog(` 分区 [${part}] 解包成功！提取组件: ${res.extractedFiles?.join(", ") || "全部组件"}`);
        appendLog(` 解包产物目录: ${targetOut}`);
      } else {
        appendLog(` 解包失败: ${res.error || "未知错误"}`);
      }
    } catch (e: any) {
      appendLog(` 解包异常: ${e?.message || e}`);
    } finally {
      setIsUnpacking(false);
    }
  };

  // 一键解析选中的分区 (独立按钮)
  const handleAutoInspectSelected = async () => {
    if (!activePartition) return;
    const part = activePartition.name;
    openLogDialog(`一键解析 [${part}]`);
    setIsInspecting(true);

    try {
      // 1. 确保已有分区镜像
      const imgPath = await ensurePartitionImage(part);
      if (!imgPath) {
        setIsInspecting(false);
        return;
      }

      appendLog(` 正在对分区 [${part}] 镜像进行深度二进制逆向分析与指纹提取...`);
      const result = await fastbootPartitionService.inspectPartitionImage(imgPath);
      setInspectionResult(result);
      setShowAIModal(true);
      appendLog(
        ` 解析完成: 识别为 ${result.imageType} (OS: ${result.osVersion || "未知"}), Patch: ${result.osPatchLevel || "未知"
        }`
      );
    } catch (e: any) {
      appendLog(` 解析镜像失败: ${e?.message || e}`);
    } finally {
      setIsInspecting(false);
    }
  };

  // 刷入当前激活分区
  const handleFlashActive = async () => {
    if (!flashImagePath) {
      appendLog(" 请先选择要刷入的镜像文件 (*.img)");
      return;
    }
    const part = activePartition?.name;
    if (!part) {
      appendLog(" 请先选择目标分区");
      return;
    }

    if (!checkFastbootOrPrompt(`刷入镜像到 [${part}] 分区`)) {
      return;
    }

    openLogDialog(`刷入镜像到 [${part}]`);
    setIsExecuting(true);
    appendLog(` 开始向分区 [${part}] 刷入镜像: ${flashImagePath}...`);

    try {
      const slotParam = targetSlot === "current" ? undefined : targetSlot;
      const res = await fastbootPartitionService.flashPartition(
        deviceSerial,
        part,
        flashImagePath,
        slotParam,
        disableVerity,
        disableVerification
      );

      if (res.success) {
        appendLog(` 分区 [${part}] 刷入成功！`);
        if (res.output) appendLog(res.output);
      } else {
        appendLog(` 刷入失败: ${res.error || "未知错误"}`);
        if (res.output) appendLog(res.output);
      }
    } catch (e: any) {
      appendLog(` 刷入过程发生异常: ${e?.message || e}`);
    } finally {
      setIsExecuting(false);
    }
  };

  // 单纯从设备提取备份单个分区 (fastboot fetch)
  const handleFetchSingle = async (partItem: FastbootPartitionItem) => {
    if (!checkFastbootOrPrompt(`提取备份 [${partItem.name}] 分区`)) {
      return;
    }

    try {
      const savePath = await save({
        defaultPath: `${partItem.name}_backup.img`,
        filters: [{ name: "镜像文件 (*.img)", extensions: ["img"] }],
      });

      if (!savePath) return;

      if (!savePath) return;

      const ok = await fetchPartitionSmart(partItem.name, savePath);
      if (ok) {
        appendLog(` 分区 [${partItem.name}] 提取成功并已保存！`);
        setLocalInspectPath(savePath);
      }
    } catch (e: any) {
      appendLog(` 提取异常: ${e?.message || e}`);
    } finally {
      setIsExecuting(false);
    }
  };

  // 批量备份勾选的分区
  const handleBatchFetch = async () => {
    if (selectedPartitionNames.size === 0) return;
    if (!checkFastbootOrPrompt(`批量提取备份 ${selectedPartitionNames.size} 个分区`)) {
      return;
    }

    openLogDialog(`批量提取备份 (${selectedPartitionNames.size})`);
    try {
      const selectedDir = await open({
        directory: true,
        multiple: false,
        title: "选择批量提取保存目录",
      });

      if (!selectedDir || typeof selectedDir !== "string") return;

      setIsExecuting(true);
      const list = Array.from(selectedPartitionNames);
      appendLog(` 开始批量提取 ${list.length} 个分区到目录: ${selectedDir}...`);

      let successCount = 0;
      for (const name of list) {
        const outPath = `${selectedDir}/${name}.img`;
        appendLog(`⏳ [${successCount + 1}/${list.length}] 正在提取 ${name}...`);
        const res = await fastbootPartitionService.fetchPartition(deviceSerial, name, outPath);
        if (res.success) {
          successCount++;
          appendLog(` ${name} 提取成功`);
        } else {
          appendLog(` ${name} 提取失败: ${res.error || "未知错误"}`);
        }
      }

      appendLog(` 批量提取完成: 成功 ${successCount} 个，失败 ${list.length - successCount} 个。`);
    } catch (e: any) {
      appendLog(` 批量提取异常: ${e?.message || e}`);
    } finally {
      setIsExecuting(false);
    }
  };

  // 批量擦除确认
  const handleBatchEraseConfirm = async () => {
    setBatchEraseDialogOpen(false);
    if (selectedPartitionNames.size === 0) return;

    // 擦除属于 ProtectedActions.wipeDevice，用户在隐私设置里开启密码后必须二次验证
    const passed = await verifySecurityAction(
      "wipeDevice",
      `批量擦除 ${selectedPartitionNames.size} 个分区`
    );
    if (!passed) {
      appendLog(" 已取消批量擦除：安全验证未通过");
      return;
    }

    openLogDialog(`批量擦除 (${selectedPartitionNames.size})`);
    setIsExecuting(true);
    const list = Array.from(selectedPartitionNames);
    appendLog(` 开始批量擦除 ${list.length} 个分区...`);

    let successCount = 0;
    for (const name of list) {
      appendLog(`⏳ 正在擦除 ${name}...`);
      const res = await fastbootPartitionService.erasePartition(deviceSerial, name);
      if (res.success) {
        successCount++;
        appendLog(` 分区 ${name} 擦除成功`);
      } else {
        appendLog(` 分区 ${name} 擦除失败: ${res.error || "未知错误"}`);
      }
    }

    appendLog(` 批量擦除完成: 成功 ${successCount} 个，失败 ${list.length - successCount} 个。`);
    setIsExecuting(false);
  };

  // 触发单分区擦除确认 (先检测模式再弹高危确认)
  const handleRequestErase = (part: FastbootPartitionItem) => {
    if (!checkFastbootOrPrompt(`擦除 [${part.name}] 分区`)) {
      return;
    }
    setPartitionToErase(part);
    setEraseDialogOpen(true);
  };

  // 触发批量擦除确认 (先检测模式再弹高危确认)
  const handleRequestBatchErase = () => {
    if (selectedPartitionNames.size === 0) return;
    if (!checkFastbootOrPrompt(`批量擦除 ${selectedPartitionNames.size} 个分区`)) {
      return;
    }
    setBatchEraseDialogOpen(true);
  };

  // 单个擦除确认
  const handleEraseConfirm = async () => {
    if (!partitionToErase) return;
    setEraseDialogOpen(false);

    const passed = await verifySecurityAction(
      "wipeDevice",
      `擦除分区 [${partitionToErase.name}]`
    );
    if (!passed) {
      appendLog(" 已取消擦除：安全验证未通过");
      return;
    }

    openLogDialog(`擦除分区 [${partitionToErase.name}]`);
    setIsExecuting(true);
    appendLog(` 正在擦除分区 [${partitionToErase.name}]...`);

    try {
      const res = await fastbootPartitionService.erasePartition(
        deviceSerial,
        partitionToErase.name
      );
      if (res.success) {
        appendLog(` 分区 [${partitionToErase.name}] 擦除成功！`);
      } else {
        appendLog(` 擦除失败: ${res.error || "未知错误"}`);
      }
    } catch (e: any) {
      appendLog(` 擦除异常: ${e?.message || e}`);
    } finally {
      setIsExecuting(false);
      setPartitionToErase(null);
    }
  };

  // 切换 A/B 槽位
  const handleSwitchSlot = async (slot: string) => {
    if (!checkFastbootOrPrompt(`切换活动槽位为 Slot ${slot.toUpperCase()}`)) {
      return;
    }
    setIsExecuting(true);
    appendLog(` 正在将活动槽位切换为 Slot ${slot.toUpperCase()}...`);
    try {
      const res = await fastbootPartitionService.switchActiveSlot(deviceSerial, slot);
      if (res.success) {
        appendLog(` 成功切换活动槽位为 Slot ${slot.toUpperCase()}！`);
        await loadPartitions();
      } else {
        appendLog(` 槽位切换失败: ${res.error || res.output}`);
      }
    } catch (e: any) {
      appendLog(` 切换异常: ${e?.message || e}`);
    } finally {
      setIsExecuting(false);
    }
  };

  // 复制分区名称
  const handleCopyPartitionName = (name: string, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(name);
    setCopiedPartitionName(name);
    setTimeout(() => setCopiedPartitionName(null), 1500);
  };

  // 过滤分区
  const filteredPartitions = useMemo(() => {
    return partitions.filter((p) => {
      if (
        searchQuery &&
        !p.name.toLowerCase().includes(searchQuery.toLowerCase()) &&
        !p.description.toLowerCase().includes(searchQuery.toLowerCase())
      ) {
        return false;
      }
      if (selectedCategory === "all") return true;
      return p.category === selectedCategory;
    });
  }, [partitions, searchQuery, selectedCategory]);

  const isAllFilteredSelected = useMemo(() => {
    if (filteredPartitions.length === 0) return false;
    return filteredPartitions.every((p) => selectedPartitionNames.has(p.name));
  }, [filteredPartitions, selectedPartitionNames]);

  const modeBadgeText = !device || !device.connected
    ? "演示模式"
    : device.mode === "fastboot"
      ? "Fastboot 模式"
      : device.mode === "fastbootd"
        ? "Fastbootd 模式"
        : device.mode === "rec"
          ? "Recovery 模式"
          : device.mode === "sys"
            ? "系统模式 (ADB)"
            : device.mode;
  const modeBadgeColor = isFastbootMode ? "success" : device?.connected ? "warning" : "informative";
  const selectedCount = selectedPartitionNames.size;

  return (
    <div className={styles.container}>
      {/* 头部：标题、设备状态、搜索与刷新 */}
      <div className={styles.headerCard}>
        <div className={styles.headerTitleBlock}>
          <div className={styles.headerTitleRow}>
            <Text weight="semibold" size={400}>
              分区管理
            </Text>
            <Badge appearance="tint" color={modeBadgeColor}>
              {modeBadgeText}
            </Badge>
            {isAbDevice && currentSlot && (
              <Badge appearance="outline" size="small">
                当前 Slot {currentSlot.toUpperCase()}
              </Badge>
            )}
          </div>
          <Text className={styles.headerSubtitle}>
            {deviceDisplayName} · 共 {partitions.length} 个分区
            {!isFastbootMode && " · 刷写、备份与擦除需进入 Fastboot"}
          </Text>
        </div>

        <div className={styles.headerActions}>
          <Input
            className={styles.headerSearch}
            placeholder="搜索分区"
            contentBefore={<Search24Regular />}
            value={searchQuery}
            onChange={(_, d) => setSearchQuery(d.value)}
          />
          {device && device.connected && isAdbMode ? (
            <Button
              appearance="secondary"
              icon={<Power24Regular />}
              onClick={() => handleRebootToFastboot("bootloader")}
              disabled={isRebooting}
            >
              {isRebooting ? "正在重启..." : "重启至 Fastboot"}
            </Button>
          ) : (
            <Button
              appearance="secondary"
              icon={<ArrowReset24Regular />}
              onClick={loadPartitions}
              disabled={isLoading}
            >
              刷新
            </Button>
          )}
        </div>
      </div>

      <div className={styles.mainLayout}>
        {/* 左侧：分区列表 */}
        <div className={styles.leftPanel}>
          <div className={styles.categoryChips}>
            {[
              { id: "all", label: "全部" },
              { id: "boot", label: "启动引导" },
              { id: "system", label: "系统数据" },
              { id: "security", label: "安全与 AVB" },
              { id: "communication", label: "通信基带" },
              { id: "hardware", label: "芯片底层" },
              { id: "debug", label: "调试日志" },
              { id: "recovery", label: "备份恢复" },
              { id: "other", label: "其他" },
            ].map((cat) => (
              <div
                key={cat.id}
                className={`${styles.categoryChip} ${
                  selectedCategory === cat.id ? styles.categoryChipActive : ""
                }`}
                onClick={() => setSelectedCategory(cat.id)}
              >
                {cat.label}
              </div>
            ))}
          </div>

          <div className={styles.selectionBar}>
            <Checkbox
              checked={isAllFilteredSelected ? true : selectedCount > 0 ? "mixed" : false}
              onChange={toggleSelectAllFiltered}
              label={`全选（${filteredPartitions.length}）`}
            />
            {selectedCount > 0 && (
              <Button
                size="small"
                appearance="subtle"
                onClick={() => setSelectedPartitionNames(new Set())}
              >
                清空已选 {selectedCount} 项
              </Button>
            )}
          </div>

          <div className={styles.partitionListContainer}>
            {isLoading ? (
              <div style={{ display: "flex", justifyContent: "center", padding: "48px" }}>
                <Spinner label="正在获取设备分区列表..." />
              </div>
            ) : filteredPartitions.length === 0 ? (
              <div className={styles.listEmpty}>未找到匹配的分区</div>
            ) : (
              filteredPartitions.map((p) => {
                const isActive = activePartition?.name === p.name;
                const isChecked = selectedPartitionNames.has(p.name);
                const isCopied = copiedPartitionName === p.name;

                return (
                  <div
                    key={p.name}
                    className={`${styles.partitionRow} ${isActive ? styles.partitionRowActive : ""}`}
                    onClick={() => {
                      setActivePartition(p);
                      if (selectedPartitionNames.size === 0) {
                        setSelectedPartitionNames(new Set([p.name]));
                      }
                    }}
                  >
                    <div onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        checked={isChecked}
                        onChange={() => togglePartitionSelection(p.name)}
                      />
                    </div>

                    <div className={styles.partitionMainInfo}>
                      <Text className={styles.partitionName}>{p.name}</Text>
                      <Text className={styles.partitionDesc} title={p.description}>
                        {p.description}
                      </Text>
                    </div>

                    <div className={styles.partitionMeta}>
                      {p.isCritical && (
                        <Badge color="warning" appearance="tint" size="small">
                          关键
                        </Badge>
                      )}
                      {p.slot && (
                        <Badge appearance="outline" size="small">
                          Slot {p.slot.toUpperCase()}
                        </Badge>
                      )}
                    </div>

                    <Text className={styles.partitionSize}>{p.sizeFormatted || "—"}</Text>

                    <div className={styles.partitionActions} onClick={(e) => e.stopPropagation()}>
                      <Tooltip content="复制分区名称" relationship="label">
                        <Button
                          size="small"
                          appearance="subtle"
                          icon={isCopied ? <Checkmark24Regular /> : <Copy24Regular />}
                          onClick={(e) => handleCopyPartitionName(p.name, e)}
                        />
                      </Tooltip>
                      <Tooltip content="提取备份该分区" relationship="label">
                        <Button
                          size="small"
                          appearance="subtle"
                          icon={<ArrowDownload24Regular />}
                          onClick={() => handleFetchSingle(p)}
                          disabled={isExecuting}
                        />
                      </Tooltip>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* 右侧：操作区 */}
        <div className={styles.rightPanel}>
          {selectedCount > 1 ? (
            /* 批量模式 */
            <div className={styles.sectionCard}>
              <div className={styles.sectionHeader}>
                <div>
                  <div className={styles.sectionHeading}>
                    <Wrench24Regular className={styles.sectionIcon} />
                    <Text className={styles.sectionTitle}>批量操作</Text>
                  </div>
                  <Text className={styles.sectionSubtitle}>
                    已勾选 {selectedCount} 个分区
                  </Text>
                </div>
                <Button
                  size="small"
                  appearance="subtle"
                  onClick={() => {
                    if (activePartition) {
                      setSelectedPartitionNames(new Set([activePartition.name]));
                    }
                  }}
                >
                  切回单分区
                </Button>
              </div>

              <div className={styles.batchChipsContainer}>
                {Array.from(selectedPartitionNames).map((name) => (
                  <Badge
                    key={name}
                    appearance="tint"
                    color="brand"
                    style={{ cursor: "pointer" }}
                    onClick={() => {
                      const found = partitions.find((p) => p.name === name);
                      if (found) setActivePartition(found);
                    }}
                  >
                    {name}
                  </Badge>
                ))}
              </div>

              <div className={styles.actionGrid}>
                <Button
                  appearance="primary"
                  icon={<ArrowDownload24Regular />}
                  onClick={handleBatchFetch}
                  disabled={isExecuting}
                >
                  批量提取备份
                </Button>
                <Button
                  appearance="secondary"
                  icon={<Delete24Regular style={{ color: "var(--colorPaletteRedForeground1)" }} />}
                  onClick={handleRequestBatchErase}
                  disabled={isExecuting}
                >
                  批量擦除
                </Button>
              </div>
            </div>
          ) : (
            /* 单分区模式 */
            <>
              <div className={styles.sectionCard}>
                <div className={styles.sectionHeader}>
                  <div>
                    <div className={styles.sectionHeading}>
                      <Text className={styles.sectionTitle}>
                        {activePartition?.name || "未选择分区"}
                      </Text>
                      {activePartition?.sizeFormatted && (
                        <Badge appearance="outline" size="small">
                          {activePartition.sizeFormatted}
                        </Badge>
                      )}
                    </div>
                    <Text className={styles.sectionSubtitle}>
                      {activePartition?.description || "点击左侧列表选择分区"}
                    </Text>
                  </div>
                  <Tooltip content="擦除该分区数据" relationship="label">
                    <Button
                      size="small"
                      appearance="subtle"
                      icon={<Delete24Regular style={{ color: "var(--colorPaletteRedForeground1)" }} />}
                      onClick={() => activePartition && handleRequestErase(activePartition)}
                      disabled={isExecuting || !activePartition}
                    >
                      擦除
                    </Button>
                  </Tooltip>
                </div>

                <div className={styles.actionGrid}>
                  <Tooltip content="提取并解包 Kernel / Ramdisk / DTB 组件" relationship="label">
                    <Button
                      appearance="primary"
                      icon={<Box24Regular />}
                      onClick={handleAutoUnpackSelected}
                      disabled={isUnpacking || isExecuting || !activePartition}
                    >
                      {isUnpacking ? "正在解包..." : "一键解包"}
                    </Button>
                  </Tooltip>
                  <Tooltip content="提取并解析系统版本、Root 补丁与 AVB 签名" relationship="label">
                    <Button
                      appearance="primary"
                      icon={<BrainCircuit24Regular />}
                      onClick={handleAutoInspectSelected}
                      disabled={isInspecting || isExecuting || !activePartition}
                    >
                      {isInspecting ? "正在解析..." : "一键解析"}
                    </Button>
                  </Tooltip>
                </div>

                <Button
                  appearance="secondary"
                  icon={<ArrowDownload24Regular />}
                  onClick={() => activePartition && handleFetchSingle(activePartition)}
                  disabled={isExecuting || !activePartition}
                >
                  提取备份
                </Button>

                <div>
                  <Text className={styles.fieldLabel}>镜像来源（留空则自动从设备提取）</Text>
                  <div className={styles.filePickRow}>
                    <Input
                      size="small"
                      style={{ flex: 1 }}
                      placeholder="本地镜像路径"
                      value={localInspectPath}
                      onChange={(_, d) => setLocalInspectPath(d.value)}
                    />
                    <Button
                      size="small"
                      appearance="secondary"
                      onClick={async () => {
                        const res = await open({
                          multiple: false,
                          filters: [{ name: "镜像文件 (*.img;*.bin)", extensions: ["img", "bin", "raw"] }],
                        });
                        if (res && typeof res === "string") setLocalInspectPath(res);
                      }}
                    >
                      选择文件
                    </Button>
                  </div>
                </div>
              </div>

              <div className={styles.sectionCard}>
                <div className={styles.sectionHeading}>
                  <Flash24Regular className={styles.sectionIcon} />
                  <Text className={styles.sectionTitle}>刷入镜像</Text>
                  {activePartition?.name && (
                    <Badge appearance="tint" color="brand" size="small">
                      {activePartition.name}
                    </Badge>
                  )}
                </div>

                <div className={styles.optionStack}>
                  <div className={styles.filePickRow}>
                    <Input
                      style={{ flex: 1 }}
                      placeholder="选择要刷入的镜像文件"
                      value={flashImagePath}
                      onChange={(_, d) => setFlashImagePath(d.value)}
                    />
                    <Button appearance="secondary" onClick={handleSelectFlashImage}>
                      浏览
                    </Button>
                  </div>

                  {isAbDevice && (
                    <div>
                      <Text className={styles.fieldLabel}>目标槽位</Text>
                      <Dropdown
                        value={
                          targetSlot === "current"
                            ? "当前活动槽位"
                            : targetSlot === "a"
                              ? "Slot A"
                              : "Slot B"
                        }
                        onOptionSelect={(_, d) => setTargetSlot(d.optionValue as string)}
                      >
                        <Option value="current">当前活动槽位</Option>
                        <Option value="a">Slot A</Option>
                        <Option value="b">Slot B</Option>
                      </Dropdown>
                    </div>
                  )}

                  <div className={styles.optionStack} style={{ gap: "8px" }}>
                    <Checkbox
                      checked={disableVerity}
                      onChange={(_, d) => setDisableVerity(!!d.checked)}
                      label="禁用 DM-Verity 校验"
                    />
                    <Checkbox
                      checked={disableVerification}
                      onChange={(_, d) => setDisableVerification(!!d.checked)}
                      label="禁用 AVB 签名验证"
                    />
                  </div>

                  <Button
                    appearance="primary"
                    icon={<Play24Regular />}
                    size="large"
                    onClick={handleFlashActive}
                    disabled={isExecuting || !flashImagePath || !activePartition?.name}
                  >
                    {isExecuting ? "正在刷入..." : "刷入"}
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 操作日志弹窗（同线刷弹窗样式） */}
      <OperationLogDialog
        open={logDialogOpen}
        title={logDialogTitle}
        logs={executionLogs}
        running={isExecuting || isUnpacking || isInspecting}
        onClose={() => setLogDialogOpen(false)}
      />

      {/* 深度解包弹窗 */}
      <AIImageInspectorModal
        open={showAIModal}
        onOpenChange={setShowAIModal}
        inspection={inspectionResult}
        onFlashToPartition={(part) => {
          const found = partitions.find((p) => p.name === part);
          if (found) setActivePartition(found);
          appendLog(` 已将目标刷写分区锁定为 [${part}]`);
        }}
      />

      {/* 操作日志弹窗（同线刷弹窗样式） */}
      <OperationLogDialog
        open={logDialogOpen}
        title={logDialogTitle}
        logs={executionLogs}
        running={isExecuting || isUnpacking || isInspecting}
        onClose={() => setLogDialogOpen(false)}
      />

      {/* 单分区擦除确认对话框 */}
      <Dialog open={eraseDialogOpen} onOpenChange={(_, d) => setEraseDialogOpen(d.open)}>
        <DialogSurface style={{ borderRadius: "var(--admt-radius-card)", maxWidth: "440px" }}>
          <DialogTitle>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Delete24Regular style={{ color: "var(--colorPaletteRedForeground1)" }} />
              <span>确认擦除分区</span>
            </div>
          </DialogTitle>
          <DialogBody style={{ display: "flex", flexDirection: "column", gap: "10px", padding: "12px 0" }}>
            <Text size={300}>
              即将执行命令 <code>fastboot erase {partitionToErase?.name}</code>
            </Text>
            <div
              style={{
                padding: "10px 12px",
                borderRadius: "var(--admt-radius-control)",
                backgroundColor: "var(--colorNeutralBackground2)",
                border: "1px solid var(--colorNeutralStroke2)",
                display: "flex",
                flexDirection: "column",
                gap: "4px",
                fontSize: "12px",
                color: "var(--colorNeutralForeground2)",
              }}
            >
              <div><strong>目标分区:</strong> {partitionToErase?.name}</div>
              <div><strong>数据影响:</strong> 分区内所有既有扇区将被清空</div>
            </div>
          </DialogBody>
          <DialogActions>
            <Button appearance="secondary" onClick={() => setEraseDialogOpen(false)}>
              取消
            </Button>
            <Button
              appearance="primary"
              style={{ backgroundColor: "var(--colorPaletteRedBackground1)", color: "white" }}
              onClick={handleEraseConfirm}
            >
              确认擦除
            </Button>
          </DialogActions>
        </DialogSurface>
      </Dialog>

      {/* 批量擦除确认对话框 */}
      <Dialog open={batchEraseDialogOpen} onOpenChange={(_, d) => setBatchEraseDialogOpen(d.open)}>
        <DialogSurface style={{ borderRadius: "var(--admt-radius-card)", maxWidth: "460px" }}>
          <DialogTitle>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Delete24Regular style={{ color: "var(--colorPaletteRedForeground1)" }} />
              <span>确认批量擦除分区 ({selectedPartitionNames.size})</span>
            </div>
          </DialogTitle>
          <DialogBody style={{ display: "flex", flexDirection: "column", gap: "10px", padding: "12px 0" }}>
            <Text size={300}>
              即将顺序擦除以下选中的分区，对应数据将被清空：
            </Text>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", maxHeight: "120px", overflowY: "auto", padding: "4px 0" }}>
              {Array.from(selectedPartitionNames).map((n) => (
                <Badge key={n} color="danger" appearance="tint">
                  {n}
                </Badge>
              ))}
            </div>
          </DialogBody>
          <DialogActions>
            <Button appearance="secondary" onClick={() => setBatchEraseDialogOpen(false)}>
              取消
            </Button>
            <Button
              appearance="primary"
              style={{ backgroundColor: "var(--colorPaletteRedBackground1)", color: "white" }}
              onClick={handleBatchEraseConfirm}
            >
              确认批量擦除
            </Button>
          </DialogActions>
        </DialogSurface>
      </Dialog>

      {/* 非 Fastboot 模式操作拦截提示弹窗 */}
      <Dialog open={fastbootPromptOpen} onOpenChange={(_, d) => setFastbootPromptOpen(d.open)}>
        <DialogSurface style={{ borderRadius: "var(--admt-radius-card)", padding: "24px", maxWidth: "480px" }}>
          <DialogTitle>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <div
                style={{
                  width: "36px",
                  height: "36px",
                  borderRadius: "var(--admt-radius-control)",
                  backgroundColor: "rgba(0, 113, 227, 0.1)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "var(--colorBrandForeground1)",
                  flexShrink: 0,
                }}
              >
                <Flash24Regular />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                <Text size={400} weight="semibold">
                  需要 Fastboot 模式
                </Text>
                <Text size={200} style={{ color: "var(--colorNeutralForeground3)" }}>
                  {fastbootPromptAction || "底层硬件交互操作"}
                </Text>
              </div>
            </div>
          </DialogTitle>
          <DialogBody style={{ padding: "16px 0", display: "flex", flexDirection: "column", gap: "14px" }}>
            <Text size={300} style={{ lineHeight: 1.6, color: "var(--colorNeutralForeground1)" }}>
              执行此操作需要与设备的底层 Bootloader 引导加载器进行通信。
            </Text>

            <div
              style={{
                padding: "12px 14px",
                borderRadius: "var(--admt-radius-control)",
                backgroundColor: "var(--colorNeutralBackground2)",
                border: "1px solid var(--colorNeutralStroke2)",
                display: "flex",
                flexDirection: "column",
                gap: "6px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <Text size={200} weight="semibold">
                  当前设备状态
                </Text>
                <Badge
                  appearance="tint"
                  color={device && device.connected ? (isAdbMode ? "warning" : "informative") : "danger"}
                >
                  {device && device.connected
                    ? device.mode === "sys"
                      ? "开机系统 (ADB)"
                      : device.mode === "rec"
                      ? "Recovery 模式"
                      : device.mode || "其他模式"
                    : "未检测到设备"}
                </Badge>
              </div>
              <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>
                {device && device.connected
                  ? `设备 [${deviceDisplayName}] 当前未处于 Fastboot 模式。您可以直接点击下方按钮一键重启进入 Fastboot。`
                  : "当前未连接手机。请使用 USB 数据线连接手机，并在关机状态下长按【音量下键 + 电源键】进入 Fastboot。"}
              </Text>
            </div>
          </DialogBody>
          <DialogActions>
            <Button appearance="secondary" onClick={() => setFastbootPromptOpen(false)}>
              取消
            </Button>
            {device && device.connected && isAdbMode ? (
              <Button
                appearance="primary"
                icon={<Power24Regular />}
                disabled={isRebooting}
                onClick={async () => {
                  setFastbootPromptOpen(false);
                  await handleRebootToFastboot("bootloader");
                }}
              >
                {isRebooting ? "正在重启..." : "立即重启至 Fastboot"}
              </Button>
            ) : (
              <Button
                appearance="primary"
                onClick={() => {
                  setFastbootPromptOpen(false);
                  loadPartitions();
                }}
              >
                刷新检测
              </Button>
            )}
          </DialogActions>
        </DialogSurface>
      </Dialog>
    </div>
  );
};
