import React from "react";
import { makeStyles, Text } from "@fluentui/react-components";
import { useAppStore } from "../../stores/appStore";

const useStyles = makeStyles({
  toast: {
    position: "fixed",
    left: "50%",
    bottom: "20px",
    transform: "translateX(-50%)",
    zIndex: 2147482000,
    maxWidth: "min(560px, calc(100vw - 40px))",
    padding: "8px 14px",
    borderRadius: "var(--admt-radius-pill)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground1)",
    boxShadow: "0 8px 24px -6px rgba(0, 0, 0, 0.24)",
    display: "flex",
    alignItems: "center",
    gap: "8px",
  },
  dot: {
    width: "8px",
    height: "8px",
    borderRadius: "50%",
    flexShrink: 0,
  },
  success: { backgroundColor: "var(--colorPaletteGreenForeground1)" },
  error: { backgroundColor: "var(--colorPaletteRedForeground1)" },
  warning: { backgroundColor: "var(--colorPaletteDarkOrangeForeground1)" },
  info: { backgroundColor: "var(--colorBrandForeground1)" },
});

/** 独立二级窗口没有底部状态栏，用轻量浮层呈现实时状态消息 */
const WindowStatusToast: React.FC = () => {
  const styles = useStyles();
  const message = useAppStore((state) => state.statusBarMessage);
  if (!message) return null;

  return (
    <div className={styles.toast} role="status" aria-live="polite">
      <span
        className={`${styles.dot} ${
          message.type === "success"
            ? styles.success
            : message.type === "error"
              ? styles.error
              : message.type === "warning"
                ? styles.warning
                : styles.info
        }`}
      />
      <Text size={200} style={{ wordBreak: "break-word" }}>
        {message.message}
      </Text>
    </div>
  );
};

export default WindowStatusToast;
