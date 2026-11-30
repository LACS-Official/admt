import React, { useEffect, useState } from "react";
import {
  makeStyles,
  Card,
  Text,
  Button,
  Badge,
  Input,
  Spinner,
  ProgressBar,
} from "@fluentui/react-components";
import {
  Folder24Regular,
  Open24Regular,
  Info24Regular,
  CheckmarkCircle24Regular,
  ErrorCircle24Regular,
  ArrowDownload24Regular,
} from "@fluentui/react-icons";
import { open } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import {
  parseFlashPackage,
  decryptOppoPackage,
  type FlashPackageParseResult,
  type OppoDecryptResult,
} from "../../services/flashPackageService";
import { logService } from "../../services/logService";
import { useAppStore } from "../../stores/appStore";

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
  infoBox: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    padding: "12px 14px",
    borderRadius: "var(--admt-radius-panel)",
    backgroundColor: "var(--colorNeutralBackground3)",
    border: "1px solid var(--colorNeutralStroke2)",
  },
  productGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    gap: "10px",
    "@media (max-width: 720px)": {
      gridTemplateColumns: "1fr",
    },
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

interface OppoFlashCardProps {
  brand: "oppo" | "oneplus" | "realme";
}

const OppoFlashCard: React.FC<OppoFlashCardProps> = ({ brand }) => {
  const styles = useStyles();
  const { t } = useTranslation();
  const { setCurrentView, setStatusBarMessage } = useAppStore();

  const [packagePath, setPackagePath] = useState("");
  const [outputDir, setOutputDir] = useState("");
  const [parseResult, setParseResult] = useState<FlashPackageParseResult | null>(null);
  const [decryptResult, setDecryptResult] = useState<OppoDecryptResult | null>(null);
  const [busy, setBusy] = useState<"parse" | "decrypt" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const brandLabel =
    brand === "oppo"
      ? t("flash.brand_oppo", "OPPO")
      : brand === "oneplus"
        ? t("flash.brand_oneplus", "一加")
        : t("flash.brand_realme", "真我");

  useEffect(() => {
    invoke<string>("get_downloads_directory")
      .then(setOutputDir)
      .catch(() => setOutputDir(""));
  }, []);

  useEffect(() => {
    setPackagePath("");
    setParseResult(null);
    setDecryptResult(null);
    setErrorMsg(null);
  }, [brand]);

  const pickPackage = async () => {
    const res = await open({
      multiple: false,
      filters: [
        {
          name: t("flash.pkg_filter_name", "线刷包"),
          extensions: ["ofp", "ops", "zip", "tar"],
        },
      ],
    });
    if (!res || typeof res !== "string") return;

    setPackagePath(res);
    setDecryptResult(null);
    setErrorMsg(null);
    setParseResult(null);
    setBusy("parse");
    logService.info(`[FE] [fullFlash] 解析线刷包 ${res}`, "fullFlash");
    try {
      const parsed = await parseFlashPackage(res);
      setParseResult(parsed);
      logService.info(
        `[FE] [fullFlash] 包类型 ${parsed.packageType}，条目 ${parsed.entries.length}`,
        "fullFlash",
      );
      if (parsed.entries.length === 0) {
        setStatusBarMessage({
          type: "warning",
          message: t("flash.pkg_parse_empty", "未识别到包内条目，请确认文件为官方线刷包"),
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
      logService.error(`[FE] [fullFlash] 解析失败: ${msg}`, "fullFlash");
    } finally {
      setBusy(null);
    }
  };

  const handleDecrypt = async () => {
    if (!packagePath || !outputDir) {
      setStatusBarMessage({
        type: "warning",
        message: t("flash.pkg_need_path", "请先选择线刷包与输出目录"),
      });
      return;
    }
    setBusy("decrypt");
    setErrorMsg(null);
    setDecryptResult(null);
    logService.info(
      `[FE] [fullFlash] 解密解包 ${brandLabel} 包 ${packagePath} -> ${outputDir}`,
      "fullFlash",
    );
    try {
      const result = await decryptOppoPackage(packagePath, outputDir);
      setDecryptResult(result);
      logService.info(
        `[FE] [fullFlash] 解包完成 programmer=${result.programmers.length} rawprogram=${result.rawprogramXmls.length} image=${result.images.length}`,
        "fullFlash",
      );
      setStatusBarMessage({
        type: "success",
        message: t("flash.pkg_decrypt_done", "解包完成，产物可用于 9008 线刷向导"),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
      logService.error(`[FE] [fullFlash] 解包失败: ${msg}`, "fullFlash");
      setStatusBarMessage({
        type: "error",
        message: `${t("flash.pkg_decrypt_fail", "解包失败")}: ${msg}`,
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className={styles.card}>
      <div className={styles.content}>
        <div className={styles.inlineHint}>
          <Info24Regular style={{ color: "var(--colorNeutralForeground3)", flexShrink: 0 }} />
          <Text size={200} style={{ color: "var(--colorNeutralForeground3)" }}>
            {t(
              "flash.pkg_brand_hint",
              "{{brand}} 线刷包为加密容器，解密解包后可载入「深度刷机 → 9008 线刷向导」完成刷写。需要本机已安装 Python 与 oppo_decrypt 解包脚本。",
              { brand: brandLabel },
            )}
          </Text>
        </div>

        <div className={styles.section}>
          <Text weight="semibold">{t("flash.pkg_step1", "1. 选择线刷包")}</Text>
          <div className={styles.row}>
            <Button
              appearance="outline"
              className={styles.pill}
              icon={<Folder24Regular />}
              onClick={pickPackage}
              disabled={busy !== null}
            >
              {t("flash.pkg_select_file", "选择线刷包文件")}
            </Button>
            {packagePath && (
              <Text className={styles.pathText} title={packagePath} size={200}>
                {packagePath}
              </Text>
            )}
          </div>
          {parseResult && (
            <div className={styles.infoBox}>
              <div className={styles.row}>
                <Badge appearance="tint" color="brand">
                  {parseResult.packageType}
                </Badge>
                <Text size={200}>
                  {t("flash.pkg_entries", "包内条目")}: {parseResult.entries.length}
                </Text>
                {parseResult.needsDecrypt && (
                  <Badge appearance="outline" color="warning">
                    {t("flash.pkg_need_decrypt", "需解密")}
                  </Badge>
                )}
              </div>
              <Text size={100} style={{ color: "var(--colorNeutralForeground3)" }}>
                {parseResult.entries.slice(0, 6).join(" · ")}
                {parseResult.entries.length > 6 ? " …" : ""}
              </Text>
            </div>
          )}
        </div>

        <div className={styles.section}>
          <Text weight="semibold">{t("flash.pkg_step2", "2. 解包输出目录")}</Text>
          <div className={styles.row}>
            <Input
              style={{ flex: 1, minWidth: 0 }}
              size="small"
              value={outputDir}
              onChange={(_, data) => setOutputDir(data.value)}
              placeholder={t("flash.pkg_outdir_placeholder", "解包产物保存目录")}
            />
            <Button
              appearance="secondary"
              className={styles.pill}
              icon={<Folder24Regular />}
              disabled={busy !== null}
              onClick={async () => {
                const res = await open({ directory: true, multiple: false });
                if (res && typeof res === "string") setOutputDir(res);
              }}
            >
              {t("flash.select_folder", "选择文件夹")}
            </Button>
          </div>
        </div>

        {busy === "decrypt" && (
          <div className={styles.section}>
            <Text size={200}>{t("flash.pkg_decrypting", "正在解密解包，请稍候…")}</Text>
            <ProgressBar value={undefined} />
          </div>
        )}

        {errorMsg && (
          <div className={styles.inlineHint}>
            <ErrorCircle24Regular style={{ color: "var(--colorPaletteRedForeground1)", flexShrink: 0 }} />
            <Text size={200} style={{ color: "var(--colorPaletteRedForeground1)" }}>
              {errorMsg}
            </Text>
          </div>
        )}

        {decryptResult && (
          <div className={styles.section}>
            <div className={styles.row}>
              <CheckmarkCircle24Regular style={{ color: "var(--colorPaletteGreenForeground1)" }} />
              <Text weight="semibold">{t("flash.pkg_decrypt_done", "解包完成，产物可用于 9008 线刷向导")}</Text>
            </div>
            <div className={styles.productGrid}>
              <Badge appearance="tint" color="brand">
                {t("flash.pkg_programmers", "引导程序")}: {decryptResult.programmers.length}
              </Badge>
              <Badge appearance="tint" color="success">
                {t("flash.pkg_rawprograms", "刷写脚本")}: {decryptResult.rawprogramXmls.length}
              </Badge>
              <Badge appearance="tint" color="informative">
                {t("flash.pkg_images", "分区镜像")}: {decryptResult.images.length}
              </Badge>
            </div>
            <Text className={styles.pathText} size={100} title={decryptResult.outputDir}>
              {decryptResult.outputDir}
            </Text>
          </div>
        )}

        <div className={styles.actions}>
          <Button
            appearance="primary"
            className={styles.pill}
            icon={busy === "decrypt" ? <Spinner size="tiny" /> : <ArrowDownload24Regular />}
            onClick={handleDecrypt}
            disabled={!packagePath || !outputDir || busy !== null}
          >
            {t("flash.pkg_decrypt_btn", "解密解包")}
          </Button>
          {decryptResult && decryptResult.rawprogramXmls.length > 0 && (
            <Button
              appearance="secondary"
              className={styles.pill}
              icon={<Open24Regular />}
              onClick={() => setCurrentView("flash-zone", { flashTab: "deep-flash" })}
            >
              {t("flash.pkg_goto_edl", "前往 9008 线刷向导")}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
};

export default OppoFlashCard;
