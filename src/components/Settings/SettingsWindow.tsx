import React from "react";
import { makeStyles, mergeClasses } from "@fluentui/react-components";
import ConsoleTitleBar from "../Console/ConsoleTitleBar";
import SettingsPanel from "./SettingsPanel";
import ConfirmDialogHost from "../Common/ConfirmDialogHost";
import WindowStatusToast from "../Common/WindowStatusToast";
import { SecurityVerificationDialog } from "../Common/SecurityVerificationDialog";
import { SETTINGS_INITIAL_TAB_KEY } from "../../services/windowManagerService";

const useStyles = makeStyles({
  container: {
    display: "flex",
    flexDirection: "column",
    height: "100vh",
    backgroundColor: "var(--colorNeutralBackground1)",
  },
  content: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    minHeight: 0,
  },
});

/** 软件设置独立窗口：自带标题栏，复用完整 SettingsPanel */
const SettingsWindow: React.FC = () => {
  const styles = useStyles();

  const initialTab = React.useMemo(() => {
    try {
      const value = localStorage.getItem(SETTINGS_INITIAL_TAB_KEY);
      if (value) localStorage.removeItem(SETTINGS_INITIAL_TAB_KEY);
      return value;
    } catch {
      return null;
    }
  }, []);

  return (
    <div className={mergeClasses(styles.container, "admt-window-shell")}>
      <ConsoleTitleBar />
      <div className={styles.content}>
        <SettingsPanel initialTab={initialTab} />
      </div>
      <SecurityVerificationDialog />
      <ConfirmDialogHost />
      <WindowStatusToast />
    </div>
  );
};

export default SettingsWindow;
