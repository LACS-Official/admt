import React, { useState } from "react";
import { makeStyles, TabList, Tab } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import type { DeviceInfo } from "../../types/device";
import XiaomiUnlockCard from "./XiaomiUnlockCard";
import FastbootUnlockCard from "./FastbootUnlockCard";

const useStyles = makeStyles({
  container: {
    height: "100%",
    display: "flex",
    flexDirection: "column",
    gap: "14px",
    padding: "14px 18px",
    boxSizing: "border-box",
    overflow: "hidden",
  },
  brandTabs: {
    flexShrink: 0,
    alignSelf: "flex-start",
    backgroundColor: "var(--colorNeutralBackground3)",
    borderRadius: "var(--admt-radius-tab)",
    padding: "4px",
    display: "inline-flex",
    alignItems: "center",
    width: "fit-content",
    maxWidth: "100%",
    overflowX: "auto",
    overflowY: "hidden",
    scrollbarWidth: "none",
    minHeight: "36px",
    border: "1px solid var(--colorNeutralStroke2)",
    "& .fui-Tab": {
      fontSize: "13px",
      padding: "6px 14px",
      minHeight: "30px",
      borderRadius: "calc(var(--admt-radius-tab) - 4px)",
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
  body: {
    flex: 1,
    minHeight: 0,
    overflow: "auto",
  },
});

type UnlockBrand = "xiaomi" | "oppo" | "oneplus" | "realme";

interface UnlockToolsCardProps {
  device: DeviceInfo | null;
  onFastbootRequired?: () => void;
}

const UnlockToolsCard: React.FC<UnlockToolsCardProps> = ({ device, onFastbootRequired }) => {
  const styles = useStyles();
  const { t } = useTranslation();
  const [brand, setBrand] = useState<UnlockBrand>("xiaomi");

  const brands: UnlockBrand[] = ["xiaomi", "oppo", "oneplus", "realme"];

  return (
    <div className={styles.container}>
      <TabList
        selectedValue={brand}
        onTabSelect={(_, data) => setBrand(data.value as UnlockBrand)}
        className={styles.brandTabs}
      >
        {brands.map((item) => (
          <Tab key={item} value={item}>
            {t(`unlock.brand_${item}`, item)}
          </Tab>
        ))}
      </TabList>

      <div className={styles.body}>
        {brand === "xiaomi" ? (
          <XiaomiUnlockCard device={device} />
        ) : (
          <FastbootUnlockCard device={device} brand={brand} onFastbootRequired={onFastbootRequired} />
        )}
      </div>
    </div>
  );
};

export default UnlockToolsCard;
