import React from "react";
import { makeStyles } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import PrivacyManagementPanel from "./PrivacyManagementPanel";
import DataBackupPanel from "./DataBackupPanel";

const useStyles = makeStyles({
  container: {
    padding: "0",
    display: "flex",
    flexDirection: "column",
    gap: "26px",
    width: "100%",
    boxSizing: "border-box",
    backgroundColor: "transparent",
  },
  section: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    width: "100%",
    minWidth: 0,
    boxSizing: "border-box",
  },
  sectionHead: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    padding: "0 4px",
  },
  sectionTitle: {
    margin: 0,
    fontSize: "12.5px",
    fontWeight: 600,
    lineHeight: "1.45",
    letterSpacing: "0.01em",
    color: "var(--colorNeutralForeground2)",
  },
});

/** 数据与安全：原「隐私管理」+「数据与备份」合并页 */
const DataSecurityPanel: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();

  return (
    <div className={styles.container}>
      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <h2 className={styles.sectionTitle}>{t("settings.data_security.privacy_section")}</h2>
        </div>
        <PrivacyManagementPanel />
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <h2 className={styles.sectionTitle}>{t("settings.data_security.backup_section")}</h2>
        </div>
        <DataBackupPanel />
      </section>
    </div>
  );
};

export default DataSecurityPanel;
