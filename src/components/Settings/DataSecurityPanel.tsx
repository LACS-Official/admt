import React from "react";
import { makeStyles, Divider, Text } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import PrivacyManagementPanel from "./PrivacyManagementPanel";
import DataBackupPanel from "./DataBackupPanel";

const useStyles = makeStyles({
  container: {
    padding: "4px 8px 20px 8px",
    height: "100%",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
    maxWidth: "1000px",
    margin: "0 auto",
    width: "100%",
    boxSizing: "border-box",
    backgroundColor: "transparent",
  },
  section: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    width: "100%",
    boxSizing: "border-box",
  },
  sectionHeader: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
  },
  sectionTitle: {
    fontWeight: 600,
    fontSize: "14px",
    letterSpacing: "-0.01em",
    color: "var(--colorNeutralForeground1)",
    whiteSpace: "nowrap",
    flexShrink: 0,
  },
});

/** 数据与安全：原「隐私管理」+「数据与备份」合并页 */
const DataSecurityPanel: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();

  return (
    <div className={styles.container}>
      <section className={styles.section}>
        <div className={styles.sectionHeader}>
          <Text className={styles.sectionTitle}>
            {t("settings.data_security.privacy_section")}
          </Text>
          <Divider style={{ flex: 1 }} />
        </div>
        <PrivacyManagementPanel />
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHeader}>
          <Text className={styles.sectionTitle}>
            {t("settings.data_security.backup_section")}
          </Text>
          <Divider style={{ flex: 1 }} />
        </div>
        <DataBackupPanel />
      </section>
    </div>
  );
};

export default DataSecurityPanel;
