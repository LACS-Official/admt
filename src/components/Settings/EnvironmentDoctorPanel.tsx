import React, { useCallback, useEffect, useState } from "react";
import {
  Badge,
  Button,
  makeStyles,
  Spinner,
  Text,
  tokens,
} from "@fluentui/react-components";
import {
  WrenchScrewdriver24Regular,
  ArrowSync24Regular,
  CheckmarkCircle24Regular,
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import {
  DoctorFinding,
  DoctorReport,
  DoctorStatus,
  runDoctorFix,
  runEnvironmentDoctor,
} from "../../services/environmentDoctorService";

const useStyles = makeStyles({
  container: {
    padding: "4px 8px 32px 8px",
    height: "100%",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "18px",
    maxWidth: "1000px",
    margin: "0 auto",
    width: "100%",
    boxSizing: "border-box",
  },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    flexWrap: "wrap",
  },
  titleWrap: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  },
  title: {
    fontSize: "16px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground1)",
  },
  subtitle: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
  },
  summary: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexWrap: "wrap",
  },
  list: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  item: {
    display: "flex",
    alignItems: "flex-start",
    gap: "14px",
    padding: "14px 16px",
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground1)",
    boxSizing: "border-box",
  },
  itemBody: {
    display: "flex",
    flexDirection: "column",
    gap: "3px",
    flex: 1,
    minWidth: 0,
  },
  itemTitle: {
    fontSize: "13px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground1)",
  },
  itemDetail: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground2)",
    wordBreak: "break-all",
    whiteSpace: "pre-wrap",
  },
  itemActions: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    flexShrink: 0,
    alignSelf: "center",
  },
  fixMsg: {
    fontSize: "12px",
    color: "var(--colorBrandForeground1)",
  },
});

function statusBadge(status: DoctorStatus, t: (k: string) => string) {
  switch (status) {
    case "pass":
      return <Badge appearance="tint" color="success">{t("settings.environment.status.pass")}</Badge>;
    case "warn":
      return <Badge appearance="tint" color="warning">{t("settings.environment.status.warn")}</Badge>;
    case "fail":
      return <Badge appearance="tint" color="danger">{t("settings.environment.status.fail")}</Badge>;
    default:
      return <Badge appearance="tint" color="informative">{t("settings.environment.status.info")}</Badge>;
  }
}

const EnvironmentDoctorPanel: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();
  const [report, setReport] = useState<DoctorReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [fixingId, setFixingId] = useState<string | null>(null);
  const [lastMsg, setLastMsg] = useState<Record<string, string>>({});

  const runCheck = useCallback(async () => {
    setLoading(true);
    setLastMsg({});
    try {
      const result = await runEnvironmentDoctor();
      setReport(result);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    runCheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFix = async (finding: DoctorFinding) => {
    if (!finding.fixAction) return;
    setFixingId(finding.id);
    try {
      const msg = await runDoctorFix(finding.fixAction);
      setLastMsg((prev) => ({ ...prev, [finding.id]: msg }));
      // 修复后自动复检
      const result = await runEnvironmentDoctor();
      setReport(result);
    } catch (e: any) {
      setLastMsg((prev) => ({
        ...prev,
        [finding.id]: t("settings.environment.fixFailed") + `: ${e?.message || e}`,
      }));
    } finally {
      setFixingId(null);
    }
  };

  const fixLabel = (action: DoctorFinding["fixAction"]) => {
    switch (action) {
      case "restart_adb":
        return t("settings.environment.fix.restartAdb");
      case "open_device_manager":
        return t("settings.environment.fix.openDeviceManager");
      case "fix_usb3":
        return t("settings.environment.fix.fixUsb3");
      default:
        return t("settings.environment.fix.run");
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div className={styles.titleWrap}>
          <Text className={styles.title}>{t("settings.environment.title")}</Text>
          <Text className={styles.subtitle}>{t("settings.environment.subtitle")}</Text>
        </div>
        <div className={styles.summary}>
          {report && (
            <>
              <Badge appearance="tint" color="success">
                {t("settings.environment.passCount")} {report.passCount}
              </Badge>
              <Badge appearance="tint" color="warning">
                {t("settings.environment.warnCount")} {report.warnCount}
              </Badge>
              <Badge appearance="tint" color="danger">
                {t("settings.environment.failCount")} {report.failCount}
              </Badge>
              {report.healthy && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", color: tokens.colorPaletteGreenForeground1 }}>
                  <CheckmarkCircle24Regular />
                  <Text size={200}>{t("settings.environment.allHealthy")}</Text>
                </span>
              )}
            </>
          )}
          <Button
            icon={loading ? undefined : <ArrowSync24Regular />}
            disabled={loading}
            onClick={runCheck}
            appearance="primary"
          >
            {loading ? <Spinner size="tiny" /> : t("settings.environment.recheck")}
          </Button>
        </div>
      </div>

      {!report && loading ? (
        <div style={{ display: "flex", justifyContent: "center", padding: "40px 0" }}>
          <Spinner label={t("settings.environment.checking")} size="medium" />
        </div>
      ) : (
        <div className={styles.list}>
          {report?.findings.map((f) => (
            <div key={f.id} className={styles.item}>
              {statusBadge(f.status, t)}
              <div className={styles.itemBody}>
                <Text className={styles.itemTitle}>{f.title}</Text>
                <Text className={styles.itemDetail}>{f.detail}</Text>
                {lastMsg[f.id] && <Text className={styles.fixMsg}>{lastMsg[f.id]}</Text>}
              </div>
              {f.fixAction && (
                <div className={styles.itemActions}>
                  <Button
                    size="small"
                    appearance="subtle"
                    icon={<WrenchScrewdriver24Regular />}
                    disabled={fixingId === f.id}
                    onClick={() => handleFix(f)}
                  >
                    {fixingId === f.id ? <Spinner size="tiny" /> : fixLabel(f.fixAction)}
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default EnvironmentDoctorPanel;
