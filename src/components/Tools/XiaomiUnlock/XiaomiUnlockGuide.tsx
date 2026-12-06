import React, { useState } from "react";
import {
  makeStyles,
  Card,
  Text,
  RadioGroup,
  Radio,
  Badge,
  Button,
} from "@fluentui/react-components";
import {
  Info24Regular,
  Warning24Regular,
  ErrorCircle24Regular,
  LockOpen24Regular,
  Search24Regular,
  Flash24Regular,
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";

const useStyles = makeStyles({
  card: {
    display: "flex",
    flexDirection: "column",
    flexShrink: 0,
    overflow: "visible",
  },
  radioGroup: {
    display: "flex",
    flexWrap: "wrap",
    columnGap: "20px",
    rowGap: "6px",
  },
  content: {
    display: "flex",
    flexDirection: "column",
    gap: "14px",
    padding: "16px 18px",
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
  warning: {
    backgroundColor: "var(--colorPaletteYellowBackground1)",
    border: "1px solid var(--colorPaletteYellowBorder1)",
  },
  danger: {
    backgroundColor: "var(--colorPaletteRedBackground1)",
    border: "1px solid var(--colorPaletteRedBorder1)",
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
  actions: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexWrap: "wrap",
  },
  pill: {
    borderRadius: "var(--admt-radius-pill)",
  },
});

type Category =
  | "official_miui"
  | "official_community"
  | "mtk_exploit"
  | "qualcomm_legacy"
  | "downgrade_miui"
  | "sd8_new";

type Risk = "low" | "medium" | "high";

const CATEGORIES: Category[] = [
  "official_miui",
  "official_community",
  "mtk_exploit",
  "qualcomm_legacy",
  "downgrade_miui",
  "sd8_new",
];

interface CategoryMeta {
  risk: Risk;
  official: boolean;
  steps: string[];
  toolKey?: string;
}

const META: Record<Category, CategoryMeta> = {
  official_miui: {
    risk: "low",
    official: true,
    steps: [
      "xm_step_backup",
      "xm_step_dev",
      "xm_step_oem",
      "xm_step_bind",
      "xm_step_wait_miui",
      "xm_step_tool",
      "xm_step_confirm",
    ],
  },
  official_community: {
    risk: "low",
    official: true,
    steps: [
      "xm_step_backup",
      "xm_step_dev",
      "xm_step_oem",
      "xm_step_community",
      "xm_step_community_quota",
      "xm_step_bind",
      "xm_step_wait_hyper",
      "xm_step_tool",
      "xm_step_confirm",
      "xm_step_cn_region",
    ],
  },
  mtk_exploit: {
    risk: "medium",
    official: false,
    toolKey: "xm_tool_mtk",
    steps: [
      "xm_step_backup",
      "xm_step_mtk_chip",
      "xm_step_mtk_driver",
      "xm_step_mtk_brom",
      "xm_step_mtk_client",
      "xm_step_mtk_reboot",
      "xm_step_mtk_data",
    ],
  },
  qualcomm_legacy: {
    risk: "medium",
    official: false,
    toolKey: "xm_tool_qc",
    steps: [
      "xm_step_backup",
      "xm_step_qc_model",
      "xm_step_qc_version",
      "xm_step_qc_9008",
      "xm_step_qc_tool",
      "xm_step_qc_wipe",
    ],
  },
  downgrade_miui: {
    risk: "high",
    official: false,
    toolKey: "xm_tool_downgrade",
    steps: [
      "xm_step_backup",
      "xm_step_downgrade_match",
      "xm_step_downgrade_9008",
      "xm_step_downgrade_arb",
      "xm_step_downgrade_official",
      "xm_step_downgrade_blacklist",
    ],
  },
  sd8_new: {
    risk: "high",
    official: false,
    steps: [
      "xm_step_backup",
      "xm_step_sd8_scope",
      "xm_step_sd8_exploit",
      "xm_step_sd8_region",
      "xm_step_sd8_warn",
    ],
  },
};

const RISK_COLOR: Record<Risk, "success" | "warning" | "danger"> = {
  low: "success",
  medium: "warning",
  high: "danger",
};

interface XiaomiUnlockGuideProps {
  onDetect?: () => void;
  onInstallSettings?: () => void;
}

const XiaomiUnlockGuide: React.FC<XiaomiUnlockGuideProps> = ({
  onDetect,
  onInstallSettings,
}) => {
  const styles = useStyles();
  const { t } = useTranslation();
  const [category, setCategory] = useState<Category>("official_community");

  const meta = META[category];
  const steps = meta.steps.map((key) => t(`unlock.${key}`));
  const hintStyle = `${styles.hint} ${
    meta.risk === "high"
      ? styles.danger
      : meta.risk === "medium"
        ? styles.warning
        : ""
  }`;
  const hintIcon =
    meta.risk === "high" ? (
      <ErrorCircle24Regular
        style={{ color: "var(--colorPaletteRedForeground1)", flexShrink: 0 }}
      />
    ) : meta.risk === "medium" ? (
      <Warning24Regular
        style={{ color: "var(--colorPaletteYellowForeground1)", flexShrink: 0 }}
      />
    ) : (
      <Info24Regular
        style={{ color: "var(--colorNeutralForeground3)", flexShrink: 0 }}
      />
    );

  return (
    <Card className={styles.card}>
      <div className={styles.content}>
        <div className={styles.hint}>
          <Info24Regular
            style={{ color: "var(--colorNeutralForeground3)", flexShrink: 0 }}
          />
          <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>
            {t(
              "unlock.xm_hint_general",
              "小米解锁分官方资格与第三方强解两条路：前者安全但需等待，后者免账号但有风险。按机型与芯片平台选择。"
            )}
          </Text>
        </div>

        <div className={styles.section}>
          <div className={styles.row}>
            <Text weight="semibold">
              {t("unlock.xm_select_category", "按解锁路径选择")}
            </Text>
            <Badge appearance="tint" color="brand">
              {t("brand_xiaomi", "小米")}
            </Badge>
          </div>
          <RadioGroup
            className={styles.radioGroup}
            value={category}
            onChange={(_, data) => data.value && setCategory(data.value as Category)}
          >
            {CATEGORIES.map((item) => (
              <Radio
                key={item}
                value={item}
                label={t(`unlock.xm_variant_${item}`, item)}
              />
            ))}
          </RadioGroup>
          <div className={hintStyle}>
            {hintIcon}
            <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>
              {t(`unlock.xm_hint_${category}`, "")}
            </Text>
          </div>
          <div className={styles.row}>
            <Badge appearance="tint" color={RISK_COLOR[meta.risk]}>
              {t(`unlock.xm_risk_${meta.risk}`, meta.risk)}
            </Badge>
          </div>
        </div>

        <div className={styles.section}>
          <Text weight="semibold">{t("unlock.xm_steps_title", "解锁步骤")}</Text>
          <ol className={styles.steps}>
            {steps.map((step, idx) => (
              <li key={idx}>
                <Text size={200}>{step}</Text>
              </li>
            ))}
          </ol>
          {meta.toolKey && (
            <div className={styles.hint}>
              <Flash24Regular
                style={{ color: "var(--colorNeutralForeground3)", flexShrink: 0 }}
              />
              <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>
                {t("unlock.xm_tool_title", "所需工具（本应用不直接执行底层解锁）")}：
                {t(`unlock.${meta.toolKey}`, "")}
              </Text>
            </div>
          )}
        </div>

        <div className={styles.actions}>
          <Button
            appearance="secondary"
            className={styles.pill}
            icon={<Search24Regular />}
            onClick={onDetect}
          >
            {t("unlock.detect_unlock_method", "检测解锁方式")}
          </Button>
          {meta.official && (
            <Button
              appearance="primary"
              className={styles.pill}
              icon={<LockOpen24Regular />}
              onClick={onInstallSettings}
            >
              {t("unlock.install_unlock_settings", "安装解锁设置")}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
};

export default XiaomiUnlockGuide;
