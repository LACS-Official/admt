import React, { useEffect, useState } from "react";
import {
  Dialog,
  DialogSurface,
  DialogBody,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Checkbox,
  Text,
  makeStyles,
  mergeClasses,
} from "@fluentui/react-components";
import {
  ArrowMinimize24Regular,
  Power24Regular,
  CheckmarkCircle20Filled,
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../stores/appStore";
import { systemTrayManager } from "../../services/systemTrayManager";
import { systemTrayService } from "../../services/systemTrayService";
import { logService } from "../../services/logService";

type CloseActionChoice = "tray" | "exit";

const useStyles = makeStyles({
  surface: {
    maxWidth: "440px",
    width: "92vw",
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground1)",
    boxShadow: "0 16px 40px -8px rgba(0, 0, 0, 0.16), 0 4px 12px rgba(0, 0, 0, 0.05)",
    padding: "20px 22px",
  },
  body: {
    gap: "14px",
  },
  title: {
    fontSize: "16px",
    fontWeight: "600",
    color: "var(--colorNeutralForeground1)",
  },
  content: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  subtitle: {
    fontSize: "13px",
    color: "var(--colorNeutralForeground2)",
    lineHeight: "1.5",
  },
  optionsList: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  optionCard: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    padding: "12px 14px",
    borderRadius: "var(--admt-radius-panel)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground2)",
    cursor: "pointer",
    transition: "all 0.16s cubic-bezier(0.16, 1, 0.3, 1)",
    textAlign: "left",
    width: "100%",
    boxSizing: "border-box",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
    },
    "&:disabled": {
      opacity: 0.45,
      cursor: "not-allowed",
    },
  },
  optionCardSelected: {
    border: "1px solid var(--colorBrandStroke1)",
    backgroundColor: "rgba(0, 113, 227, 0.08)",
    "&:hover": {
      backgroundColor: "rgba(0, 113, 227, 0.12)",
    },
  },
  optionIcon: {
    width: "36px",
    height: "36px",
    borderRadius: "var(--admt-radius-control)",
    backgroundColor: "var(--colorNeutralBackground1)",
    border: "1px solid var(--colorNeutralStroke2)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "var(--colorNeutralForeground2)",
    flexShrink: 0,
  },
  optionIconSelected: {
    color: "var(--colorBrandForeground1)",
  },
  optionText: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: "2px",
  },
  optionTitle: {
    fontSize: "13px",
    fontWeight: "600",
    color: "var(--colorNeutralForeground1)",
  },
  optionDesc: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
    lineHeight: "1.4",
  },
  checkMark: {
    color: "var(--colorBrandForeground1)",
    flexShrink: 0,
  },
  rememberRow: {
    paddingTop: "2px",
  },
  actions: {
    display: "flex",
    justifyContent: "flex-end",
    gap: "8px",
    paddingTop: "4px",
  },
  actionBtn: {
    borderRadius: "var(--admt-radius-pill)",
    paddingLeft: "18px",
    paddingRight: "18px",
  },
});

/**
 * 主窗口关闭确认弹窗：支持在「最小化到托盘」与「直接关闭应用」间选择，
 * 可勾选永久关闭提示，并将所选关闭与托盘状态双向同步到软件设置。
 */
export const CloseConfirmDialog: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();

  const isOpen = useAppStore((state) => state.isCloseConfirmDialogOpen);
  const setOpen = useAppStore((state) => state.setCloseConfirmDialogOpen);
  const config = useAppStore((state) => state.config);
  const updateConfig = useAppStore((state) => state.updateConfig);
  const setStatusBarMessage = useAppStore((state) => state.setStatusBarMessage);

  const [choice, setChoice] = useState<CloseActionChoice>("tray");
  const [dontAskAgain, setDontAskAgain] = useState(false);
  const [traySupported, setTraySupported] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    let cancelled = false;
    setDontAskAgain(false);
    setSubmitting(false);

    systemTrayService()
      .isSystemTraySupported()
      .then((supported) => {
        if (cancelled) return;
        setTraySupported(supported);
        const preferTray = supported && config.minimizeToTrayOnClose;
        setChoice(preferTray ? "tray" : "exit");
      })
      .catch((err) => {
        logService.warn("关闭弹窗检测托盘支持状态失败", "CloseConfirmDialog", err);
        if (!cancelled) {
          setTraySupported(false);
          setChoice("exit");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, config.minimizeToTrayOnClose]);

  const handleConfirm = async () => {
    if (submitting) return;
    setSubmitting(true);

    const nextCloseConfirmEnabled = !dontAskAgain;
    logService.info(
      `用户确认关闭行为: action=${choice}, permanentDisablePrompt=${dontAskAgain}`,
      "CloseConfirmDialog",
    );

    try {
      if (choice === "tray") {
        // 同步软件设置：启用系统托盘并开启「关闭时最小化到托盘」
        updateConfig({
          systemTrayEnabled: true,
          minimizeToTrayOnClose: true,
          closeConfirmEnabled: nextCloseConfirmEnabled,
        });

        await systemTrayManager.updateConfig({
          systemTrayEnabled: true,
          minimizeToTrayOnClose: true,
        });

        setOpen(false);
        await systemTrayService().minimizeToTray();
        logService.info("主窗口已按用户选择最小化到系统托盘", "CloseConfirmDialog");
      } else {
        // 同步软件设置：关闭「关闭时最小化到托盘」，确保下次按相同方式直接退出
        updateConfig({
          minimizeToTrayOnClose: false,
          closeConfirmEnabled: nextCloseConfirmEnabled,
        });

        setOpen(false);
        await systemTrayService().exitApplication();
      }
    } catch (error) {
      logService.error("执行窗口关闭选择失败:", "CloseConfirmDialog", error);
      setStatusBarMessage({
        type: "error",
        message: t("close_confirm.action_failed", "执行关闭操作失败，请检查日志"),
      });
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(_, data) => {
        if (!submitting) {
          setOpen(data.open);
        }
      }}
      modalType="modal"
    >
      <DialogSurface className={styles.surface}>
        <DialogBody className={styles.body}>
          <DialogTitle className={styles.title}>
            {t("close_confirm.title", "关闭玩机管家")}
          </DialogTitle>

          <DialogContent className={styles.content}>
            <Text className={styles.subtitle}>
              {t("close_confirm.subtitle", "请选择关闭主窗口时的操作方式，所选设置将同步至软件设置：")}
            </Text>

            <div className={styles.optionsList} role="radiogroup" aria-label={t("close_confirm.title", "关闭玩机管家")}>
              <button
                type="button"
                role="radio"
                aria-checked={choice === "tray"}
                disabled={!traySupported || submitting}
                className={mergeClasses(
                  styles.optionCard,
                  choice === "tray" && styles.optionCardSelected,
                )}
                onClick={() => setChoice("tray")}
              >
                <div
                  className={mergeClasses(
                    styles.optionIcon,
                    choice === "tray" && styles.optionIconSelected,
                  )}
                >
                  <ArrowMinimize24Regular />
                </div>
                <div className={styles.optionText}>
                  <span className={styles.optionTitle}>
                    {t("close_confirm.option_tray_title", "最小化到系统托盘")}
                  </span>
                  <span className={styles.optionDesc}>
                    {traySupported
                      ? t("close_confirm.option_tray_desc", "在后台托盘保持运行，点击托盘图标或再次打开软件可快速恢复")
                      : t("settings.tray_not_supported", "当前环境不支持托盘。")}
                  </span>
                </div>
                {choice === "tray" && <CheckmarkCircle20Filled className={styles.checkMark} />}
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={choice === "exit"}
                disabled={submitting}
                className={mergeClasses(
                  styles.optionCard,
                  choice === "exit" && styles.optionCardSelected,
                )}
                onClick={() => setChoice("exit")}
              >
                <div
                  className={mergeClasses(
                    styles.optionIcon,
                    choice === "exit" && styles.optionIconSelected,
                  )}
                >
                  <Power24Regular />
                </div>
                <div className={styles.optionText}>
                  <span className={styles.optionTitle}>
                    {t("close_confirm.option_exit_title", "直接关闭应用")}
                  </span>
                  <span className={styles.optionDesc}>
                    {t("close_confirm.option_exit_desc", "彻底关闭所有窗口并结束后台进程，释放系统资源")}
                  </span>
                </div>
                {choice === "exit" && <CheckmarkCircle20Filled className={styles.checkMark} />}
              </button>
            </div>

            <div className={styles.rememberRow}>
              <Checkbox
                checked={dontAskAgain}
                disabled={submitting}
                onChange={(_, data) => setDontAskAgain(data.checked === true)}
                label={t("close_confirm.dont_ask_again", "不再提醒（永久关闭此提示，可在软件设置中恢复）")}
              />
            </div>
          </DialogContent>

          <DialogActions className={styles.actions}>
            <Button
              appearance="secondary"
              className={styles.actionBtn}
              disabled={submitting}
              onClick={() => setOpen(false)}
            >
              {t("common.cancel", "取消")}
            </Button>
            <Button
              appearance="primary"
              className={styles.actionBtn}
              disabled={submitting}
              onClick={handleConfirm}
            >
              {t("common.confirm", "确认")}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
};

export default CloseConfirmDialog;
