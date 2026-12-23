import React from "react";
import { makeStyles, mergeClasses } from "@fluentui/react-components";
import ConsoleTitleBar from "./ConsoleTitleBar";
import LogsPanel from "../Others/LogsPanel";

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

const LogsWindow: React.FC = () => {
  const styles = useStyles();

  return (
    <div className={mergeClasses(styles.container, "admt-window-shell")}>
      <ConsoleTitleBar />
      <div className={styles.content}>
        <LogsPanel />
      </div>
    </div>
  );
};

export default LogsWindow;
