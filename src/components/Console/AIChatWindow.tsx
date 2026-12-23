import React from "react";
import { makeStyles, mergeClasses } from "@fluentui/react-components";
import ConsoleTitleBar from "./ConsoleTitleBar";
import AIChatPanel from "./AIChatPanel";
import ConfirmDialogHost from "../Common/ConfirmDialogHost";
import WindowStatusToast from "../Common/WindowStatusToast";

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
  },
});

const AIChatWindow: React.FC = () => {
  const styles = useStyles();

  return (
    <div className={mergeClasses(styles.container, "admt-window-shell")}>
      <ConsoleTitleBar />
      <div className={styles.content}>
        <AIChatPanel />
      </div>
      <ConfirmDialogHost />
      <WindowStatusToast />
    </div>
  );
};

export default AIChatWindow;
