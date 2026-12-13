import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  makeStyles,
  Text,
  Button,
  Badge,
  Spinner,
  TabList,
  Tab,
  Divider,
  Input,
  Dropdown,
  Option,
} from "@fluentui/react-components";
import {
  ArrowClockwise24Regular,
  Play24Regular,
  Warning24Regular,
  CheckmarkCircle24Regular,
  Info24Regular,
  Desktop24Regular,
  Wrench24Regular,
  UsbStick24Regular,
  Stop24Regular,
  Flash24Regular,
  FolderOpen24Regular,
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readDir } from "@tauri-apps/plugin-fs";
import {
  detectFlashDevice,
  checkFlashEnv,
  launchFlashTool,
  runFlashCli,
  stopFlashCli,
  onFlashCliLog,
  type FlashDetectResult,
  type FlashEnvReport,
  type FlashDeviceInfo,
  type FlashDriverStatus,
  type FlashToolStatus,
} from "../../services/deepFlashService";
import { logService } from "../../services/logService";

const useStyles = makeStyles({
  card: {
    height: "100%",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
    padding: "20px",
    backgroundColor: "var(--colorNeutralBackground1)",
    overflow: "auto",
  },
  statusBanner: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    padding: "14px 16px",
    borderRadius: "var(--admt-radius-panel)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground2)",
    flexShrink: 0,
  },
  statusBannerAlert: {
    backgroundColor: "var(--colorStatusWarningBackground1)",
    border: "1px solid var(--colorStatusWarningBorder1)",
    color: "var(--colorStatusWarningForeground1)",
  },
  statusBannerOk: {
    backgroundColor: "var(--colorStatusSuccessBackground1)",
    border: "1px solid var(--colorStatusSuccessBorder1)",
    color: "var(--colorStatusSuccessForeground1)",
  },
  subTabs: {
    flexShrink: 0,
    backgroundColor: "var(--colorNeutralBackground3)",
    borderRadius: "var(--admt-radius-tab)",
    padding: "3px 4px",
    display: "inline-flex",
    alignItems: "center",
    width: "fit-content",
    minHeight: "34px",
    border: "1px solid var(--colorNeutralStroke2)",
    "& .fui-Tab": {
      fontSize: "12px",
      padding: "5px 14px",
      minHeight: "28px",
      borderRadius: "calc(var(--admt-radius-tab) - 4px)",
      border: "none",
      fontWeight: 500,
      color: "var(--colorNeutralForeground2)",
      margin: "0 2px",
      "&[aria-selected='true']": {
        backgroundColor: "var(--colorNeutralBackground1)",
        color: "var(--colorBrandForeground1)",
        fontWeight: 600,
      },
    },
  },
  section: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    padding: "16px",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-control)",
    backgroundColor: "var(--colorNeutralBackground2)",
  },
  sectionHeader: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
  },
  envRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    padding: "6px 0",
  },
  envLabel: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    flex: 1,
    minWidth: 0,
  },
  toolActions: {
    display: "flex",
    gap: "8px",
    flexWrap: "wrap",
  },
  guideStep: {
    display: "flex",
    gap: "10px",
    alignItems: "flex-start",
  },
  stepNum: {
    flexShrink: 0,
    width: "22px",
    height: "22px",
    borderRadius: "50%",
    backgroundColor: "var(--colorNeutralBackground3)",
    color: "var(--colorNeutralForeground2)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "12px",
    fontWeight: 600,
    fontFamily: "ui-monospace, monospace",
  },
  stepText: {
    flex: 1,
    paddingTop: "2px",
  },
  hintLine: {
    display: "flex",
    gap: "8px",
    alignItems: "flex-start",
  },
  refreshRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
    flexShrink: 0,
  },
  wizardRow: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },
  wizardField: {
    flexShrink: 0,
    width: "96px",
    color: "var(--colorNeutralForeground2)",
  },
  wizardActions: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexWrap: "wrap",
  },
  wizardLog: {
    fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, "Cascadia Code", monospace',
    fontSize: "12px",
    lineHeight: 1.5,
    backgroundColor: "var(--colorNeutralBackground1)",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-control)",
    padding: "10px 12px",
    maxHeight: "220px",
    overflowY: "auto",
    whiteSpace: "pre-wrap",
    wordBreak: "break-all",
    color: "var(--colorNeutralForeground2)",
  },
});

type DeepFlashTab = "qcom" | "mtk" | "edl" | "mtkflash";
type WizardMode = "rawxml" | "write" | "erase" | "reset";
type MtkMode = "writeall" | "write" | "read" | "erase" | "reset";

const DeepFlashPanel: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();
  const [tab, setTab] = useState<DeepFlashTab>("qcom");
  const [detecting, setDetecting] = useState(false);
  const [envLoading, setEnvLoading] = useState(false);
  const [detect, setDetect] = useState<FlashDetectResult | null>(null);
  const [env, setEnv] = useState<FlashEnvReport | null>(null);
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [launchMsg, setLaunchMsg] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setDetecting(true);
    setEnvLoading(true);
    try {
      const [d, e] = await Promise.all([
        detectFlashDevice().catch(() => null),
        checkFlashEnv().catch(() => null),
      ]);
      setDetect(d);
      setEnv(e);
    } finally {
      setDetecting(false);
      setEnvLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // 多设备时按确定性排序：EDL/BROM 最确定，Preloader 次之，900E 最不确定（可能是诊断口）
  const kindPriority: Record<string, number> = {
    "qcom-edl": 0,
    "mtk-brom": 1,
    "mtk-preloader": 2,
    "qcom-900e": 3,
  };
  // present=false 表示注册表历史接入记录，当前不在线，不参与设备命中
  const presentDevices = (detect?.devices ?? []).filter((d) => d.present !== false);
  const historyDevices = (detect?.devices ?? []).filter((d) => d.present === false);
  const device: FlashDeviceInfo | null =
    [...presentDevices].sort(
      (a, b) => (kindPriority[a.kind] ?? 9) - (kindPriority[b.kind] ?? 9),
    )[0] ?? null;
  const isAlert = device?.kind === "qcom-900e";
  const isOk = !!device && !isAlert;

  const handleLaunch = async (toolId: string) => {
    setLaunchingId(toolId);
    setLaunchMsg(null);
    try {
      const msg = await launchFlashTool(toolId);
      setLaunchMsg(msg);
    } catch (e) {
      logService.error(`启动 ${toolId} 失败: ${e}`, "deepFlash");
      setLaunchMsg(t("flash.deep_launch_failed", "启动失败，请检查工具是否已安装"));
    } finally {
      setLaunchingId(null);
    }
  };

  // 设备状态横幅文案
  const bannerText = () => {
    if (detecting) return t("flash.deep_detecting", "正在扫描深刷设备…");
    if (!device) return t("flash.deep_no_device", "未检测到深刷设备");
    switch (device.kind) {
      case "qcom-edl":
        return t("flash.deep_qcom_edl", "检测到高通 9008 紧急下载模式");
      case "qcom-900e":
        return t(
          "flash.deep_qcom_900e",
          "检测到 Qualcomm 900E 接口（可能是诊断口 DIAG，也可能是部分机型的 EDL，需用工具握手确认）",
        );
      case "mtk-brom":
        return t("flash.deep_mtk_brom", "检测到 MTK BROM 深刷模式");
      case "mtk-preloader":
        return t("flash.deep_mtk_preloader", "检测到 MTK Preloader 模式");
      default:
        return t("flash.deep_no_device", "未检测到深刷设备");
    }
  };

  const renderEnvRow = (
    label: string,
    installed: boolean,
    path?: string | null,
  ) => (
    <div className={styles.envRow} key={label}>
      <div className={styles.envLabel}>
        {installed ? (
          <CheckmarkCircle24Regular
            style={{ color: "var(--colorStatusSuccessForeground1)" }}
          />
        ) : (
          <Info24Regular style={{ color: "var(--colorNeutralForeground3)" }} />
        )}
        <Text size={200}>{label}</Text>
        {path && installed && (
          <Text
            size={100}
            style={{
              color: "var(--colorNeutralForeground3)",
              fontFamily: "ui-monospace, monospace",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              maxWidth: "260px",
            }}
          >
            {path}
          </Text>
        )}
      </div>
      <Badge
        appearance="filled"
        color={installed ? "success" : "informative"}
        size="small"
      >
        {installed
          ? t("flash.deep_installed", "已安装")
          : t("flash.deep_not_installed", "未检测到")}
      </Badge>
    </div>
  );

  const renderToolAction = (tool: FlashToolStatus) => (
    <Button
      key={tool.id}
      size="small"
      appearance={tool.installed ? "secondary" : "outline"}
      icon={launchingId === tool.id ? <Spinner size="tiny" /> : <Play24Regular />}
      disabled={!tool.installed || launchingId !== null}
      onClick={() => handleLaunch(tool.id)}
    >
      {tool.label.split("（")[0]}
    </Button>
  );

  const guideStepsQcom = [
    t("flash.deep_qcom_step1", "系统可用时执行 adb reboot edl；或 fastboot 下执行 fastboot oem edl"),
    t("flash.deep_qcom_step2", "黑砖状态：使用深刷线（D+ 短接 GND）强制重启，或短接主板 EDL 测试点"),
    t("flash.deep_qcom_step3", "确认设备管理器出现 Qualcomm HS-USB QDLoader 9008 (COMx)"),
    t("flash.deep_qcom_step4", "建议使用主板后置 USB 2.0 直连，避免 Hub 与 USB 3.0 口"),
  ];

  const guideStepsMtk = [
    t("flash.deep_mtk_step1", "关机后按住音量+（或音量± 同按），插入 USB 2.0 数据线"),
    t("flash.deep_mtk_step2", "preloader 已损坏的设备插线自动进入 BROM；顽固机型需短接测试点"),
    t("flash.deep_mtk_step3", "确认设备管理器出现 MediaTek DA USB VCOM Port 或 Preloader USB VCOM Port"),
    t("flash.deep_mtk_step4", "驱动未装好会显示「未知设备」，请先安装 MTK VCOM 驱动"),
  ];

  const toolsForTab =
    env?.tools.filter((x) => x.target === tab || x.target === "both") ?? [];

  // ===== MTK BROM 线刷向导（受控集成 mtkclient） =====
  const [mtkMode, setMtkMode] = useState<MtkMode>("writeall");
  const [mtkToolPath, setMtkToolPath] = useState("");
  const [mtkPreloader, setMtkPreloader] = useState("");
  const [mtkPartition, setMtkPartition] = useState("");
  const [mtkImgPath, setMtkImgPath] = useState("");
  const [mtkDir, setMtkDir] = useState("");
  const [mtkSavePath, setMtkSavePath] = useState("");

  // 环境体检完成后自动填充探测到的 mtkclient 路径
  useEffect(() => {
    if (!mtkToolPath) {
      const found = env?.tools.find((x) => x.id === "mtkclient");
      if (found?.path) setMtkToolPath(found.path);
    }
  }, [env, mtkToolPath]);

  const mtkDevice =
    presentDevices.find(
      (d) => d.kind === "mtk-brom" || d.kind === "mtk-preloader",
    ) ?? null;

  const mtkArgs = useMemo((): string[] | null => {
    const pre = mtkPreloader ? ["--preloader", mtkPreloader] : [];
    if (mtkMode === "reset") return ["reset"];
    if (mtkMode === "writeall") return mtkDir ? [...pre, "wl", mtkDir] : null;
    if (mtkMode === "write") return mtkPartition && mtkImgPath ? [...pre, "w", mtkPartition, mtkImgPath] : null;
    if (mtkMode === "read") return mtkPartition && mtkSavePath ? [...pre, "r", mtkPartition, mtkSavePath] : null;
    return mtkPartition ? [...pre, "e", mtkPartition] : null;
  }, [mtkMode, mtkPreloader, mtkPartition, mtkImgPath, mtkDir, mtkSavePath]);

  const mtkModeLabel =
    mtkMode === "writeall"
      ? t("flash.deep_mtkflash_mode_writeall", "整包写入镜像目录 (wl)")
      : mtkMode === "write"
        ? t("flash.deep_mtkflash_mode_write", "写入单分区镜像 (w)")
        : mtkMode === "read"
          ? t("flash.deep_mtkflash_mode_read", "读出分区备份 (r)")
          : mtkMode === "erase"
            ? t("flash.deep_mtkflash_mode_erase", "擦除分区 (e)")
            : t("flash.deep_mtkflash_mode_reset", "重启设备 (reset)");

  // ===== 9008 线刷向导（受控集成 bkerler/edl） =====
  const [edlMode, setEdlMode] = useState<WizardMode>("rawxml");
  const [edlToolPath, setEdlToolPath] = useState("");
  const [edlProgPath, setEdlProgPath] = useState("");
  const [edlXmlDir, setEdlXmlDir] = useState("");
  // qfil 需要分别指定 rawprogram / patch 清单与镜像目录
  const [edlRawprogramPath, setEdlRawprogramPath] = useState("");
  const [edlPatchPath, setEdlPatchPath] = useState("");
  const [edlPartition, setEdlPartition] = useState("");
  const [edlImgPath, setEdlImgPath] = useState("");
  const [cliRunning, setCliRunning] = useState(false);
  const [cliLogs, setCliLogs] = useState("");
  const [cliResultMsg, setCliResultMsg] = useState<string | null>(null);

  // 环境体检完成后自动填充探测到的 edl 路径
  useEffect(() => {
    if (!edlToolPath) {
      const found = env?.tools.find((x) => x.id === "edl");
      if (found?.path) setEdlToolPath(found.path);
    }
  }, [env, edlToolPath]);

  // 订阅 edl 实时输出
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    onFlashCliLog((line) => {
      setCliLogs((prev) => (prev ? `${prev}\n${line}` : line));
    })
      .then((u) => {
        if (disposed) u();
        else unlisten = u;
      })
      .catch((err) => logService.debug('注册深刷日志监听失败', 'DeepFlashPanel', String(err)));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const edlArgs = useMemo((): string[] | null => {
    if (edlMode === "reset") return ["reset"];
    if (!edlProgPath) return null;
    // bkerler/edl 的 rawxml 只接受一段 XML 字符串，整包刷写必须用 qfil：
    // edl --loader <firehose> qfil <rawprogram*.xml> <patch*.xml> <镜像目录>
    if (edlMode === "rawxml") {
      return edlXmlDir && edlRawprogramPath && edlPatchPath
        ? ["--loader", edlProgPath, "qfil", edlRawprogramPath, edlPatchPath, edlXmlDir]
        : null;
    }
    if (edlMode === "write") return edlPartition && edlImgPath ? ["--loader", edlProgPath, "w", edlPartition, edlImgPath] : null;
    return edlPartition ? ["--loader", edlProgPath, "e", edlPartition] : null;
  }, [edlMode, edlProgPath, edlXmlDir, edlRawprogramPath, edlPatchPath, edlPartition, edlImgPath]);

  const handleStartCli = async (toolId: "edl" | "mtk", args: string[], toolPath: string) => {
    if (!args.length || cliRunning) return;
    setCliRunning(true);
    setCliLogs("");
    setCliResultMsg(null);
    logService.logInfo(`启动深刷 CLI ${toolId}: ${args.join(" ")}`, "deepFlash");
    try {
      const result = await runFlashCli(toolId, args, toolPath || null);
      if (result.success) {
        setCliResultMsg(t("flash.deep_wizard_done", "执行完成"));
      } else {
        setCliResultMsg(
          t("flash.deep_wizard_failed", "执行失败") +
            (result.error ? `: ${result.error}` : `: exit ${result.exitCode ?? "?"}`),
        );
      }
    } catch (e) {
      setCliResultMsg(t("flash.deep_wizard_failed", "执行失败") + `: ${e}`);
    } finally {
      setCliRunning(false);
    }
  };

  const handleStopCli = async () => {
    try {
      await stopFlashCli();
    } catch {
      // 状态栏提示由 service 层日志承载
    }
  };

  const pickEdlFile = async (filterName: string, extensions: string[], onPick: (p: string) => void) => {
    const res = await open({ multiple: false, filters: [{ name: filterName, extensions }] });
    if (res && typeof res === "string") onPick(res);
  };

  const edlModeLabel =
    edlMode === "rawxml"
      ? t("flash.deep_wizard_mode_rawxml", "整包刷写 (rawprogram XML)")
      : edlMode === "write"
        ? t("flash.deep_wizard_mode_write", "写入单分区镜像")
        : edlMode === "erase"
          ? t("flash.deep_wizard_mode_erase", "擦除分区")
          : t("flash.deep_wizard_mode_reset", "重启设备");

  return (
    <div className={styles.card}>
      {/* 设备状态横幅 */}
      <div
        className={`${styles.statusBanner} ${
          isAlert ? styles.statusBannerAlert : isOk ? styles.statusBannerOk : ""
        }`}
      >
        {detecting ? (
          <Spinner size="tiny" />
        ) : isAlert ? (
          <Warning24Regular />
        ) : isOk ? (
          <UsbStick24Regular />
        ) : (
          <Desktop24Regular />
        )}
        <Text weight="semibold" size={300}>
          {bannerText()}
        </Text>
        {device && (
          <Text
            size={100}
            style={{
              marginLeft: "auto",
              fontFamily: "ui-monospace, monospace",
              opacity: 0.7,
            }}
          >
            {device.vid}:{device.pid}
          </Text>
        )}
      </div>

      {/* 历史接入提示：注册表回退命中但当前不在线 */}
      {!detecting && !device && historyDevices.length > 0 && (
        <Text size={100} className={styles.hintLine}>
          {t(
            "flash.deep_history_hint",
            "检测到 {{count}} 条历史接入记录，设备当前不在线；请重新插线或短接进入深刷模式",
            { count: historyDevices.length },
          )}
        </Text>
      )}

      {/* 900E 专项提示 */}
      {isAlert && (
        <div
          className={styles.section}
          style={{
            borderColor: "var(--colorStatusDangerBorder1)",
            backgroundColor: "var(--colorStatusDangerBackground1)",
          }}
        >
          <div className={styles.sectionHeader}>
            <Warning24Regular
              style={{ color: "var(--colorStatusDangerForeground1)" }}
            />
            <Text weight="semibold">
              {t("flash.deep_900e_title", "900E 接口处理指引（先用 QFIL / edl 握手确认是否为 EDL）")}
            </Text>
          </div>
          <div className={styles.guideStep}>
            <div className={styles.stepNum}>1</div>
            <Text size={200} className={styles.stepText}>
              {t(
                "flash.deep_900e_s1",
                "深刷线短接 D+ 与 GND 后强制重启（音量+ 电源 20 秒或断电池），重新枚举 9008",
              )}
            </Text>
          </div>
          <div className={styles.guideStep}>
            <div className={styles.stepNum}>2</div>
            <Text size={200} className={styles.stepText}>
              {t(
                "flash.deep_900e_s2",
                "eMMC 机型：断电 → 短接 DAT0 到地 → 接电 → 松开",
              )}
            </Text>
          </div>
          <div className={styles.guideStep}>
            <div className={styles.stepNum}>3</div>
            <Text size={200} className={styles.stepText}>
              {t(
                "flash.deep_900e_s3",
                "UFS 机型需短接 CLK 测试点，难度较高，建议转厂商售后",
              )}
            </Text>
          </div>
        </div>
      )}

      {/* 高通 / MTK 切换 */}
      <TabList
        className={styles.subTabs}
        selectedValue={tab}
        onTabSelect={(_, data) => setTab(data.value as DeepFlashTab)}
      >
        <Tab value="qcom">
          {t("flash.deep_tab_qcom", "高通 9008 (EDL)")}
        </Tab>
        <Tab value="mtk">{t("flash.deep_tab_mtk", "MTK 深刷 (BROM)")}</Tab>
        <Tab value="edl">{t("flash.deep_wizard_tab", "9008 线刷")}</Tab>
        <Tab value="mtkflash">{t("flash.deep_mtkflash_tab", "MTK 线刷")}</Tab>
      </TabList>

      {/* 9008 线刷向导 */}
      {tab === "edl" && (
        <div className={styles.section}>
          <div className={styles.sectionHeader}>
            <Flash24Regular />
            <Text weight="semibold">
              {t("flash.deep_wizard_title", "9008 线刷向导（bkerler/edl）")}
            </Text>
            <Badge
              appearance="tint"
              color={
                device?.kind === "qcom-edl"
                  ? "success"
                  : device?.kind === "qcom-900e"
                    ? "warning"
                    : "informative"
              }
            >
              {device?.kind === "qcom-edl"
                ? t("flash.deep_wizard_device_ready", "9008 已连接")
                : device?.kind === "qcom-900e"
                  ? t("flash.deep_wizard_device_900e", "900E 接口（需握手确认）")
                  : t("flash.deep_wizard_device_missing", "未检测到 9008 设备")}
            </Badge>
          </div>

          <Text size={100} className={styles.hintLine}>
            {t(
              "flash.deep_wizard_notice",
              "需要机型对应的 Firehose Programmer 与 bkerler/edl（pip install edl），文件请自备；刷机有变砖风险，请确认后再执行",
            )}
          </Text>

          <div className={styles.wizardRow}>
            <Text size={200} className={styles.wizardField}>
              {t("flash.deep_wizard_tool", "edl 工具")}
            </Text>
            <Input
              size="small"
              style={{ flex: 1 }}
              value={edlToolPath}
              onChange={(_, data) => setEdlToolPath(data.value)}
              placeholder={t("flash.deep_wizard_tool_placeholder", "已自动探测；也可手动指定 edl 可执行文件路径")}
            />
            <Button
              size="small"
              appearance="secondary"
              icon={<FolderOpen24Regular />}
              onClick={() => pickEdlFile("edl 可执行文件", ["exe", "py", "bat"], setEdlToolPath)}
            >
              {t("flash.deep_wizard_pick", "选择")}
            </Button>
          </div>

          {edlMode !== "reset" && (
            <div className={styles.wizardRow}>
              <Text size={200} className={styles.wizardField}>
                {t("flash.deep_wizard_prog", "Programmer")}
              </Text>
              <Input
                size="small"
                style={{ flex: 1 }}
                value={edlProgPath}
                onChange={(_, data) => setEdlProgPath(data.value)}
                placeholder="prog_emmc_firehose_xxx.mbn"
              />
              <Button
                size="small"
                appearance="secondary"
                icon={<FolderOpen24Regular />}
                onClick={() =>
                  pickEdlFile("Firehose Programmer", ["mbn", "elf", "bin"], setEdlProgPath)
                }
              >
                {t("flash.deep_wizard_pick", "选择")}
              </Button>
            </div>
          )}

          <div className={styles.wizardRow}>
            <Text size={200} className={styles.wizardField}>
              {t("flash.deep_wizard_mode", "操作")}
            </Text>
            <Dropdown
              style={{ flex: 1 }}
              value={edlModeLabel}
              onOptionSelect={(_, data) => setEdlMode(data.optionValue as WizardMode)}
            >
              <Option value="rawxml">{t("flash.deep_wizard_mode_rawxml", "整包刷写 (qfil / rawprogram XML)")}</Option>
              <Option value="write">{t("flash.deep_wizard_mode_write", "写入单分区镜像")}</Option>
              <Option value="erase">{t("flash.deep_wizard_mode_erase", "擦除分区")}</Option>
              <Option value="reset">{t("flash.deep_wizard_mode_reset", "重启设备")}</Option>
            </Dropdown>
          </div>

          {edlMode === "rawxml" && (
            <div className={styles.wizardRow}>
              <Text size={200} className={styles.wizardField}>
                {t("flash.deep_wizard_xml", "刷机包目录")}
              </Text>
              <Input
                size="small"
                style={{ flex: 1 }}
                value={edlXmlDir}
                onChange={(_, data) => setEdlXmlDir(data.value)}
                placeholder={t("flash.deep_wizard_xml_hint", "rawprogram0.xml / patch0.xml 所在目录")}
              />
              <Button
                size="small"
                appearance="secondary"
                icon={<FolderOpen24Regular />}
                onClick={async () => {
                  const res = await open({ directory: true, multiple: false });
                  if (!res || typeof res !== "string") return;
                  setEdlXmlDir(res);
                  // 选目录后自动定位 rawprogram*.xml / patch*.xml，减少手工路径输入
                  try {
                    const entries = await readDir(res);
                    const join = (name: string) =>
                      `${res.replace(/[\\/]+$/, "")}${/^[A-Za-z]:/.test(res) ? "\\" : "/"}${name}`;
                    const raw = entries.find((e) => /^rawprogram.*\.xml$/i.test(e.name));
                    const patch = entries.find((e) => /^patch.*\.xml$/i.test(e.name));
                    if (raw) setEdlRawprogramPath(join(raw.name));
                    if (patch) setEdlPatchPath(join(patch.name));
                  } catch (e) {
                    logService.warn("扫描刷机包目录失败", "deepFlash", { error: String(e) });
                  }
                }}
              >
                {t("flash.deep_wizard_pick", "选择")}
              </Button>
            </div>
          )}

          {edlMode === "rawxml" && (
            <>
              <div className={styles.wizardRow}>
                <Text size={200} className={styles.wizardField}>
                  rawprogram
                </Text>
                <Input
                  size="small"
                  style={{ flex: 1 }}
                  value={edlRawprogramPath}
                  onChange={(_, data) => setEdlRawprogramPath(data.value)}
                  placeholder="rawprogram0.xml"
                />
                <Button
                  size="small"
                  appearance="secondary"
                  icon={<FolderOpen24Regular />}
                  onClick={async () => {
                    const res = await open({ directory: false, multiple: false, filters: [{ name: "XML", extensions: ["xml"] }] });
                    if (res && typeof res === "string") setEdlRawprogramPath(res);
                  }}
                >
                  {t("flash.deep_wizard_pick", "选择")}
                </Button>
              </div>
              <div className={styles.wizardRow}>
                <Text size={200} className={styles.wizardField}>
                  patch
                </Text>
                <Input
                  size="small"
                  style={{ flex: 1 }}
                  value={edlPatchPath}
                  onChange={(_, data) => setEdlPatchPath(data.value)}
                  placeholder="patch0.xml"
                />
                <Button
                  size="small"
                  appearance="secondary"
                  icon={<FolderOpen24Regular />}
                  onClick={async () => {
                    const res = await open({ directory: false, multiple: false, filters: [{ name: "XML", extensions: ["xml"] }] });
                    if (res && typeof res === "string") setEdlPatchPath(res);
                  }}
                >
                  {t("flash.deep_wizard_pick", "选择")}
                </Button>
              </div>
            </>
          )}

          {(edlMode === "write" || edlMode === "erase") && (
            <div className={styles.wizardRow}>
              <Text size={200} className={styles.wizardField}>
                {t("flash.deep_wizard_partition", "分区名")}
              </Text>
              <Input
                size="small"
                style={{ flex: 1 }}
                value={edlPartition}
                onChange={(_, data) => setEdlPartition(data.value)}
                placeholder="boot / recovery / system ..."
              />
            </div>
          )}

          {edlMode === "write" && (
            <div className={styles.wizardRow}>
              <Text size={200} className={styles.wizardField}>
                {t("flash.deep_wizard_img", "镜像文件")}
              </Text>
              <Input
                size="small"
                style={{ flex: 1 }}
                value={edlImgPath}
                onChange={(_, data) => setEdlImgPath(data.value)}
                placeholder="boot.img"
              />
              <Button
                size="small"
                appearance="secondary"
                icon={<FolderOpen24Regular />}
                onClick={() =>
                  pickEdlFile("镜像文件", ["img", "bin", "raw"], setEdlImgPath)
                }
              >
                {t("flash.deep_wizard_pick", "选择")}
              </Button>
            </div>
          )}

          <div className={styles.wizardActions}>
            <Button
              appearance="primary"
              icon={cliRunning ? <Spinner size="tiny" /> : <Play24Regular />}
              onClick={() => handleStartCli("edl", edlArgs, edlToolPath)}
              disabled={cliRunning || !edlArgs}
            >
              {cliRunning ? t("flash.deep_wizard_running", "执行中...") : t("flash.deep_wizard_start", "开始执行")}
            </Button>
            <Button
              appearance="secondary"
              icon={<Stop24Regular />}
              onClick={handleStopCli}
              disabled={!cliRunning}
            >
              {t("flash.deep_wizard_stop", "终止")}
            </Button>
            {cliResultMsg && <Text size={200}>{cliResultMsg}</Text>}
          </div>

          {cliLogs && <div className={styles.wizardLog}>{cliLogs}</div>}
        </div>
      )}

      {/* MTK BROM 线刷向导 */}
      {tab === "mtkflash" && (
        <div className={styles.section}>
          <div className={styles.sectionHeader}>
            <Flash24Regular />
            <Text weight="semibold">
              {t("flash.deep_mtkflash_title", "MTK BROM 线刷向导（mtkclient）")}
            </Text>
            <Badge
              appearance="tint"
              color={mtkDevice?.kind === "mtk-brom" ? "success" : "informative"}
            >
              {mtkDevice?.kind === "mtk-brom"
                ? t("flash.deep_mtkflash_device_brom", "BROM 已连接")
                : mtkDevice?.kind === "mtk-preloader"
                  ? t("flash.deep_mtkflash_device_preloader", "Preloader 已连接")
                  : t("flash.deep_mtkflash_device_missing", "未检测到 MTK 深刷设备")}
            </Badge>
          </div>

          <Text size={100} className={styles.hintLine}>
            {t(
              "flash.deep_mtkflash_notice",
              "需要 bkerler/mtkclient（pip install mtkclient）与 MTK VCOM/libusb 驱动；Preloader 可选（留空使用设备自带的）；刷机有变砖风险，请确认后再执行",
            )}
          </Text>

          <div className={styles.wizardRow}>
            <Text size={200} className={styles.wizardField}>
              {t("flash.deep_mtkflash_tool", "mtkclient")}
            </Text>
            <Input
              size="small"
              style={{ flex: 1 }}
              value={mtkToolPath}
              onChange={(_, data) => setMtkToolPath(data.value)}
              placeholder={t("flash.deep_mtkflash_tool_placeholder", "已自动探测；也可手动指定 mtk 可执行文件路径")}
            />
            <Button
              size="small"
              appearance="secondary"
              icon={<FolderOpen24Regular />}
              onClick={() => pickEdlFile("mtkclient 可执行文件", ["exe", "py", "bat"], setMtkToolPath)}
            >
              {t("flash.deep_wizard_pick", "选择")}
            </Button>
          </div>

          {mtkMode !== "reset" && (
            <div className={styles.wizardRow}>
              <Text size={200} className={styles.wizardField}>
                {t("flash.deep_mtkflash_prog", "Preloader（可选）")}
              </Text>
              <Input
                size="small"
                style={{ flex: 1 }}
                value={mtkPreloader}
                onChange={(_, data) => setMtkPreloader(data.value)}
                placeholder={t("flash.deep_mtkflash_prog_hint", "留空则使用设备自带的 preloader")}
              />
              <Button
                size="small"
                appearance="secondary"
                icon={<FolderOpen24Regular />}
                onClick={() => pickEdlFile("Preloader", ["bin", "img", "elf"], setMtkPreloader)}
              >
                {t("flash.deep_wizard_pick", "选择")}
              </Button>
            </div>
          )}

          <div className={styles.wizardRow}>
            <Text size={200} className={styles.wizardField}>
              {t("flash.deep_mtkflash_mode", "操作")}
            </Text>
            <Dropdown
              style={{ flex: 1 }}
              value={mtkModeLabel}
              onOptionSelect={(_, data) => setMtkMode(data.optionValue as MtkMode)}
            >
              <Option value="writeall">{t("flash.deep_mtkflash_mode_writeall", "整包写入镜像目录 (wl)")}</Option>
              <Option value="write">{t("flash.deep_mtkflash_mode_write", "写入单分区镜像 (w)")}</Option>
              <Option value="read">{t("flash.deep_mtkflash_mode_read", "读出分区备份 (r)")}</Option>
              <Option value="erase">{t("flash.deep_mtkflash_mode_erase", "擦除分区 (e)")}</Option>
              <Option value="reset">{t("flash.deep_mtkflash_mode_reset", "重启设备 (reset)")}</Option>
            </Dropdown>
          </div>

          {mtkMode === "writeall" && (
            <div className={styles.wizardRow}>
              <Text size={200} className={styles.wizardField}>
                {t("flash.deep_mtkflash_dir", "镜像目录")}
              </Text>
              <Input
                size="small"
                style={{ flex: 1 }}
                value={mtkDir}
                onChange={(_, data) => setMtkDir(data.value)}
                placeholder={t("flash.deep_mtkflash_dir_hint", "按分区名命名的镜像文件所在目录")}
              />
              <Button
                size="small"
                appearance="secondary"
                icon={<FolderOpen24Regular />}
                onClick={async () => {
                  const res = await open({ directory: true, multiple: false });
                  if (res && typeof res === "string") setMtkDir(res);
                }}
              >
                {t("flash.deep_wizard_pick", "选择")}
              </Button>
            </div>
          )}

          {(mtkMode === "write" || mtkMode === "read" || mtkMode === "erase") && (
            <div className={styles.wizardRow}>
              <Text size={200} className={styles.wizardField}>
                {t("flash.deep_mtkflash_partition", "分区名")}
              </Text>
              <Input
                size="small"
                style={{ flex: 1 }}
                value={mtkPartition}
                onChange={(_, data) => setMtkPartition(data.value)}
                placeholder="preloader / lk / boot / system ..."
              />
            </div>
          )}

          {mtkMode === "write" && (
            <div className={styles.wizardRow}>
              <Text size={200} className={styles.wizardField}>
                {t("flash.deep_mtkflash_img", "镜像文件")}
              </Text>
              <Input
                size="small"
                style={{ flex: 1 }}
                value={mtkImgPath}
                onChange={(_, data) => setMtkImgPath(data.value)}
                placeholder="boot.img"
              />
              <Button
                size="small"
                appearance="secondary"
                icon={<FolderOpen24Regular />}
                onClick={() => pickEdlFile("镜像文件", ["img", "bin", "raw"], setMtkImgPath)}
              >
                {t("flash.deep_wizard_pick", "选择")}
              </Button>
            </div>
          )}

          {mtkMode === "read" && (
            <div className={styles.wizardRow}>
              <Text size={200} className={styles.wizardField}>
                {t("flash.deep_mtkflash_save", "保存路径")}
              </Text>
              <Input
                size="small"
                style={{ flex: 1 }}
                value={mtkSavePath}
                onChange={(_, data) => setMtkSavePath(data.value)}
                placeholder="backup.img"
              />
              <Button
                size="small"
                appearance="secondary"
                icon={<FolderOpen24Regular />}
                onClick={async () => {
                  const res = await save({
                    filters: [{ name: "镜像文件", extensions: ["img"] }],
                  });
                  if (res && typeof res === "string") setMtkSavePath(res);
                }}
              >
                {t("flash.deep_wizard_pick", "选择")}
              </Button>
            </div>
          )}

          <div className={styles.wizardActions}>
            <Button
              appearance="primary"
              icon={cliRunning ? <Spinner size="tiny" /> : <Play24Regular />}
              onClick={() => handleStartCli("mtk", mtkArgs, mtkToolPath)}
              disabled={cliRunning || !mtkArgs}
            >
              {cliRunning ? t("flash.deep_wizard_running", "执行中...") : t("flash.deep_wizard_start", "开始执行")}
            </Button>
            <Button
              appearance="secondary"
              icon={<Stop24Regular />}
              onClick={handleStopCli}
              disabled={!cliRunning}
            >
              {t("flash.deep_wizard_stop", "终止")}
            </Button>
            {cliResultMsg && <Text size={200}>{cliResultMsg}</Text>}
          </div>

          {cliLogs && <div className={styles.wizardLog}>{cliLogs}</div>}
        </div>
      )}

      {/* 环境体检 */}
      <div className={styles.section}>
        <div className={styles.refreshRow}>
          <div className={styles.sectionHeader}>
            <Wrench24Regular />
            <Text weight="semibold">
              {t("flash.deep_env_title", "环境体检")}
            </Text>
          </div>
          <Button
            size="small"
            appearance="subtle"
            icon={<ArrowClockwise24Regular />}
            disabled={detecting || envLoading}
            onClick={refresh}
          >
            {t("flash.deep_refresh", "刷新")}
          </Button>
        </div>

        <Divider />

        <Text size={100} weight="semibold">
          {t("flash.deep_drivers", "驱动状态")}
        </Text>
        {envLoading && !env ? (
          <Spinner size="tiny" />
        ) : (
          env?.drivers
            .filter((d) =>
              tab === "qcom"
                ? d.id.startsWith("qcom")
                : d.id.startsWith("mtk"),
            )
            .map((d: FlashDriverStatus) =>
              renderEnvRow(d.label, d.installed),
            )
        )}

        <Divider />

        <Text size={100} weight="semibold">
          {t("flash.deep_tools", "外部工具")}
        </Text>
        {envLoading && !env ? (
          <Spinner size="tiny" />
        ) : (
          toolsForTab.map((x: FlashToolStatus) =>
            renderEnvRow(x.label, x.installed, x.path),
          )
        )}

        {toolsForTab.length > 0 && (
          <>
            <Divider />
            <div className={styles.toolActions}>
              {toolsForTab.map(renderToolAction)}
            </div>
            {launchMsg && (
              <Text size={200} style={{ color: "var(--colorBrandForeground1)" }}>
                {launchMsg}
              </Text>
            )}
          </>
        )}
      </div>

      {/* 进入模式引导 */}
      <div className={styles.section}>
        <div className={styles.sectionHeader}>
          <Info24Regular />
          <Text weight="semibold">
            {t("flash.deep_guide_title", "进入模式指引")}
          </Text>
        </div>
        {(tab === "qcom" ? guideStepsQcom : guideStepsMtk).map((s, i) => (
          <div className={styles.guideStep} key={i}>
            <div className={styles.stepNum}>{i + 1}</div>
            <Text size={200} className={styles.stepText}>
              {s}
            </Text>
          </div>
        ))}
        <div className={styles.hintLine}>
          <Info24Regular
            style={{ color: "var(--colorNeutralForeground3)", flexShrink: 0 }}
          />
          <Text size={100} style={{ color: "var(--colorNeutralForeground3)" }}>
            {t(
              "flash.deep_zero_write_hint",
              "当前为检测与引导阶段，不会读写设备字库。分区级刷写将在后续版本开放。",
            )}
          </Text>
        </div>
      </div>
    </div>
  );
};

export default DeepFlashPanel;
