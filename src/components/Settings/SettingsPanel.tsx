import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  makeStyles,
  Tab,
  TabList,
  SelectTabEvent,
  SelectTabData,
} from "@fluentui/react-components";
import {
  Info24Regular,
  Options24Regular,
  Shield24Regular,
  DeviceEq24Regular,
  Desktop24Regular,
  Bot24Regular,
} from "@fluentui/react-icons";
import { SettingsView } from "../../types/app";
import AboutPanel from "./AboutPanel";
import DeviceSettingsPanel from "./DeviceSettingsPanel";
import DisplaySettingsPanel from "./DisplaySettingsPanel";
import OtherSettingsPanel from "./OtherSettingsPanel";
import AISettingsPanel from "./AISettingsPanel";
import DataSecurityPanel from "./DataSecurityPanel";
import { useAppStore } from "../../stores/appStore";

const useStyles = makeStyles({
  container: {
    height: "100%",
    display: "flex",
    flexDirection: "column",
    padding: "16px 24px",
    gap: "16px",
    backgroundColor: "var(--colorNeutralBackground1)",
    boxSizing: "border-box",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
  },
  header: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    marginBottom: "4px",
  },
  tabContainer: {
    display: "flex",
    justifyContent: "flex-start",
    alignItems: "center",
    width: "100%",
    flexShrink: 0,
    marginBottom: "4px",
  },
  content: {
    flex: "1 1 0",
    minHeight: 0,
    overflow: "auto",
  },
  headerTabList: {
    flexShrink: 1,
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

    "@media (max-width: 768px)": {
      "& .fui-Tab": {
        fontSize: "12px",
        padding: "4px 10px",
      },
    },
  },
});

const tabs = [
  {
    id: "about" as SettingsView,
    label: "settings.tabs.about",
    icon: <Info24Regular />,
  },
  {
    id: "devices-settings" as SettingsView,
    label: "settings.tabs.device_settings",
    icon: <DeviceEq24Regular />,
  },
  {
    id: "other-settings" as SettingsView,
    label: "settings.tabs.basic_settings",
    icon: <Options24Regular />,
  },
  {
    id: "display-settings" as SettingsView,
    label: "settings.tabs.display_settings",
    icon: <Desktop24Regular />,
  },
  {
    id: "data-security" as SettingsView,
    label: "settings.tabs.data_security",
    icon: <Shield24Regular />,
  },
  {
    id: "ai-settings" as SettingsView,
    label: "settings.tabs.ai_settings",
    icon: <Bot24Regular />,
  },
];

const SettingsPanel: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();
  const { navigationParams } = useAppStore();
  // 兼容旧导航参数：privacy / data-backup 均映射到合并后的 data-security
  const legacyView = (navigationParams?.tab as string) || (navigationParams?.subView as string) || "about";
  const [currentView, setCurrentView] = useState<SettingsView>(
    (legacyView === "privacy" || legacyView === "data-backup" ? "data-security" : legacyView) as SettingsView
  );

  const handleTabSelect = (_event: SelectTabEvent, data: SelectTabData) => {
    setCurrentView(data.value as SettingsView);
  };

  const renderContent = () => {
    switch (currentView) {
      case "about":
        return <AboutPanel />;
      case "devices-settings":
        return <DeviceSettingsPanel />;
      case "display-settings":
        return <DisplaySettingsPanel />;
      case "other-settings":
        return <OtherSettingsPanel />;
      case "data-security":
        return <DataSecurityPanel />;
      case "ai-settings":
        return <AISettingsPanel />;
      default:
        return <AboutPanel />;
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.tabContainer}>
        <TabList
          id="tour-settings-tabs"
          selectedValue={currentView}
          onTabSelect={handleTabSelect}
          className={styles.headerTabList}
        >
          {tabs.map((tab) => (
            <Tab key={tab.id} value={tab.id} icon={tab.icon}>
              {t(tab.label)}
            </Tab>
          ))}
        </TabList>
      </div>

      <div className={styles.content}>{renderContent()}</div>
    </div>
  );
};

export default SettingsPanel;
