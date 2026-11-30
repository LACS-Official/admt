import React, { useEffect, useMemo, useState } from "react";
import {
  makeStyles,
  Card,
  Text,
  Button,
  Badge,
  Input,
  Checkbox,
  RadioGroup,
  Radio,
  ProgressBar,
  Tooltip,
} from "@fluentui/react-components";
import {
  Folder24Regular,
  Play24Regular,
  Copy24Regular,
  Info24Regular,
  CheckmarkCircle24Regular,
  LockOpen24Regular,
  ArrowReset24Regular,
} from "@fluentui/react-icons";
import { open } from "@tauri-apps/plugin-dialog";
import { readDir } from "@tauri-apps/plugin-fs";
import { useTranslation } from "react-i18next";
import type { DeviceInfo } from "../../types/device";
import { useDeviceService } from "../../services/deviceService";
import { useAppStore } from "../../stores/appStore";
import { logService } from "../../services/logService";
import { verifySecurityAction } from "../Common/SecurityVerificationDialog";

const useStyles = makeStyles({
  card: {
    height: "100%",
    display: "flex",
    flexDirection: "column",
  },
  content: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    gap: "14px",
    padding: "16px 18px",
    overflow: "auto",
  },
  section: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    padding: "14px 16px",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-card)",
    backgroundColor: "var(--colorNeutralBackground2)",
  },
  row: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexWrap: "wrap",
  },
  pathText: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    color: "var(--colorNeutralForeground2)",
  },
  inlineHint: {
    display: "flex",
    alignItems: "flex-start",
    gap: "8px",
  },
  brandHint: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    padding: "12px 14px",
    borderRadius: "var(--admt-radius-panel)",
    backgroundColor: "var(--colorNeutralBackground3)",
    border: "1px solid var(--colorNeutralStroke2)",
  },
  imageList: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    maxHeight: "260px",
    overflow: "auto",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-panel)",
    padding: "8px 10px",
  },
  imageRow: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    minHeight: "28px",
  },
  partitionInput: {
    width: "140px",
  },
  commandBox: {
    fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    fontSize: "12px",
    backgroundColor: "var(--colorNeutralBackground3)",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-panel)",
    padding: "10px 12px",
    maxHeight: "160px",
    overflow: "auto",
    whiteSpace: "pre-wrap",
    wordBreak: "break-all",
  },
  logBox: {
    fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    fontSize: "12px",
    backgroundColor: "var(--colorNeutralBackground3)",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-panel)",
    padding: "10px 12px",
    maxHeight: "180px",
    overflow: "auto",
    whiteSpace: "pre-wrap",
    wordBreak: "break-all",
  },
  actions: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexWrap: "wrap",
    marginTop: "auto",
  },
  pill: {
    borderRadius: "var(--admt-radius-pill)",
  },
});

type Brand = "oppo" | "oneplus" | "realme";
type SlotMode = "direct" | "ab" | "a" | "b";

interface FlashImageItem {
  path: string;
  name: string;
  partition: string;
  selected: boolean;
}

/** 常见分区映射：文件名（去扩展名、去 _a/_b 后缀）→ 分区名 */
const PARTITION_MAP: Record<string, string> = {
  boot: "boot",
  init_boot: "init_boot",
  vendor_boot: "vendor_boot",
  recovery: "recovery",
  system: "system",
  system_ext: "system_ext",
  vendor: "vendor",
  product: "product",
  odm: "odm",
  dtbo: "dtbo",
  vbmeta: "vbmeta",
  super: "super",
  modem: "modem",
  radio: "modem",
  userdata: "userdata",
  metadata: "metadata",
  persist: "persist",
  cache: "cache",
  misc: "misc",
  abl: "abl",
  xbl: "xbl",
  tz: "tz",
  hyp: "hyp",
  devcfg: "devcfg",
  logo: "logo",
  splash: "splash",
};

/** 从镜像文件名推断分区名 */
function inferPartition(name: string): string {
  const lower = name.toLowerCase().replace(/\.(img|bin|raw|sparse)$/, "");
  if (PARTITION_MAP[lower]) return PARTITION_MAP[lower];
  const withoutSlot = lower.replace(/_(a|b)$/, "");
  if (PARTITION_MAP[withoutSlot]) return PARTITION_MAP[withoutSlot];
  // 去掉 _a/_b 后作为自定义分区名
  return withoutSlot || lower;
}

interface FastbootFlashCardProps {
  device: DeviceInfo | null;
  brand: Brand;
  onFastbootRequired?: () => void;
}

const FastbootFlashCard: React.FC<FastbootFlashCardProps> = ({ device, brand, onFastbootRequired }) => {
  const styles = useStyles();
  const { t } = useTranslation();
  const { deviceService } = useDeviceService();
  const { setStatusBarMessage, clearStatusBarMessage } = useAppStore();

  const [dir, setDir] = useState("");
  const [images, setImages] = useState<FlashImageItem[]>([]);
  const [scanning, setScanning] = useState(false);
  const [slotMode, setSlotMode] = useState<SlotMode>("direct");
  const [disableVerity, setDisableVerity] = useState(false);
  const [busy, setBusy] = useState<"flash" | "unlock" | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [progress, setProgress] = useState(0);

  const brandLabel =
    brand === "oppo"
      ? t("flash.brand_oppo", "OPPO")
      : brand === "oneplus"
        ? t("flash.brand_oneplus", "一加")
        : t("flash.brand_realme", "真我");

  // 页面高危提示
  useEffect(() => {
    setStatusBarMessage({
      type: "warning",
      source: `tools:fastboot-flash-${brand}`,
      message: t("flash.fb_risk_hint", "线刷会清除数据且不可撤销，请确认固件与机型完全匹配后再执行。"),
      duration: 0,
    });
    return () => clearStatusBarMessage(`tools:fastboot-flash-${brand}`);
  }, [brand, setStatusBarMessage, clearStatusBarMessage, t]);

  // 切换品牌时重置状态
  useEffect(() => {
    setDir("");
    setImages([]);
    setLogs([]);
    setProgress(0);
    setDisableVerity(brand === "realme");
  }, [brand]);

  const selectedImages = useMemo(() => images.filter((item) => item.selected), [images]);

  const commands = useMemo(() => {
    const lines: string[] = [];
    for (const item of selectedImages) {
      const targets: string[] =
        slotMode === "ab"
          ? [`${item.partition}_a`, `${item.partition}_b`]
          : slotMode === "a"
            ? [`${item.partition}_a`]
            : slotMode === "b"
              ? [`${item.partition}_b`]
              : [item.partition];
      for (const target of targets) {
        const vbmetaFlag =
          disableVerity && item.partition === "vbmeta" ? " --disable-verity --disable-verification" : "";
        lines.push(`fastboot flash ${target}${vbmetaFlag} "${item.path}"`);
      }
    }
    if (lines.length > 0) lines.push("fastboot reboot");
    return lines;
  }, [selectedImages, slotMode, disableVerity]);

  const appendLog = (line: string) => setLogs((prev) => [...prev, line]);

  const checkMode = (): boolean => {
    if (!device) {
      setStatusBarMessage({ type: "warning", message: t("unlock.select_device_first", "请先选择设备") });
      return false;
    }
    if (device.mode !== "fastboot" && device.mode !== "fastbootd") {
      onFastbootRequired?.();
      return false;
    }
    return true;
  };

  const pickDir = async () => {
    const res = await open({ directory: true, multiple: false, title: t("flash.fb_select_dir", "选择线刷包目录") });
    if (!res || typeof res !== "string") return;
    setDir(res);
    setScanning(true);
    setLogs([]);
    setProgress(0);
    logService.info(`[FE] [fastbootFlash] 扫描线刷包目录 ${res}`, "fastbootFlash");
    try {
      const found: FlashImageItem[] = [];
      const walk = async (path: string) => {
        const entries = await readDir(path);
        for (const entry of entries) {
          const full = `${path}/${entry.name}`;
          if (entry.isDirectory) {
            await walk(full);
          } else if (/\.(img|bin|raw|sparse)$/i.test(entry.name)) {
            found.push({ path: full, name: entry.name, partition: inferPartition(entry.name), selected: true });
          }
        }
      };
      await walk(res);
      found.sort((a, b) => a.partition.localeCompare(b.partition));
      setImages(found);
      logService.info(`[FE] [fastbootFlash] 识别到 ${found.length} 个分区镜像`, "fastbootFlash");
      if (found.length === 0) {
        setStatusBarMessage({
          type: "warning",
          message: t("flash.fb_no_images", "目录内未找到分区镜像（.img/.bin），请确认已解压线刷包"),
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logService.error(`[FE] [fastbootFlash] 扫描目录失败: ${msg}`, "fastbootFlash");
      setStatusBarMessage({ type: "error", message: msg });
    } finally {
      setScanning(false);
    }
  };

  const handleUnlock = async () => {
    if (!checkMode()) return;
    setBusy("unlock");
    logService.info(`[FE] [fastbootFlash] 执行解锁命令 ${brandLabel}`, "fastbootFlash");
    try {
      const result = await deviceService.executeFastbootCommand(device!.serial, "flashing", ["unlock"], 30);
      appendLog(`fastboot flashing unlock\n${result.output || ""}`);
      if (result.success) {
        setStatusBarMessage({ type: "success", message: t("flash.fb_unlock_sent", "解锁命令已发送，请在设备屏幕确认") });
      } else {
        setStatusBarMessage({ type: "error", message: result.error || t("flash.fb_unlock_failed", "解锁命令失败") });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      appendLog(`解锁失败: ${msg}`);
      logService.error(`[FE] [fastbootFlash] 解锁失败: ${msg}`, "fastbootFlash");
    } finally {
      setBusy(null);
    }
  };

  const handleFlash = async () => {
    if (!checkMode()) return;
    if (commands.length === 0) {
      setStatusBarMessage({ type: "warning", message: t("flash.fb_no_selection", "请先选择要刷入的分区镜像") });
      return;
    }
    const passed = await verifySecurityAction("fastbootFlash", t("flash.fb_confirm_title", "确认 fastboot 线刷"));
    if (!passed) return;

    setBusy("flash");
    setLogs([]);
    setProgress(0);
    logService.info(`[FE] [fastbootFlash] 开始 ${brandLabel} 线刷，共 ${commands.length} 步`, "fastbootFlash");
    const originalAutoDetect = useAppStore.getState().config.autoDetectDevices;
    if (originalAutoDetect) useAppStore.getState().updateConfig({ autoDetectDevices: false });

    const steps = commands
      .filter((line) => line.startsWith("fastboot flash "))
      .map((line) => {
        const match = line.match(/^fastboot flash (\S+)(.*) "([^"]+)"$/);
        return match
          ? { target: match[1], extra: match[2].trim(), path: match[3] }
          : null;
      })
      .filter((s): s is { target: string; extra: string; path: string } => s !== null);

    let ok = 0;
    try {
      for (let i = 0; i < steps.length; i++) {
        const step = steps[i];
        appendLog(`>>> ${t("flash.fb_flashing", "正在刷入")} ${step.target}`);
        const args = [step.target, ...step.extra.split(/\s+/).filter(Boolean), step.path];
        const result = await deviceService.executeFastbootCommand(device!.serial, "flash", args, 600);
        appendLog(result.output || "");
        if (!result.success) {
          appendLog(`FAILED: ${step.target} - ${result.error || ""}`);
          logService.error(`[FE] [fastbootFlash] 刷入 ${step.target} 失败: ${result.error}`, "fastbootFlash");
          setStatusBarMessage({
            type: "error",
            message: t("flash.fb_flash_failed", "{{target}} 刷入失败", { target: step.target }),
          });
          break;
        }
        ok += 1;
        setProgress(Math.round(((i + 1) / steps.length) * 100));
      }
      if (ok === steps.length) {
        await deviceService.executeFastbootCommand(device!.serial, "reboot", [], 30);
        appendLog(">>> fastboot reboot");
        logService.info(`[FE] [fastbootFlash] ${brandLabel} 线刷完成，共 ${ok} 个分区`, "fastbootFlash");
        setStatusBarMessage({ type: "success", message: t("flash.fb_done", "线刷完成，设备正在重启") });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      appendLog(`异常: ${msg}`);
      logService.error(`[FE] [fastbootFlash] 线刷异常: ${msg}`, "fastbootFlash");
    } finally {
      if (originalAutoDetect) useAppStore.getState().updateConfig({ autoDetectDevices: true });
      setBusy(null);
    }
  };

  const handleCopy = async () => {
    if (commands.length === 0) return;
    try {
      await navigator.clipboard.writeText(commands.join("\n"));
      setStatusBarMessage({ type: "success", message: t("flash.fb_copied", "命令已复制到剪贴板") });
    } catch {
      setStatusBarMessage({ type: "error", message: t("flash.fb_copy_failed", "复制失败") });
    }
  };

  const brandHintKey = `flash.fb_hint_${brand}`;
  const brandHint =
    brand === "oneplus"
      ? t(brandHintKey, "一加官方 Fastboot ROM 可直接刷写；新款（一加 12/13 等）引导分区为 init_boot。刷机前需先执行 fastboot flashing unlock 解锁 Bootloader。")
      : brand === "realme"
        ? t(brandHintKey, "真我需先在官方申请「深度测试」解锁 Bootloader；修改过 boot 时需同时刷入 vbmeta 并禁用校验。")
        : t(brandHintKey, "OPPO 官方线刷包多用于售后降级，多数机型不开放 Bootloader 解锁；若已解锁，可直接用下方分区刷写，或改用官方工具。");

  return (
    <Card className={styles.card}>
      <div className={styles.content}>
        <div className={styles.brandHint}>
          <div className={styles.inlineHint}>
            <Info24Regular style={{ color: "var(--colorNeutralForeground3)", flexShrink: 0 }} />
            <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>
              {brandHint}
            </Text>
          </div>
        </div>

        <div className={styles.section}>
          <Text weight="semibold">{t("flash.fb_step1", "1. 选择线刷包目录")}</Text>
          <div className={styles.row}>
            <Button
              appearance="outline"
              className={styles.pill}
              icon={<Folder24Regular />}
              onClick={pickDir}
              disabled={busy !== null || scanning}
            >
              {t("flash.fb_select_dir", "选择目录")}
            </Button>
            {dir && (
              <Tooltip content={dir} relationship="label">
                <Text className={styles.pathText} size={200}>
                  {dir}
                </Text>
              </Tooltip>
            )}
          </div>
          {scanning && <Text size={200}>{t("flash.fb_scanning", "正在扫描镜像…")}</Text>}
        </div>

        {images.length > 0 && (
          <div className={styles.section}>
            <div className={styles.row}>
              <Text weight="semibold">
                {t("flash.fb_images", "识别到 {{count}} 个分区镜像", { count: images.length })}
              </Text>
              <Badge appearance="tint" color="brand">
                {t("flash.fb_selected", "已选 {{count}}", { count: selectedImages.length })}
              </Badge>
            </div>
            <div className={styles.imageList}>
              {images.map((item, idx) => (
                <div key={`${item.path}-${idx}`} className={styles.imageRow}>
                  <Checkbox
                    checked={item.selected}
                    onChange={(_, data) =>
                      setImages((prev) => prev.map((it, i) => (i === idx ? { ...it, selected: data.checked === true } : it)))
                    }
                  />
                  <Tooltip content={item.path} relationship="label">
                    <Text size={200} className={styles.pathText}>
                      {item.name}
                    </Text>
                  </Tooltip>
                  <Input
                    className={styles.partitionInput}
                    size="small"
                    value={item.partition}
                    onChange={(_, data) =>
                      setImages((prev) => prev.map((it, i) => (i === idx ? { ...it, partition: data.value } : it)))
                    }
                    aria-label={t("flash.fb_partition", "分区名")}
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        <div className={styles.section}>
          <Text weight="semibold">{t("flash.fb_options", "刷写选项")}</Text>
          <RadioGroup
            value={slotMode}
            onChange={(_, data) => setSlotMode((data.value as SlotMode) || "direct")}
          >
            <Radio value="direct" label={t("flash.fb_slot_direct", "直接刷写（按镜像分区名）")} />
            <Radio value="ab" label={t("flash.fb_slot_ab", "A/B 双槽（同时刷 _a 与 _b）")} />
            <Radio value="a" label={t("flash.fb_slot_a", "仅 _a 槽")} />
            <Radio value="b" label={t("flash.fb_slot_b", "仅 _b 槽")} />
          </RadioGroup>
          <Checkbox
            checked={disableVerity}
            onChange={(_, data) => setDisableVerity(data.checked === true)}
            label={t("flash.fb_disable_verity", "刷入 vbmeta 时禁用校验（修改 boot 后需要）")}
          />
        </div>

        {commands.length > 0 && (
          <div className={styles.section}>
            <div className={styles.row}>
              <Text weight="semibold">{t("flash.fb_commands", "命令序列预览")}</Text>
              <Button appearance="subtle" size="small" icon={<Copy24Regular />} onClick={handleCopy}>
                {t("flash.fb_copy", "复制")}
              </Button>
            </div>
            <div className={styles.commandBox}>{commands.join("\n")}</div>
          </div>
        )}

        {busy === "flash" && (
          <div className={styles.section}>
            <ProgressBar value={progress / 100} />
            <Text size={200}>{progress}%</Text>
          </div>
        )}

        {logs.length > 0 && (
          <div className={styles.section}>
            <Text weight="semibold">{t("flash.log_title", "操作日志")}</Text>
            <div className={styles.logBox}>{logs.join("\n")}</div>
          </div>
        )}

        <div className={styles.actions}>
          <Button
            appearance="secondary"
            className={styles.pill}
            icon={<LockOpen24Regular />}
            onClick={handleUnlock}
            disabled={busy !== null}
          >
            {t("flash.fb_unlock_btn", "解锁 Bootloader")}
          </Button>
          <Button
            appearance="primary"
            className={styles.pill}
            icon={busy === "flash" ? undefined : <Play24Regular />}
            onClick={handleFlash}
            disabled={busy !== null || selectedImages.length === 0}
          >
            {t("flash.fb_start", "开始线刷")}
          </Button>
          {logs.length > 0 && (
            <Button
              appearance="subtle"
              className={styles.pill}
              icon={<ArrowReset24Regular />}
              onClick={() => {
                setLogs([]);
                setProgress(0);
              }}
            >
              {t("common.clear", "清除")}
            </Button>
          )}
          {selectedImages.length > 0 && (
            <div className={styles.inlineHint}>
              <CheckmarkCircle24Regular style={{ color: "var(--colorPaletteGreenForeground1)" }} />
              <Text size={200}>{t("flash.fb_ready", "已就绪，请确认设备处于 Fastboot 模式")}</Text>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
};

export default FastbootFlashCard;
