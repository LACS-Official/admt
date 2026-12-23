import React, { useState } from "react";
import {
  Text,
  Button,
  Checkbox,
  Input,
  Field,
  Dialog,
  DialogSurface,
  DialogBody,
  DialogTitle,
  DialogContent,
  DialogActions,
  makeStyles,
  shorthands,
  tokens,
  Badge,
  Spinner,
} from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import {
  ShieldKeyhole24Regular,
  Broom24Regular,
  Warning24Regular,
  ArrowReset24Regular,
  LockClosed20Regular,
  LockOpen20Regular,
  Key20Regular,
  ChevronRight20Regular,
  CheckmarkCircle24Regular,
} from "@fluentui/react-icons";
import { useSecurityStore } from "../../stores/securityStore";
import { useAppStore } from "../../stores/appStore";
import { verifySecurityAction } from "../Common/SecurityVerificationDialog";

const useStyles = makeStyles({
  container: {
    padding: "0",
    height: "auto",
    overflowY: "visible",
    backgroundColor: "transparent",
    boxSizing: "border-box",
    width: "100%",
  },
  gridContent: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "12px",
    margin: "0 auto",
    width: "100%",
    boxSizing: "border-box",
    alignItems: "start",
    "@media (max-width: 820px)": {
      gridTemplateColumns: "1fr",
    },
  },
  column: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    minWidth: 0,
  },
  bentoCard: {
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke1)",
    boxShadow: "0 1px 2px rgba(0, 0, 0, 0.04)",
    backgroundColor: "var(--colorNeutralBackground1)",
    display: "flex",
    flexDirection: "column",
    boxSizing: "border-box",
  },
  clickableCard: {
    cursor: "pointer",
    transition: "border-color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease",
    ":hover": {
      ...shorthands.borderColor("var(--colorBrandStroke1)"),
      backgroundColor: "var(--colorNeutralBackground1Hover)",
      boxShadow: "0 2px 8px rgba(0, 0, 0, 0.08)",
    },
    ":focus-visible": {
      outline: "2px solid var(--colorBrandForeground1)",
      outlineOffset: "2px",
    },
  },
  cardHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "10px 14px",
    borderBottom: "1px solid var(--colorNeutralStroke2)",
    gap: "10px",
  },
  headerLeft: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    minWidth: 0,
  },
  headerRight: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    flexShrink: 0,
  },
  chevron: {
    color: "var(--colorNeutralForeground3)",
    display: "flex",
    alignItems: "center",
    "& svg": {
      width: "20px",
      height: "20px",
    },
  },
  iconSquircle: {
    width: "32px",
    height: "32px",
    borderRadius: "var(--admt-radius-control)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 113, 227, 0.12)",
    color: "var(--colorBrandForeground1)",
    flexShrink: 0,
    "& svg": {
      width: "20px",
      height: "20px",
    },
  },
  iconSquircleDanger: {
    width: "32px",
    height: "32px",
    borderRadius: "var(--admt-radius-control)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(239, 68, 68, 0.12)",
    color: "var(--colorPaletteRedForeground1)",
    flexShrink: 0,
    "& svg": {
      width: "20px",
      height: "20px",
    },
  },
  headerTitles: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    minWidth: 0,
  },
  headerTitle: {
    fontWeight: 600,
    fontSize: "14px",
    color: "var(--colorNeutralForeground1)",
    letterSpacing: "-0.01em",
  },
  headerSubtitle: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground2)",
    lineHeight: "1.4",
  },
  cardContent: {
    padding: "8px 14px 12px 14px",
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    flex: 1,
  },
  summaryText: {
    color: "var(--colorNeutralForeground2)",
    fontSize: "12px",
    lineHeight: "1.4",
  },
  cardHint: {
    fontSize: "12px",
    color: "var(--colorBrandForeground1)",
    marginTop: "auto",
  },
  settingRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "10px 0",
    borderBottom: "1px solid var(--colorNeutralStroke2)",
    gap: "16px",
    "&:last-child": {
      borderBottom: "none",
    },
  },
  settingRowStacked: {
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    padding: "10px 0",
    borderBottom: "1px solid var(--colorNeutralStroke2)",
    gap: "8px",
  },
  rowInfo: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    fontWeight: 600,
    fontSize: "13px",
    color: "var(--colorNeutralForeground1)",
  },
  rowDescription: {
    color: "var(--colorNeutralForeground2)",
    fontSize: "12px",
    lineHeight: "1.4",
  },
  badgePill: {
    borderRadius: "var(--admt-radius-pill)",
    fontWeight: 600,
    fontSize: "11px",
    padding: "3px 10px",
  },
  checkboxGrid: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "8px 12px",
    padding: "10px 12px",
    marginTop: "6px",
    backgroundColor: "var(--colorNeutralBackground2)",
    borderRadius: "var(--admt-radius-panel)",
    border: "1px solid var(--colorNeutralStroke2)",
    "@media (max-width: 560px)": {
      gridTemplateColumns: "1fr",
    },
  },
  dangerBox: {
    padding: "12px 14px",
    borderRadius: "var(--admt-radius-panel)",
    backgroundColor: "rgba(239, 68, 68, 0.08)",
    border: "1px solid rgba(239, 68, 68, 0.24)",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  pillButton: {
    borderRadius: "var(--admt-radius-pill)",
    fontWeight: 500,
    padding: "0 16px",
    height: "32px",
    flexShrink: 0,
    transition: "all 0.15s ease",
  },
  dangerButton: {
    borderRadius: "var(--admt-radius-pill)",
    fontWeight: 500,
    padding: "0 16px",
    height: "32px",
    backgroundColor: "var(--colorPaletteRedBackground3)",
    color: "var(--colorPaletteRedForeground1)",
    border: "none",
    flexShrink: 0,
    whiteSpace: "nowrap",
    ":hover": {
      backgroundColor: "var(--colorPaletteRedBackground2)",
    },
  },
  dialogSurface: {
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    boxShadow: "0 20px 48px -8px rgba(0, 0, 0, 0.24)",
    padding: "20px 24px",
    maxWidth: "520px",
    width: "100%",
  },
  dialogContent: {
    display: "flex",
    flexDirection: "column",
    gap: tokens.spacingVerticalM,
    marginTop: "8px",
  },
  noticeBox: {
    display: "flex",
    alignItems: "flex-start",
    gap: "8px",
    padding: "8px 10px",
    borderRadius: "var(--admt-radius-control)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground2)",
  },
  actionGroup: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "8px",
  },
});

type PrivacyCardKey = "security" | "cache" | "danger";
type SecurityView = "overview" | "setPassword" | "removePassword";
type NoticeKind = "success" | "info" | "error";

interface Notice {
  kind: NoticeKind;
  message: string;
}

export const PrivacyManagementPanel: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();
  const { setStatusBarMessage } = useAppStore();

  const {
    isPasswordEnabled,
    protectedActions,
    setPassword,
    removePassword,
    toggleProtectedAction,
  } = useSecurityStore();

  const [activeCard, setActiveCard] = useState<PrivacyCardKey | null>(null);
  const [securityView, setSecurityView] = useState<SecurityView>("overview");
  const [securityNotice, setSecurityNotice] = useState<Notice | null>(null);
  const [cacheStatus, setCacheStatus] = useState<Notice | null>(null);
  const [cleaningCache, setCleaningCache] = useState(false);
  const [resetting, setResetting] = useState(false);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [formError, setFormError] = useState("");

  const protectedCount = Object.values(protectedActions).filter(Boolean).length;

  const resetForms = () => {
    setSecurityView("overview");
    setNewPassword("");
    setConfirmPassword("");
    setCurrentPassword("");
    setFormError("");
  };

  const openCard = (card: PrivacyCardKey) => {
    resetForms();
    setSecurityNotice(null);
    setCacheStatus(null);
    setActiveCard(card);
  };

  const closeDialog = () => {
    resetForms();
    setSecurityNotice(null);
    setCacheStatus(null);
    setActiveCard(null);
  };

  const handleCardKeyDown = (event: React.KeyboardEvent<HTMLDivElement>, card: PrivacyCardKey) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openCard(card);
    }
  };

  const handleOpenSetView = () => {
    setNewPassword("");
    setConfirmPassword("");
    setFormError("");
    setSecurityNotice(null);
    setSecurityView("setPassword");
  };

  const handleBackToOverview = () => {
    resetForms();
  };

  const handleSaveNewPassword = () => {
    if (newPassword.length < 4) {
      setFormError(t("privacy.dialog_pwd_min_len"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setFormError(t("privacy.dialog_pwd_mismatch"));
      return;
    }

    const success = setPassword(newPassword);
    if (success) {
      resetForms();
      setSecurityNotice({ kind: "success", message: t("privacy.dialog_pwd_saved") });
      setStatusBarMessage({
        type: "success",
        message: t("privacy.dialog_pwd_saved"),
      });
    } else {
      setFormError("保存密码失败");
    }
  };

  const handleOpenRemoveView = () => {
    setCurrentPassword("");
    setFormError("");
    setSecurityNotice(null);
    setSecurityView("removePassword");
  };

  const handleConfirmRemovePassword = () => {
    const success = removePassword(currentPassword);
    if (success) {
      resetForms();
      setSecurityNotice({ kind: "info", message: t("privacy.dialog_pwd_disabled") });
      setStatusBarMessage({
        type: "info",
        message: t("privacy.dialog_pwd_disabled"),
      });
    } else {
      setFormError(t("privacy.dialog_pwd_current_error"));
    }
  };

  const handleCleanCache = async () => {
    setCleaningCache(true);
    setCacheStatus(null);
    try {
      await invoke("clear_all_cache");
      const message = t("privacy.cache_cleaned_msg");
      setCacheStatus({ kind: "success", message });
      setStatusBarMessage({ type: "success", message });
    } catch (error) {
      const message = `${t("privacy.cache_cleanup_failed")}: ${String(error)}`;
      setCacheStatus({ kind: "error", message });
      setStatusBarMessage({ type: "error", message });
    } finally {
      setCleaningCache(false);
    }
  };

  const handleResetApplication = async () => {
    setResetting(true);
    try {
      const passed = await verifySecurityAction("resetApp", t("privacy.danger_warning_title"));
      if (!passed) return;

      try {
        localStorage.clear();
        const { relaunch } = await import("@tauri-apps/plugin-process");
        await relaunch();
      } catch {
        window.location.reload();
      }
    } finally {
      setResetting(false);
    }
  };

  const noticeIcon = (kind: NoticeKind) =>
    kind === "success" ? (
      <CheckmarkCircle24Regular style={{ color: "var(--colorStatusSuccessBackground)", flexShrink: 0 }} />
    ) : kind === "error" ? (
      <Warning24Regular style={{ color: "var(--colorStatusDangerBackground)", flexShrink: 0 }} />
    ) : (
      <ShieldKeyhole24Regular style={{ color: "var(--colorNeutralForeground3)", flexShrink: 0 }} />
    );

  const renderNotice = (notice: Notice) => (
    <div className={styles.noticeBox}>
      {noticeIcon(notice.kind)}
      <Text size={200} style={{ wordBreak: "break-word", minWidth: 0 }}>
        {notice.message}
      </Text>
    </div>
  );

  const renderSecurityDialog = () => {
    if (securityView === "setPassword" || securityView === "removePassword") {
      const isSet = securityView === "setPassword";
      return (
        <>
          <DialogTitle>
            {isSet
              ? isPasswordEnabled
                ? t("privacy.dialog_change_pwd_title")
                : t("privacy.dialog_set_pwd_title")
              : t("privacy.btn_disable_password")}
          </DialogTitle>
          <DialogContent className={styles.dialogContent}>
            {isSet ? (
              <>
                <Field
                  label={t("privacy.dialog_pwd_new_label")}
                  validationState={formError ? "error" : "none"}
                >
                  <Input
                    type="password"
                    value={newPassword}
                    onChange={(_, d) => { setNewPassword(d.value); setFormError(""); }}
                    placeholder="••••••••"
                  />
                </Field>
                <Field
                  label={t("privacy.dialog_pwd_confirm_label")}
                  validationState={formError ? "error" : "none"}
                  validationMessage={formError || undefined}
                >
                  <Input
                    type="password"
                    value={confirmPassword}
                    onChange={(_, d) => { setConfirmPassword(d.value); setFormError(""); }}
                    placeholder="••••••••"
                  />
                </Field>
              </>
            ) : (
              <>
                <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>
                  {t("privacy.dialog_pwd_current_hint")}
                </Text>
                <Field
                  label={t("privacy.dialog_pwd_current_label")}
                  validationState={formError ? "error" : "none"}
                  validationMessage={formError || undefined}
                >
                  <Input
                    type="password"
                    value={currentPassword}
                    onChange={(_, d) => { setCurrentPassword(d.value); setFormError(""); }}
                    placeholder="••••••••"
                  />
                </Field>
              </>
            )}
          </DialogContent>
          <DialogActions style={{ marginTop: "16px" }}>
            <Button appearance="subtle" className={styles.pillButton} onClick={handleBackToOverview}>
              {t("privacy.btn_back")}
            </Button>
            <Button
              appearance="primary"
              className={styles.pillButton}
              onClick={isSet ? handleSaveNewPassword : handleConfirmRemovePassword}
            >
              {t("common.confirm", "确定")}
            </Button>
          </DialogActions>
        </>
      );
    }

    return (
      <>
        <DialogTitle>{t("privacy.security_barrier_title")}</DialogTitle>
        <DialogContent className={styles.dialogContent}>
          <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>
            {t("privacy.security_barrier_desc")}
          </Text>
          {securityNotice && renderNotice(securityNotice)}
          <div className={styles.settingRowStacked}>
            <div className={styles.rowInfo}>
              <span className={styles.rowTitle}>{t("privacy.password_shield")}</span>
              <span className={styles.rowDescription}>{t("privacy.password_shield_desc")}</span>
            </div>
            <div className={styles.actionGroup}>
              {isPasswordEnabled ? (
                <>
                  <Button
                    size="small"
                    className={styles.pillButton}
                    icon={<Key20Regular />}
                    onClick={handleOpenSetView}
                  >
                    {t("privacy.btn_change_password")}
                  </Button>
                  <Button
                    size="small"
                    appearance="subtle"
                    className={styles.pillButton}
                    icon={<LockOpen20Regular />}
                    onClick={handleOpenRemoveView}
                  >
                    {t("privacy.btn_disable_password")}
                  </Button>
                </>
              ) : (
                <Button
                  appearance="primary"
                  size="small"
                  className={styles.pillButton}
                  icon={<LockClosed20Regular />}
                  onClick={handleOpenSetView}
                >
                  {t("privacy.btn_set_password")}
                </Button>
              )}
            </div>
          </div>

          {isPasswordEnabled && (
            <div>
              <Text weight="semibold" size={200} block style={{ color: "var(--colorNeutralForeground1)" }}>
                {t("privacy.protected_scope_title")}
              </Text>
              <div className={styles.checkboxGrid}>
                <Checkbox
                  checked={protectedActions.rootFlash}
                  onChange={(_, d) => toggleProtectedAction("rootFlash", !!d.checked)}
                  label={t("privacy.scope_root")}
                />
                <Checkbox
                  checked={protectedActions.fastbootFlash}
                  onChange={(_, d) => toggleProtectedAction("fastbootFlash", !!d.checked)}
                  label={t("privacy.scope_fastboot")}
                />
                <Checkbox
                  checked={protectedActions.wipeDevice}
                  onChange={(_, d) => toggleProtectedAction("wipeDevice", !!d.checked)}
                  label={t("privacy.scope_wipe")}
                />
                <Checkbox
                  checked={protectedActions.resetApp}
                  onChange={(_, d) => toggleProtectedAction("resetApp", !!d.checked)}
                  label={t("privacy.scope_reset")}
                />
              </div>
            </div>
          )}
        </DialogContent>
        <DialogActions style={{ marginTop: "16px" }}>
          <Button appearance="primary" className={styles.pillButton} onClick={closeDialog}>
            {t("common.close")}
          </Button>
        </DialogActions>
      </>
    );
  };

  const renderCacheDialog = () => (
    <>
      <DialogTitle>{t("privacy.storage_cache_title")}</DialogTitle>
      <DialogContent className={styles.dialogContent}>
        <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>
          {t("privacy.storage_cache_desc")}
        </Text>
        <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>
          {t("privacy.cache_cleanup_desc")}
        </Text>
        {cacheStatus && renderNotice(cacheStatus)}
      </DialogContent>
      <DialogActions style={{ marginTop: "16px" }}>
        <Button
          appearance="subtle"
          className={styles.pillButton}
          onClick={closeDialog}
          disabled={cleaningCache}
        >
          {t("common.close")}
        </Button>
        <Button
          appearance="primary"
          className={styles.pillButton}
          icon={<Broom24Regular />}
          disabled={cleaningCache}
          onClick={handleCleanCache}
        >
          {cleaningCache ? <Spinner size="tiny" /> : t("privacy.btn_clean_now")}
        </Button>
      </DialogActions>
    </>
  );

  const renderDangerDialog = () => (
    <>
      <DialogTitle>{t("privacy.danger_zone_title")}</DialogTitle>
      <DialogContent className={styles.dialogContent}>
        <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>
          {t("privacy.danger_zone_desc")}
        </Text>
        <div className={styles.dangerBox}>
          <Text weight="semibold" style={{ color: "var(--colorPaletteRedForeground1)" }}>
            {t("privacy.danger_warning_title")}
          </Text>
          <Text className={styles.rowDescription}>
            {t("privacy.danger_warning_desc")}
          </Text>
        </div>
      </DialogContent>
      <DialogActions style={{ marginTop: "16px" }}>
        <Button
          appearance="subtle"
          className={styles.pillButton}
          onClick={closeDialog}
          disabled={resetting}
        >
          {t("common.cancel", "取消")}
        </Button>
        <Button
          className={styles.dangerButton}
          icon={<ArrowReset24Regular />}
          onClick={handleResetApplication}
          disabled={resetting}
        >
          {t("privacy.btn_reset_app")}
        </Button>
      </DialogActions>
    </>
  );

  return (
    <div className={styles.container}>
      <div className="admt-settings-card">
        <div
          className="admt-settings-row admt-settings-row--clickable"
          role="button"
          tabIndex={0}
          aria-label={t("privacy.security_barrier_title")}
          data-settings-section="privacy-security"
          data-setting-id="data.security-barrier"
          onClick={() => openCard("security")}
          onKeyDown={(event) => handleCardKeyDown(event, "security")}
        >
          <div className="admt-settings-row-info">
            <span className="admt-settings-row-title">{t("privacy.security_barrier_title")}</span>
            <span className="admt-settings-row-desc">{t("privacy.security_barrier_desc")}</span>
            <span className="admt-settings-row-desc">
              {isPasswordEnabled
                ? t("privacy.security_summary_enabled", { count: protectedCount })
                : t("privacy.security_summary_disabled")}
            </span>
          </div>
          <div className="admt-settings-row-control">
            <Badge
              className={styles.badgePill}
              appearance="tint"
              color={isPasswordEnabled ? "success" : "informative"}
            >
              {isPasswordEnabled ? t("privacy.password_enabled_badge") : t("privacy.password_disabled_badge")}
            </Badge>
            <ChevronRight20Regular style={{ width: 18, height: 18 }} />
          </div>
        </div>

        <div
          className="admt-settings-row admt-settings-row--clickable"
          role="button"
          tabIndex={0}
          aria-label={t("privacy.storage_cache_title")}
          data-settings-section="privacy-cache"
          data-setting-id="data.cache"
          onClick={() => openCard("cache")}
          onKeyDown={(event) => handleCardKeyDown(event, "cache")}
        >
          <div className="admt-settings-row-info">
            <span className="admt-settings-row-title">{t("privacy.storage_cache_title")}</span>
            <span className="admt-settings-row-desc">{t("privacy.storage_cache_desc")}</span>
            <span className="admt-settings-row-desc">{t("privacy.cache_cleanup_desc")}</span>
          </div>
          <div className="admt-settings-row-control">
            <ChevronRight20Regular style={{ width: 18, height: 18 }} />
          </div>
        </div>

        <div
          className="admt-settings-row admt-settings-row--clickable"
          role="button"
          tabIndex={0}
          aria-label={t("privacy.danger_zone_title")}
          data-settings-section="privacy-danger"
          data-setting-id="data.danger"
          onClick={() => openCard("danger")}
          onKeyDown={(event) => handleCardKeyDown(event, "danger")}
        >
          <div className="admt-settings-row-info">
            <span className="admt-settings-row-title">{t("privacy.danger_zone_title")}</span>
            <span className="admt-settings-row-desc">{t("privacy.danger_zone_desc")}</span>
            <span className="admt-settings-row-desc admt-settings-row-desc--danger">
              {t("privacy.danger_warning_desc")}
            </span>
          </div>
          <div className="admt-settings-row-control">
            <ChevronRight20Regular style={{ width: 18, height: 18 }} />
          </div>
        </div>
      </div>

      {/* 卡片操作弹窗：安全屏障 / 缓存清理 / 危险操作 */}
      <Dialog
        open={activeCard !== null}
        onOpenChange={(_, data) => {
          if (!data.open) closeDialog();
        }}
      >
        <DialogSurface className={styles.dialogSurface}>
          <DialogBody>
            {activeCard === "security" && renderSecurityDialog()}
            {activeCard === "cache" && renderCacheDialog()}
            {activeCard === "danger" && renderDangerDialog()}
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
};

export default PrivacyManagementPanel;
