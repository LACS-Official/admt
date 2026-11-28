/**
 * 操作日志输出弹窗（与线刷批处理弹窗同款样式）
 * 供分区管理等面板在点击操作按钮后弹出，展示实时执行日志；
 * 日志同时通过 logService 写入「刷写/固件」分类，可在日志查看器中筛选回看。
 */

import React, { useEffect, useRef } from "react";
import {
  Dialog,
  DialogSurface,
  Text,
  Button,
  Badge,
  Spinner,
  makeStyles,
} from "@fluentui/react-components";
import {
  Play24Regular,
  CheckmarkCircle24Regular,
  Copy24Regular,
  Dismiss24Regular,
} from "@fluentui/react-icons";

const useStyles = makeStyles({
  dialogSurface: {
    minWidth: "min(900px, 92vw)",
    height: "min(640px, 84vh)",
    display: "flex",
    flexDirection: "column",
    borderRadius: "var(--admt-radius-panel)",
    overflow: "hidden",
    backgroundColor: "var(--colorNeutralBackground1)",
  },
  titleBar: {
    padding: "14px 20px",
    flexShrink: 0,
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottom: "1px solid var(--colorNeutralStroke1)",
    backgroundColor: "var(--colorBrandBackground2)",
    borderRadius: "var(--admt-radius-panel) var(--admt-radius-panel) 0 0",
  },
  statusBar: {
    padding: "10px 20px",
    flexShrink: 0,
    borderBottom: "1px solid var(--colorNeutralStroke1)",
    backgroundColor: "var(--colorNeutralBackground2)",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },
  outputContainer: {
    flex: 1,
    padding: "14px 20px",
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
  },
  outputArea: {
    flex: 1,
    fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, "Cascadia Code", monospace',
    fontSize: "12px",
    backgroundColor: "#1e1e1e",
    color: "#d4d4d4",
    border: "1px solid var(--colorNeutralStroke1)",
    lineHeight: "1.6",
    padding: "14px",
    borderRadius: "var(--admt-radius-control)",
    overflowY: "auto",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    userSelect: "text",
    scrollbarWidth: "thin",
    "&::-webkit-scrollbar": { width: "8px" },
    "&::-webkit-scrollbar-thumb": { background: "#555", borderRadius: "var(--admt-radius-fine)" },
  },
  actionBar: {
    padding: "12px 20px",
    flexShrink: 0,
    borderTop: "1px solid var(--colorNeutralStroke1)",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },
});

interface OperationLogDialogProps {
  open: boolean;
  title: string;
  logs: string;
  running?: boolean;
  onClose: () => void;
}

/** 按行着色：失败/错误红、成功绿、fastboot 青色 */
const colorForLine = (line: string): string => {
  if (/失败|错误|error|Error|denied|Unable|unsupported/.test(line)) return "#ff6b6b";
  if (/成功|完成|okay|Okay|OK|finished/.test(line)) return "#51cf66";
  if (/fastboot|adb/i.test(line)) return "#4ecdc4";
  return "#d4d4d4";
};

const OperationLogDialog: React.FC<OperationLogDialogProps> = ({
  open,
  title,
  logs,
  running = false,
  onClose,
}) => {
  const styles = useStyles();
  const outputRef = useRef<HTMLDivElement>(null);

  // 自动滚动到底部
  useEffect(() => {
    if (outputRef.current && open) {
      requestAnimationFrame(() => {
        outputRef.current!.scrollTop = outputRef.current!.scrollHeight;
      });
    }
  }, [logs, open]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(logs);
    } catch {
      // 剪贴板不可用时静默失败
    }
  };

  return (
    <Dialog open={open} onOpenChange={(_, data) => !data.open && onClose()}>
      <DialogSurface className={styles.dialogSurface}>
        {/* 标题栏 */}
        <div className={styles.titleBar}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <Play24Regular style={{ color: "var(--colorBrandForeground1)" }} />
            <Text weight="semibold" size={400}>
              {title}
            </Text>
          </div>
          <Button
            size="small"
            appearance="subtle"
            icon={<Dismiss24Regular />}
            onClick={onClose}
          >
            {running ? "后台运行" : "关闭"}
          </Button>
        </div>

        {/* 状态栏 */}
        <div className={styles.statusBar}>
          {running ? (
            <Badge appearance="filled" color="brand" icon={<Spinner size="tiny" />}>
              执行中
            </Badge>
          ) : (
            <Badge appearance="filled" color="subtle" icon={<CheckmarkCircle24Regular />}>
              已结束
            </Badge>
          )}
          <Text size={200}>
            完整日志可在「日志」页按 刷写/固件 分类筛选查看
          </Text>
        </div>

        {/* 输出区域 */}
        <div className={styles.outputContainer}>
          <div ref={outputRef} className={styles.outputArea}>
            {logs ? (
              logs.split("\n").map((line, i) => (
                <div key={i} style={{ color: colorForLine(line) }}>
                  {line}
                </div>
              ))
            ) : (
              <span style={{ color: "#666", fontStyle: "italic" }}>等待操作开始...</span>
            )}
          </div>
        </div>

        {/* 操作栏 */}
        <div className={styles.actionBar}>
          <Button
            size="small"
            appearance="subtle"
            icon={<Copy24Regular />}
            onClick={handleCopy}
            disabled={!logs}
          >
            复制日志
          </Button>
          <Button appearance="primary" onClick={onClose}>
            {running ? "后台运行" : "完成"}
          </Button>
        </div>
      </DialogSurface>
    </Dialog>
  );
};

export default OperationLogDialog;
