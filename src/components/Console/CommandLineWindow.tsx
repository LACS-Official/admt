import React from "react";
import { makeStyles, mergeClasses } from "@fluentui/react-components";
import ConsoleTitleBar from "./ConsoleTitleBar";
import CommandExecutePanel from "../Others/CommandExecutePanel";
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
    padding: "16px",
  },
});

const CommandLineWindow: React.FC = () => {
  const styles = useStyles();

  return (
    <div className={mergeClasses(styles.container, "admt-window-shell")}>
      <ConsoleTitleBar />
      <div className={styles.content}>
        <CommandExecutePanel />
      </div>
      <ConfirmDialogHost />
      <WindowStatusToast />
    </div>
  );
};

export default CommandLineWindow;
