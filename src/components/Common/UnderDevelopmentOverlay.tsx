import React from 'react';
import {makeStyles, Text} from "@fluentui/react-components";

import { useTranslation } from "react-i18next";

const useStyles = makeStyles({
  overlayContainer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "var(--colorNeutralBackground1)",
    opacity: 0.92,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 50,
    padding: "24px",
    boxSizing: "border-box",
  },
  modalCard: {
    width: "100%",
    maxWidth: "440px",
    backgroundColor: "var(--colorNeutralBackground1)",
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    boxShadow: "0 12px 36px rgba(0, 0, 0, 0.12), 0 2px 6px rgba(0, 0, 0, 0.04)",
    padding: "32px 28px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    textAlign: "center",
    gap: "18px",
    animationDuration: "0.25s",
    animationTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
  },
  iconHero: {
    width: "56px",
    height: "56px",
    borderRadius: "var(--admt-radius-card)",
    backgroundColor: "var(--colorBrandBackground2)",
    border: "1px solid var(--colorBrandStroke2)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "var(--colorBrandForeground1)",
    fontSize: "28px",
  },
  title: {
    fontSize: "18px",
    fontWeight: "700",
    color: "var(--colorNeutralForeground1)",
    letterSpacing: "-0.3px",
    alignItems: "center",
    justifyContent: "center",
    display: "flex",
    flexDirection: "row",
  },
  description: {
    fontSize: "13px",
    lineHeight: "1.6",
    color: "var(--colorNeutralForeground2)",
    alignItems: "center",
    justifyContent: "center",
    display: "flex",
    flexDirection: "row",
    padding: "0 8px",
  },
});

interface UnderDevelopmentOverlayProps {
  featureKey: string; // 唯一标识，如 "root_zone" | "plugin_system" | "online_skills" | "online_mcp"
  title?: string;
  description?: string;
  icon?: React.ReactNode;
}

export const UnderDevelopmentOverlay: React.FC<UnderDevelopmentOverlayProps> = ({
  title,
  description,
}) => {
  const styles = useStyles();
  const { t } = useTranslation();

  return (
    <div className={styles.overlayContainer}>
      <div className={styles.modalCard}>

        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <Text className={styles.title}>
            {title || t("common.feature_under_development", "该功能正在全力开发中...")}
          </Text>
          <Text className={styles.description}>
            {description || t("common.feature_under_dev_desc", "该功能暂未开放，敬请期待。")}
          </Text>
        </div>

      </div>
    </div>
  );
};

export default UnderDevelopmentOverlay;
