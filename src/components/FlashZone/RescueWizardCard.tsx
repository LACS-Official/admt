import React, { useCallback, useEffect, useState } from "react";
import {
  makeStyles,
  shorthands,
  Text,
  Button,
  Badge,
  Spinner,
} from "@fluentui/react-components";
import {
  ArrowLeft24Regular,
  CheckmarkCircle24Regular,
  Warning24Regular,
  ErrorCircle24Regular,
  PhoneDesktop24Regular,
  Wrench24Regular,
  Doctor24Regular,
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import { useDeviceStore } from "../../stores/deviceStore";
import { useAppStore } from "../../stores/appStore";
import { deviceService } from "../../services/deviceService";
import { logService } from "../../services/logService";

const useStyles = makeStyles({
  container: {
    display: "flex",
    flexDirection: "column",
    gap: "14px",
    height: "100%",
    overflowY: "auto",
    padding: "4px 2px",
    boxSizing: "border-box",
  },
  header: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexShrink: 0,
  },
  title: {
    fontSize: "16px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground1)",
  },
  subtitle: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
    lineHeight: 1.5,
  },
  sectionCard: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    padding: "14px 16px",
    backgroundColor: "var(--colorNeutralBackground2)",
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    flexShrink: 0,
  },
  sectionTitle: {
    fontSize: "13px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground1)",
    display: "flex",
    alignItems: "center",
    gap: "6px",
  },
  symptomGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
    gap: "10px",
  },
  symptomCard: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    padding: "12px 14px",
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground1)",
    cursor: "pointer",
    textAlign: "left",
    transition: "border-color 0.15s ease",
    "&:hover": {
      ...shorthands.borderColor("var(--colorBrandStroke1)"),
    },
  },
  symptomTitle: {
    fontSize: "13px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground1)",
  },
  symptomDesc: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground3)",
    lineHeight: 1.5,
  },
  stepList: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  step: {
    display: "flex",
    gap: "10px",
    alignItems: "flex-start",
    padding: "10px 12px",
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground1)",
  },
  stepIndex: {
    width: "22px",
    height: "22px",
    borderRadius: "50%",
    backgroundColor: "var(--colorBrandBackground2)",
    color: "var(--colorBrandForeground1)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "12px",
    fontWeight: 600,
    flexShrink: 0,
  },
  stepBody: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    flex: 1,
    minWidth: 0,
  },
  stepText: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground2)",
    lineHeight: 1.6,
    whiteSpace: "pre-wrap",
  },
  checkRow: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    fontSize: "12px",
    color: "var(--colorNeutralForeground2)",
    flexWrap: "wrap",
  },
  actions: {
    display: "flex",
    gap: "8px",
    flexWrap: "wrap",
  },
  warn: {
    fontSize: "12px",
    color: "var(--colorPaletteDarkOrangeForeground1)",
    lineHeight: 1.6,
  },
});

export type RescueSymptomId =
  | "black"
  | "stuck_logo"
  | "bootloop"
  | "no_system"
  | "edl_brom"
  | "unknown";

interface RescueAction {
  labelKey: string;
  action: "tab" | "online" | "deep-flash" | "unlock" | "rescan" | "none";
  tab?: string;
}

interface RescueStep {
  textKey: string;
  actions?: RescueAction[];
}

const SYMPTOM_STEPS: Record<RescueSymptomId, RescueStep[]> = {
  black: [
    { textKey: "rescue.step_black_1" },
    { textKey: "rescue.step_black_2" },
    {
      textKey: "rescue.step_black_3",
      actions: [{ labelKey: "rescue.act_deep_flash", action: "deep-flash" }],
    },
    { textKey: "rescue.step_black_4" },
  ],
  stuck_logo: [
    { textKey: "rescue.step_logo_1" },
    {
      textKey: "rescue.step_logo_2",
      actions: [{ labelKey: "rescue.act_rescan", action: "rescan" }],
    },
    { textKey: "rescue.step_logo_3" },
    {
      textKey: "rescue.step_logo_4",
      actions: [
        { labelKey: "rescue.act_flash", action: "tab", tab: "unified-flash" },
        { labelKey: "rescue.act_unlock", action: "unlock" },
      ],
    },
  ],
  bootloop: [
    { textKey: "rescue.step_loop_1" },
    { textKey: "rescue.step_loop_2" },
    {
      textKey: "rescue.step_loop_3",
      actions: [{ labelKey: "rescue.act_flash", action: "tab", tab: "unified-flash" }],
    },
    {
      textKey: "rescue.step_loop_4",
      actions: [{ labelKey: "rescue.act_online", action: "online" }],
    },
  ],
  no_system: [
    { textKey: "rescue.step_nosys_1" },
    {
      textKey: "rescue.step_nosys_2",
      actions: [{ labelKey: "rescue.act_partition", action: "tab", tab: "partition-manager" }],
    },
    {
      textKey: "rescue.step_nosys_3",
      actions: [{ labelKey: "rescue.act_flash", action: "tab", tab: "unified-flash" }],
    },
    { textKey: "rescue.step_nosys_4" },
  ],
  edl_brom: [
    { textKey: "rescue.step_edl_1" },
    {
      textKey: "rescue.step_edl_2",
      actions: [{ labelKey: "rescue.act_deep_flash", action: "deep-flash" }],
    },
    { textKey: "rescue.step_edl_3" },
    { textKey: "rescue.step_edl_4" },
  ],
  unknown: [
    { textKey: "rescue.step_unknown_1" },
    {
      textKey: "rescue.step_unknown_2",
      actions: [{ labelKey: "rescue.act_rescan", action: "rescan" }],
    },
    { textKey: "rescue.step_unknown_3" },
  ],
};

interface Props {
  onNavigateTab?: (tab: string) => void;
}

export const RescueWizardCard: React.FC<Props> = ({ onNavigateTab }) => {
  const { t } = useTranslation();
  const styles = useStyles();
  const { selectedDevice, devices } = useDeviceStore();
  const setStatusBarMessage = useAppStore((s) => s.setStatusBarMessage);
  const setCurrentView = useAppStore((s) => s.setCurrentView);
  const [symptom, setSymptom] = useState<RescueSymptomId | null>(null);
  const [adbOk, setAdbOk] = useState<boolean | null>(null);
  const [fastbootOk, setFastbootOk] = useState<boolean | null>(null);
  const [checkingEnv, setCheckingEnv] = useState(false);

  const deviceMode = selectedDevice?.mode || "none";
  const connectedCount = devices.filter((d) => d.connected).length;

  const runEnvCheck = useCallback(async () => {
    setCheckingEnv(true);
    try {
      const [adb, fb] = await Promise.all([
        deviceService.checkAdbAvailability(),
        deviceService.checkFastbootAvailability(),
      ]);
      setAdbOk(adb);
      setFastbootOk(fb.success);
    } catch (error) {
      logService.warn("救砖向导环境自检失败", "RescueWizard", error);
    } finally {
      setCheckingEnv(false);
    }
  }, []);

  useEffect(() => {
    runEnvCheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAction = useCallback(
    (action: RescueAction) => {
      switch (action.action) {
        case "tab":
          if (action.tab) onNavigateTab?.(action.tab);
          break;
        case "deep-flash":
          onNavigateTab?.("deep-flash");
          break;
        case "unlock":
          onNavigateTab?.("unlock-tools");
          break;
        case "online":
          setCurrentView("online-resources");
          break;
        case "rescan":
          deviceService
            .scanDevices()
            .then(() => setStatusBarMessage({ type: "info", message: t("rescue.msg_rescanned") }))
            .catch(() => setStatusBarMessage({ type: "error", message: t("rescue.msg_rescan_fail") }));
          break;
        default:
          break;
      }
    },
    [onNavigateTab, setCurrentView, setStatusBarMessage, t]
  );

  const symptoms: Array<{ id: RescueSymptomId; titleKey: string; descKey: string }> = [
    { id: "black", titleKey: "rescue.symptom_black", descKey: "rescue.symptom_black_desc" },
    { id: "stuck_logo", titleKey: "rescue.symptom_logo", descKey: "rescue.symptom_logo_desc" },
    { id: "bootloop", titleKey: "rescue.symptom_loop", descKey: "rescue.symptom_loop_desc" },
    { id: "no_system", titleKey: "rescue.symptom_nosys", descKey: "rescue.symptom_nosys_desc" },
    { id: "edl_brom", titleKey: "rescue.symptom_edl", descKey: "rescue.symptom_edl_desc" },
    { id: "unknown", titleKey: "rescue.symptom_unknown", descKey: "rescue.symptom_unknown_desc" },
  ];

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <Doctor24Regular style={{ fontSize: 24, color: "var(--colorBrandForeground1)" }} />
        <div>
          <Text className={styles.title}>{t("rescue.title")}</Text>
          <div>
            <Text className={styles.subtitle}>{t("rescue.subtitle")}</Text>
          </div>
        </div>
      </div>

      {/* 环境自检 */}
      <div className={styles.sectionCard}>
        <Text className={styles.sectionTitle}>
          <Wrench24Regular style={{ fontSize: 16 }} />
          {t("rescue.env_check")}
        </Text>
        <div className={styles.checkRow}>
          <Badge appearance="filled" color={adbOk ? "success" : adbOk === false ? "danger" : "informative"}>
            ADB {adbOk ? t("rescue.env_ok") : adbOk === false ? t("rescue.env_fail") : t("rescue.env_unknown")}
          </Badge>
          <Badge appearance="filled" color={fastbootOk ? "success" : fastbootOk === false ? "danger" : "informative"}>
            Fastboot {fastbootOk ? t("rescue.env_ok") : fastbootOk === false ? t("rescue.env_fail") : t("rescue.env_unknown")}
          </Badge>
          <Badge appearance="filled" color={connectedCount > 0 ? "success" : "warning"}>
            {t("rescue.env_device_mode", {
              mode: t(`rescue.mode_${deviceMode}`, deviceMode),
              count: connectedCount,
            })}
          </Badge>
          {checkingEnv && <Spinner size="tiny" />}
          <Button size="small" disabled={checkingEnv} onClick={runEnvCheck}>
            {t("rescue.env_recheck")}
          </Button>
        </div>
        <Text className={styles.warn}>{t("rescue.warn_data_loss")}</Text>
      </div>

      {/* 症状选择 / 步骤 */}
      {!symptom ? (
        <div className={styles.sectionCard}>
          <Text className={styles.sectionTitle}>
            <PhoneDesktop24Regular style={{ fontSize: 16 }} />
            {t("rescue.pick_symptom")}
          </Text>
          <div className={styles.symptomGrid}>
            {symptoms.map((s) => (
              <button
                key={s.id}
                type="button"
                className={styles.symptomCard}
                onClick={() => setSymptom(s.id)}
              >
                <Text className={styles.symptomTitle}>{t(s.titleKey)}</Text>
                <Text className={styles.symptomDesc}>{t(s.descKey)}</Text>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className={styles.sectionCard}>
          <div className={styles.actions}>
            <Button icon={<ArrowLeft24Regular />} onClick={() => setSymptom(null)}>
              {t("rescue.back_to_symptoms")}
            </Button>
          </div>
          <Text className={styles.sectionTitle}>
            {t(symptoms.find((s) => s.id === symptom)?.titleKey || "")}
          </Text>
          <div className={styles.stepList}>
            {(SYMPTOM_STEPS[symptom] || []).map((step, index) => (
              <div key={step.textKey} className={styles.step}>
                <div className={styles.stepIndex}>{index + 1}</div>
                <div className={styles.stepBody}>
                  <Text className={styles.stepText}>{t(step.textKey)}</Text>
                  {step.actions && (
                    <div className={styles.actions}>
                      {step.actions.map((act) => (
                        <Button
                          key={act.labelKey}
                          size="small"
                          appearance="primary"
                          onClick={() => handleAction(act)}
                        >
                          {t(act.labelKey)}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className={styles.checkRow}>
            <CheckmarkCircle24Regular style={{ fontSize: 16, color: "var(--colorPaletteGreenForeground1)" }} />
            <Text className={styles.stepText}>{t("rescue.finish_hint")}</Text>
          </div>
        </div>
      )}

      {/* 提示 */}
      <div className={styles.sectionCard}>
        <div className={styles.checkRow}>
          <Warning24Regular style={{ fontSize: 16, color: "var(--colorPaletteDarkOrangeForeground1)" }} />
          <Text className={styles.stepText}>{t("rescue.general_tips")}</Text>
        </div>
        <div className={styles.checkRow}>
          <ErrorCircle24Regular style={{ fontSize: 16, color: "var(--colorPaletteRedForeground1)" }} />
          <Text className={styles.stepText}>{t("rescue.risk_note")}</Text>
        </div>
      </div>
    </div>
  );
};

export default RescueWizardCard;
