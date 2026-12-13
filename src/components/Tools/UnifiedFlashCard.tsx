import React, { useState } from "react";
import {makeStyles, TabList, Tab} from "@fluentui/react-components";
import { CloudArrowUp24Regular, Flash24Regular } from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import { DeviceInfo } from "../../types/device";
import ImageFlashCard from "./ImageFlashCard";
import XiaomiFlashCard from "./XiaomiFlashCard";
import FastbootFlashCard from "./FastbootFlashCard";

const useStyles = makeStyles({
  container: {
    height: "100%",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    overflow: "hidden",
  },
  modeTabBar: {
    flexShrink: 0,
    alignSelf: "flex-start",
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
      transition: "all 0.2s cubic-bezier(0.16, 1, 0.3, 1)",
      border: "none",
      fontWeight: 500,
      color: "var(--colorNeutralForeground2)",
      margin: "0 2px",
      "&:hover": {
        backgroundColor: "var(--colorNeutralBackground1Hover)",
        color: "var(--colorNeutralForeground1)",
      },
      "&[aria-selected='true']": {
        backgroundColor: "var(--colorNeutralBackground1)",
        color: "var(--colorBrandForeground1)",
        boxShadow: "0 2px 8px -2px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.04)",
        fontWeight: 600,
      },
    },
  },
  contentArea: {
    flex: 1,
    minHeight: 0,
    overflow: "hidden",
  },
});

export interface UnifiedFlashCardProps {
  device: DeviceInfo | null;
  onFastbootRequired?: () => void;
  initialMode?: "image" | "package";
}

type PackageBrand = "xiaomi" | "oppo" | "oneplus" | "realme";

const PACKAGE_BRANDS: { id: PackageBrand; key: string; fallback: string }[] = [
  { id: "xiaomi", key: "flash.brand_xiaomi", fallback: "小米" },
  { id: "oppo", key: "flash.brand_oppo", fallback: "OPPO" },
  { id: "oneplus", key: "flash.brand_oneplus", fallback: "一加" },
  { id: "realme", key: "flash.brand_realme", fallback: "真我" },
];

export const UnifiedFlashCard: React.FC<UnifiedFlashCardProps> = ({
  device,
  onFastbootRequired,
  initialMode = "image",
}) => {
  const styles = useStyles();
  const { t } = useTranslation();
  const [mode, setMode] = useState<"image" | "package">(initialMode);
  const [brand, setBrand] = useState<PackageBrand>("xiaomi");

  return (
    <div className={styles.container}>
      <TabList
        selectedValue={mode}
        onTabSelect={(_, data) => setMode(data.value as "image" | "package")}
        className={styles.modeTabBar}
      >
        <Tab value="image" icon={<CloudArrowUp24Regular />}>
          单镜像刷写 (.img 分区)
        </Tab>
        <Tab value="package" icon={<Flash24Regular />}>
          完整线刷包 (Fastboot ROM)
        </Tab>
      </TabList>

      {mode === "package" && (
        <TabList
          selectedValue={brand}
          onTabSelect={(_, data) => setBrand(data.value as PackageBrand)}
          className={styles.modeTabBar}
        >
          {PACKAGE_BRANDS.map((item) => (
            <Tab key={item.id} value={item.id}>
              {t(item.key, item.fallback)}
            </Tab>
          ))}
        </TabList>
      )}

      <div className={styles.contentArea}>
        {mode === "image" ? (
          <ImageFlashCard device={device} onFastbootRequired={onFastbootRequired} />
        ) : brand === "xiaomi" ? (
          <XiaomiFlashCard device={device} onFastbootRequired={onFastbootRequired} />
        ) : (
          <FastbootFlashCard device={device} brand={brand} onFastbootRequired={onFastbootRequired} />
        )}
      </div>
    </div>
  );
};

export default UnifiedFlashCard;
