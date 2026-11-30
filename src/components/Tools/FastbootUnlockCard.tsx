import React, { useEffect, useMemo, useState } from "react";
import {
  makeStyles,
  Card,
  Text,
  Button,
  Badge,
  RadioGroup,
  Radio,
  Tooltip,
} from "@fluentui/react-components";
import {
  Info24Regular,
  LockOpen24Regular,
  Search24Regular,
  Play24Regular,
  Copy24Regular,
  ArrowReset24Regular,
  Warning24Regular,
} from "@fluentui/react-icons";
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
  hint: {
    display: "flex",
    alignItems: "flex-start",
    gap: "8px",
    padding: "12px 14px",
    borderRadius: "var(--admt-radius-panel)",
    backgroundColor: "var(--colorNeutralBackground3)",
    border: "1px solid var(--colorNeutralStroke2)",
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
  steps: {
    margin: 0,
    paddingLeft: "20px",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  commandBox: {
    fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    fontSize: "12px",
    backgroundColor: "var(--colorNeutralBackground3)",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-panel)",
    padding: "10px 12px",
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
    maxHeight: "160px",
    overflow: "auto",
    whiteSpace: "pre-wrap",
    wordBreak: "break-all",
  },
  actions: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexWrap: "wrap",
  },
  pill: {
    borderRadius: "var(--admt-radius-pill)",
  },
  danger: {
    backgroundColor: "var(--colorPaletteRedBackground1)",
    border: "1px solid var(--colorPaletteRedBorder1)",
  },
});

type Brand = "oppo" | "oneplus" | "realme";
type Variant = "legacy" | "coloros16" | "mtk" | "deeptest" | "exploit" | "locked";

interface BrandProfile {
  variants: Variant[];
  hintKey: string;
  steps: Record<Variant, string[]>;
}

/** 每个品牌下再按机型类别拆分：步骤差异以 i18n key 描述，命令按类别生成 */
const PROFILES: Record<Brand, BrandProfile> = {
  oneplus: {
    variants: ["legacy", "coloros16", "mtk"],
    hintKey: "unlock.hint_oneplus",
    steps: {
      legacy: [
        "unlock.step_backup",
        "unlock.step_dev",
        "unlock.step_oem",
        "unlock.step_usb",
        "unlock.step_reboot_bootloader",
        "unlock.step_fastboot_unlock",
        "unlock.step_confirm_volume",
        "unlock.step_reboot",
      ],
      coloros16: [
        "unlock.step_backup",
        "unlock.step_dev",
        "unlock.step_oem",
        "unlock.step_deeptest_apply",
        "unlock.step_deeptest_wait",
        "unlock.step_deeptest_start",
        "unlock.step_fastboot_unlock",
        "unlock.step_confirm_volume",
        "unlock.step_reboot",
      ],
      mtk: [
        "unlock.step_backup",
        "unlock.step_dev",
        "unlock.step_oem",
        "unlock.step_usb",
        "unlock.step_reboot_bootloader",
        "unlock.step_fastboot_unlock",
        "unlock.step_confirm_mtk",
        "unlock.step_reboot",
      ],
      deeptest: [],
      exploit: [],
      locked: [],
    },
  },
  oppo: {
    variants: ["deeptest", "exploit", "locked"],
    hintKey: "unlock.hint_oppo",
    steps: {
      deeptest: [
        "unlock.step_backup",
        "unlock.step_dev",
        "unlock.step_oem",
        "unlock.step_deeptest_apply",
        "unlock.step_deeptest_wait_long",
        "unlock.step_deeptest_start",
        "unlock.step_fastboot_unlock",
        "unlock.step_confirm_volume",
        "unlock.step_reboot",
      ],
      exploit: ["unlock.step_exploit_notice", "unlock.step_exploit_risk"],
      locked: ["unlock.step_locked_notice", "unlock.step_locked_alt"],
      legacy: [],
      coloros16: [],
      mtk: [],
    },
  },
  realme: {
    variants: ["deeptest", "mtk", "locked"],
    hintKey: "unlock.hint_realme",
    steps: {
      deeptest: [
        "unlock.step_backup",
        "unlock.step_dev",
        "unlock.step_oem",
        "unlock.step_deeptest_apply",
        "unlock.step_deeptest_wait",
        "unlock.step_deeptest_start",
        "unlock.step_fastboot_unlock",
        "unlock.step_confirm_volume",
        "unlock.step_reboot",
      ],
      mtk: [
        "unlock.step_backup",
        "unlock.step_dev",
        "unlock.step_oem",
        "unlock.step_deeptest_apply",
        "unlock.step_deeptest_wait",
        "unlock.step_deeptest_start",
        "unlock.step_fastboot_unlock",
        "unlock.step_confirm_mtk",
        "unlock.step_reboot",
      ],
      locked: ["unlock.step_locked_notice", "unlock.step_locked_alt"],
      legacy: [],
      coloros16: [],
      exploit: [],
    },
  },
};

function buildCommands(variant: Variant): string[] {
  if (variant === "locked" || variant === "exploit") return [];
  const lines = ["adb reboot bootloader", "fastboot flashing unlock"];
  if (variant === "deeptest" || variant === "coloros16") lines.push("fastboot getvar unlocked");
  lines.push("fastboot reboot");
  return lines;
}

interface FastbootUnlockCardProps {
  device: DeviceInfo | null;
  brand: Brand;
  onFastbootRequired?: () => void;
}

const FastbootUnlockCard: React.FC<FastbootUnlockCardProps> = ({ device, brand, onFastbootRequired }) => {
  const styles = useStyles();
  const { t } = useTranslation();
  const { deviceService } = useDeviceService();
  const { setStatusBarMessage, clearStatusBarMessage } = useAppStore();

  const profile = PROFILES[brand];
  const [variant, setVariant] = useState<Variant>(profile.variants[0]);
  const [busy, setBusy] = useState<"enter" | "check" | "unlock" | "reboot" | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [status, setStatus] = useState("");

  const brandLabel = t(`unlock.brand_${brand}`, brand);
  const variantLabel = t(`unlock.variant_${variant}`, variant);
  const canOperate = variant !== "locked" && variant !== "exploit";
  const isFastboot = device?.mode === "fastboot" || device?.mode === "fastbootd";
  const isAdb = device?.mode === "sys" || device?.mode === "rec";

  const steps = useMemo(() => profile.steps[variant].map((key) => t(key)), [profile, variant, t]);
  const commands = useMemo(() => buildCommands(variant), [variant]);

  useEffect(() => {
    setVariant(PROFILES[brand].variants[0]);
    setLogs([]);
    setStatus("");
  }, [brand]);

  useEffect(() => {
    setStatusBarMessage({
      type: "warning",
      source: `tools:unlock-${brand}`,
      message: t("unlock.risk_warning"),
      duration: 0,
    });
    return () => clearStatusBarMessage(`tools:unlock-${brand}`);
  }, [brand, setStatusBarMessage, clearStatusBarMessage, t]);

  const appendLog = (line: string) => setLogs((prev) => [...prev, line]);

  const requireDevice = (mode: "adb" | "fastboot"): boolean => {
    if (!device) {
      setStatusBarMessage({ type: "warning", message: t("unlock.select_device_first", "请先选择设备") });
      return false;
    }
    if (mode === "adb" && !isAdb) {
      setStatusBarMessage({ type: "warning", message: t("unlock.need_adb_mode", "请先用数据线连接处于系统模式的设备") });
      return false;
    }
    if (mode === "fastboot" && !isFastboot) {
      onFastbootRequired?.();
      setStatusBarMessage({ type: "warning", message: t("unlock.need_fastboot_mode", "请先让设备进入 Fastboot 模式") });
      return false;
    }
    return true;
  };

  const run = async (
    kind: "enter" | "check" | "unlock" | "reboot",
    command: string,
    args: string[],
    useAdb: boolean
  ) => {
    if (!requireDevice(useAdb ? "adb" : "fastboot")) return;
    if (kind === "unlock") {
      const passed = await verifySecurityAction("fastbootFlash", t("unlock.confirm_unlock_title", "确认解锁 Bootloader"));
      if (!passed) return;
    }
    setBusy(kind);
    const line = `${useAdb ? "adb" : "fastboot"} ${command}${args.length ? ` ${args.join(" ")}` : ""}`;
    logService.info(`[FE] [unlock] ${brand}/${variant} 执行 ${line}`, "unlock");
    try {
      const result = useAdb
        ? await deviceService.executeAdbCommand(device!.serial, command, args, 30)
        : await deviceService.executeFastbootCommand(device!.serial, command, args, 30);
      appendLog(`>>> ${line}\n${result.output || ""}`);
      if (result.success) {
        setStatus(t("unlock.cmd_sent", "命令已发送"));
        if (kind === "unlock") {
          setStatusBarMessage({
            type: "success",
            message: t("flash.fb_unlock_sent", "解锁命令已发送，请在设备屏幕确认"),
          });
        }
      } else {
        setStatus(result.error || t("unlock.cmd_failed", "命令失败"));
        setStatusBarMessage({ type: "error", message: result.error || t("unlock.cmd_failed", "命令失败") });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      appendLog(`ERROR: ${msg}`);
      logService.error(`[FE] [unlock] ${line} 失败: ${msg}`, "unlock");
      setStatusBarMessage({ type: "error", message: msg });
    } finally {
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

  const hint = t(profile.hintKey, "");
  const variantHint = t(`unlock.hint_${variant}`, "");

  return (
    <Card className={styles.card}>
      <div className={styles.content}>
        <div className={styles.hint}>
          <Info24Regular style={{ color: "var(--colorNeutralForeground3)", flexShrink: 0 }} />
          <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>
            {hint}
          </Text>
        </div>

        <div className={styles.section}>
          <div className={styles.row}>
            <Text weight="semibold">{t("unlock.select_variant", "选择机型类别")}</Text>
            <Badge appearance="tint" color="brand">{brandLabel}</Badge>
          </div>
          <RadioGroup
            value={variant}
            onChange={(_, data) => {
              if (!data.value) return;
              setVariant(data.value as Variant);
              setLogs([]);
              setStatus("");
            }}
          >
            {profile.variants.map((item) => (
              <Radio key={item} value={item} label={t(`unlock.variant_${item}`, item)} />
            ))}
          </RadioGroup>
          {variantHint && (
            <div className={styles.hint}>
              {variant === "locked" || variant === "exploit" ? (
                <Warning24Regular style={{ color: "var(--colorPaletteRedForeground1)", flexShrink: 0 }} />
              ) : (
                <Info24Regular style={{ color: "var(--colorNeutralForeground3)", flexShrink: 0 }} />
              )}
              <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>{variantHint}</Text>
            </div>
          )}
        </div>

        <div className={styles.section}>
          <Text weight="semibold">{variantLabel} · {t("unlock.steps_title", "解锁步骤")}</Text>
          <ol className={styles.steps}>
            {steps.map((step, idx) => (
              <li key={idx}>
                <Text size={200}>{step}</Text>
              </li>
            ))}
          </ol>
        </div>

        {canOperate && (
          <div className={styles.section}>
            <div className={styles.row}>
              <Text weight="semibold">{t("unlock.commands_title", "命令预览")}</Text>
              <Button appearance="subtle" size="small" icon={<Copy24Regular />} onClick={handleCopy}>
                {t("flash.fb_copy", "复制")}
              </Button>
            </div>
            <div className={styles.commandBox}>{commands.join("\n")}</div>
          </div>
        )}

        {logs.length > 0 && (
          <div className={styles.section}>
            <div className={styles.row}>
              <Text weight="semibold">{t("flash.log_title", "操作日志")}</Text>
              <Button
                appearance="subtle"
                size="small"
                icon={<ArrowReset24Regular />}
                onClick={() => { setLogs([]); setStatus(""); }}
              >
                {t("common.clear", "清除")}
              </Button>
            </div>
            <div className={styles.logBox}>{logs.join("\n")}</div>
          </div>
        )}

        {status && <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>{status}</Text>}

        <div className={styles.actions}>
          {canOperate && (
            <>
              <Tooltip content={t("unlock.enter_tip", "在设备系统模式下发送 adb reboot bootloader")} relationship="label">
                <Button
                  appearance="secondary"
                  className={styles.pill}
                  icon={<Play24Regular />}
                  onClick={() => run("enter", "reboot", ["bootloader"], true)}
                  disabled={busy !== null || !isAdb}
                >
                  {t("unlock.enter_fastboot", "进入 Fastboot")}
                </Button>
              </Tooltip>
              <Button
                appearance="secondary"
                className={styles.pill}
                icon={<Search24Regular />}
                onClick={() => run("check", "getvar", ["unlocked"], false)}
                disabled={busy !== null || !isFastboot}
              >
                {t("unlock.check_status", "检测解锁状态")}
              </Button>
              <Button
                appearance="primary"
                className={`${styles.pill} ${styles.danger}`}
                icon={<LockOpen24Regular />}
                onClick={() => run("unlock", "flashing", ["unlock"], false)}
                disabled={busy !== null || !isFastboot}
              >
                {t("flash.fb_unlock_btn", "解锁 Bootloader")}
              </Button>
              <Button
                appearance="subtle"
                className={styles.pill}
                onClick={() => run("reboot", "reboot", [], false)}
                disabled={busy !== null || !isFastboot}
              >
                {t("unlock.reboot", "重启设备")}
              </Button>
            </>
          )}
        </div>
      </div>
    </Card>
  );
};

export default FastbootUnlockCard;
