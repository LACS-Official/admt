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
  LockOpen24Regular,
  Search24Regular,
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";

const useStyles = makeStyles({
  card: {
    display: "flex",
    flexDirection: "column",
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

type Category = "miui_legacy" | "hyperos_v816" | "hyperos_a15";

const CATEGORIES: Category[] = ["miui_legacy", "hyperos_v816", "hyperos_a15"];

const STEPS: Record<Category, string[]> = {
  miui_legacy: [
    "unlock.xm_step_backup",
    "unlock.xm_step_dev",
    "unlock.xm_step_oem",
    "unlock.xm_step_bind",
    "unlock.xm_step_wait_miui",
    "unlock.xm_step_tool",
    "unlock.xm_step_confirm",
  ],
  hyperos_v816: [
    "unlock.xm_step_backup",
    "unlock.xm_step_dev",
    "unlock.xm_step_oem",
    "unlock.xm_step_community",
    "unlock.xm_step_bind",
    "unlock.xm_step_wait_hyper",
    "unlock.xm_step_tool",
    "unlock.xm_step_confirm",
  ],
  hyperos_a15: [
    "unlock.xm_step_backup",
    "unlock.xm_step_dev",
    "unlock.xm_step_oem",
    "unlock.xm_step_a15_qualify",
    "unlock.xm_step_community",
    "unlock.xm_step_wait_hyper",
    "unlock.xm_step_tool",
    "unlock.xm_step_confirm",
  ],
};

interface XiaomiUnlockGuideProps {
  onDetect?: () => void;
  onInstallSettings?: () => void;
}

const XiaomiUnlockGuide: React.FC<XiaomiUnlockGuideProps> = ({ onDetect, onInstallSettings }) => {
  const styles = useStyles();
  const { t } = useTranslation();
  const [category, setCategory] = useState<Category>("hyperos_v816");

  const steps = STEPS[category].map((key) => t(key));
  const hintKey = `unlock.xm_hint_${category}`;

  return (
    <Card className={styles.card}>
      <div className={styles.content}>
        <div className={styles.hint}>
          <Info24Regular style={{ color: "var(--colorNeutralForeground3)", flexShrink: 0 }} />
          <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>
            {t("unlock.xm_hint_general", "小米不走通用 fastboot 解锁命令，需要先取得账号资格，再用官方解锁工具完成。")}
          </Text>
        </div>

        <div className={styles.section}>
          <div className={styles.row}>
            <Text weight="semibold">{t("unlock.xm_select_category", "按系统版本选择")}</Text>
            <Badge appearance="tint" color="brand">{t("brand_xiaomi", "小米")}</Badge>
          </div>
          <RadioGroup
            value={category}
            onChange={(_, data) => data.value && setCategory(data.value as Category)}
          >
            {CATEGORIES.map((item) => (
              <Radio key={item} value={item} label={t(`unlock.xm_variant_${item}`, item)} />
            ))}
          </RadioGroup>
          <div className={`${styles.hint} ${category === "hyperos_a15" ? styles.danger : ""}`}>
            {category === "hyperos_a15" ? (
              <Warning24Regular style={{ color: "var(--colorPaletteRedForeground1)", flexShrink: 0 }} />
            ) : (
              <Info24Regular style={{ color: "var(--colorNeutralForeground3)", flexShrink: 0 }} />
            )}
            <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>{t(hintKey, "")}</Text>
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
          {category !== "hyperos_a15" && (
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
