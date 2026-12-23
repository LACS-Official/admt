import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  makeStyles,
  shorthands,
  Text,
  Switch,
  Select,
  Button,
  Spinner,
  Input,
  Field,
  Divider,
  Badge,
  Dialog,
  DialogSurface,
  DialogBody,
  DialogTitle,
  DialogContent,
  DialogActions,
  tokens,
} from "@fluentui/react-components";
import {
  ArrowDownload24Regular,
  ArrowSync24Regular,
  ArrowCounterclockwise24Regular,
  Delete24Regular,
  CheckmarkCircle24Regular,
  Warning24Regular,
  Info24Regular,
  ChevronRight20Regular,
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import { confirm } from "../../services/confirmService";
import {
  DEFAULT_WEBDAV_CONFIG,
  WebDavConfig,
  WebDavConfigView,
  WebDavEntry,
  backupNow,
  deleteWebDavBackup,
  exportToFile,
  getWebDavConfig,
  hasRollbackPoint,
  importFromFile,
  listWebDavBackups,
  reconfigureAutoBackupScheduler,
  restoreFromRemote,
  rollbackLastImport,
  saveWebDavConfig,
  testWebDavConnection,
} from "../../services/settingsBackupService";

const useStyles = makeStyles({
  container: {
    padding: "0",
    height: "auto",
    overflow: "visible",
    backgroundColor: "transparent",
    width: "100%",
  },
  content: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    width: "100%",
    boxSizing: "border-box",
  },
  fullWidth: {
    gridColumn: "1 / -1",
  },
  stripCard: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    flexWrap: "wrap",
    padding: "10px 4px 0",
    color: "var(--colorNeutralForeground3)",
  },
  card: {
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    boxShadow: "0 1px 2px rgba(0, 0, 0, 0.04)",
    backgroundColor: "var(--colorNeutralBackground1)",
    height: "100%",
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
  chevron: {
    display: "flex",
    alignItems: "center",
    color: "var(--colorNeutralForeground3)",
    flexShrink: 0,
  },
  cardHeader: {
    padding: "10px 14px 4px 14px",
    "& .fui-CardHeader__image": {
      paddingRight: "10px",
    },
  },
  cardContent: {
    padding: "4px 14px 12px 14px",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    flex: 1,
  },
  cardHint: {
    fontSize: "12px",
    color: "var(--colorBrandForeground1)",
    marginTop: "auto",
  },
  titleWithIcon: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    "& svg": {
      width: "20px",
      height: "20px",
    },
  },
  row: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    padding: "4px 0",
  },
  rowInfo: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    flex: 1,
    minWidth: 0,
  },
  muted: {
    color: "var(--colorNeutralForeground3)",
  },
  actions: {
    display: "flex",
    flexWrap: "wrap",
    gap: "8px",
  },
  status: {
    display: "flex",
    alignItems: "flex-start",
    gap: "8px",
    padding: "8px 10px",
    borderRadius: "var(--admt-radius-control)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground2)",
  },
  list: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    maxHeight: "280px",
    overflow: "auto",
  },
  listRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
    padding: "8px 10px",
    borderRadius: "var(--admt-radius-control)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground2)",
  },
  listMeta: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    minWidth: 0,
  },
  fileName: {
    fontFamily: "var(--fontFamilyMonospace)",
    fontSize: "12px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  dialogSurface: {
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    boxShadow: "0 20px 48px -8px rgba(0, 0, 0, 0.24)",
    padding: "20px 24px",
    maxWidth: "560px",
    width: "100%",
  },
  dialogForm: {
    display: "flex",
    flexDirection: "column",
    gap: tokens.spacingVerticalM,
    marginTop: "8px",
  },
  pillButton: {
    borderRadius: "var(--admt-radius-pill)",
    fontWeight: 500,
    padding: "0 16px",
    height: "32px",
    flexShrink: 0,
    transition: "all 0.15s ease",
  },
});

type StatusKind = "success" | "error" | "info";
type BackupCard = "file" | "webdav" | "remote";

interface PanelStatus {
  kind: StatusKind;
  message: string;
}

function formatBytes(size: number): string {
  if (!size) return "-";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function formatTime(seconds: number | null): string {
  if (!seconds) return "—";
  try {
    return new Date(seconds * 1000).toLocaleString();
  } catch {
    return "—";
  }
}

const DataBackupPanel: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();

  const [config, setConfig] = useState<WebDavConfigView>({
    ...DEFAULT_WEBDAV_CONFIG,
    hasPassword: false,
  });
  const [entries, setEntries] = useState<WebDavEntry[]>([]);
  const [status, setStatus] = useState<PanelStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [canRollback, setCanRollback] = useState(false);
  const [activeCard, setActiveCard] = useState<BackupCard | null>(null);

  // WebDAV 配置弹窗（草稿态，取消不落库）
  const [draft, setDraft] = useState<WebDavConfigView>({ ...DEFAULT_WEBDAV_CONFIG, hasPassword: false });
  const [draftPassword, setDraftPassword] = useState("");
  const [dialogStatus, setDialogStatus] = useState<PanelStatus | null>(null);

  const patchDraft = useCallback((updates: Partial<WebDavConfig>) => {
    setDraft((prev) => ({ ...prev, ...updates }));
  }, []);

  const loadConfig = useCallback(async () => {
    const cfg = await getWebDavConfig();
    setConfig(cfg);
    setCanRollback(hasRollbackPoint());
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleExport = async () => {
    setBusy("export");
    try {
      const path = await exportToFile();
      setStatus(
        path
          ? { kind: "success", message: t("settings.data_backup.export_done", { path }) }
          : { kind: "info", message: t("settings.data_backup.cancelled") }
      );
    } catch (error) {
      setStatus({ kind: "error", message: String(error) });
    } finally {
      setBusy(null);
    }
  };

  const handleImport = async () => {
    const ok = await confirm({
      title: t("settings.data_backup.import_title"),
      message: t("settings.data_backup.import_warning"),
      confirmLabel: t("settings.data_backup.import_confirm"),
      danger: true,
    });
    if (!ok) return;
    setBusy("import");
    try {
      const result = await importFromFile();
      if (!result.applied) {
        setStatus({ kind: "error", message: result.reason || t("settings.data_backup.import_failed") });
      }
      // 成功时 applyBundle 会重载窗口，不再回到这里
    } catch (error) {
      setStatus({ kind: "error", message: String(error) });
    } finally {
      setBusy(null);
    }
  };

  const handleRollback = async () => {
    const ok = await confirm({
      title: t("settings.data_backup.rollback_title"),
      message: t("settings.data_backup.rollback_warning"),
      confirmLabel: t("settings.data_backup.rollback_confirm"),
    });
    if (!ok) return;
    setBusy("rollback");
    try {
      if (!rollbackLastImport()) {
        setStatus({ kind: "error", message: t("settings.data_backup.rollback_empty") });
      }
    } finally {
      setBusy(null);
    }
  };

  const persistDraft = async (): Promise<WebDavConfigView> => {
    // WebDavConfigView 比 WebDavConfig 多一个 hasPassword，传给后端时会被忽略
    const saved = await saveWebDavConfig(draft, draftPassword.trim() ? draftPassword.trim() : null);
    setConfig(saved);
    setDraftPassword("");
    // 配置变更后立即重建调度：新启用自动备份时无需等到下次应用启动才生效
    await reconfigureAutoBackupScheduler();
    return saved;
  };

  const closeCard = () => {
    setActiveCard(null);
    setDraftPassword("");
    setDialogStatus(null);
  };

  const handleDialogSave = async () => {
    setBusy("save");
    try {
      await persistDraft();
      closeCard();
      setStatus({ kind: "success", message: t("settings.data_backup.saved") });
    } catch (error) {
      setDialogStatus({ kind: "error", message: String(error) });
    } finally {
      setBusy(null);
    }
  };

  const handleDialogSaveAndTest = async () => {
    setBusy("test");
    try {
      await persistDraft();
      const message = await testWebDavConnection();
      setDialogStatus({ kind: "success", message });
    } catch (error) {
      setDialogStatus({ kind: "error", message: String(error) });
    } finally {
      setBusy(null);
    }
  };

  const handleBackupNow = async () => {
    setBusy("backup");
    setDialogStatus(null);
    try {
      const fileName = await backupNow();
      const message = t("settings.data_backup.backup_done", { file: fileName });
      setDialogStatus({ kind: "success", message });
      setStatus({ kind: "success", message });
      await loadConfig();
    } catch (error) {
      const message = String(error);
      setDialogStatus({ kind: "error", message });
      setStatus({ kind: "error", message });
    } finally {
      setBusy(null);
    }
  };

  const refreshList = async () => {
    setBusy("list");
    try {
      const list = await listWebDavBackups();
      setEntries(list);
    } catch (error) {
      setStatus({ kind: "error", message: String(error) });
    } finally {
      setBusy(null);
    }
  };

  const handleRestore = async (entry: WebDavEntry) => {
    const ok = await confirm({
      title: t("settings.data_backup.restore_title"),
      message: t("settings.data_backup.restore_warning", { file: entry.name }),
      confirmLabel: t("settings.data_backup.restore_confirm"),
      danger: true,
    });
    if (!ok) return;
    setBusy(`restore:${entry.name}`);
    try {
      const result = await restoreFromRemote(entry.name);
      if (!result.applied) {
        setStatus({ kind: "error", message: result.reason || t("settings.data_backup.restore_failed") });
      }
    } catch (error) {
      setStatus({ kind: "error", message: String(error) });
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async (entry: WebDavEntry) => {
    const ok = await confirm({
      title: t("settings.data_backup.delete_title"),
      message: t("settings.data_backup.delete_warning", { file: entry.name }),
      confirmLabel: t("settings.data_backup.delete_confirm"),
      danger: true,
    });
    if (!ok) return;
    setBusy(`delete:${entry.name}`);
    try {
      await deleteWebDavBackup(entry.name);
      setEntries((prev) => prev.filter((e) => e.name !== entry.name));
      setStatus({ kind: "success", message: t("settings.data_backup.delete_done") });
    } catch (error) {
      setStatus({ kind: "error", message: String(error) });
    } finally {
      setBusy(null);
    }
  };

  const openCard = (card: BackupCard) => {
    setStatus(null);
    if (card === "webdav") {
      setDraft({ ...config });
      setDraftPassword("");
      setDialogStatus(null);
    }
    setActiveCard(card);
    if (card === "remote" && config.hasPassword) {
      void refreshList();
    }
  };

  const handleCardKeyDown = (event: React.KeyboardEvent<HTMLElement>, card: BackupCard) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openCard(card);
    }
  };

  const intervalOptions = useMemo(
    () => [
      { value: "0", label: t("settings.data_backup.interval_manual") },
      { value: "6", label: t("settings.data_backup.interval_6h") },
      { value: "12", label: t("settings.data_backup.interval_12h") },
      { value: "24", label: t("settings.data_backup.interval_24h") },
      { value: "72", label: t("settings.data_backup.interval_3d") },
      { value: "168", label: t("settings.data_backup.interval_7d") },
    ],
    [t]
  );

  const renderStatus = (st: PanelStatus) => (
    <div className={styles.status}>
      {st.kind === "success" ? (
        <CheckmarkCircle24Regular style={{ color: "var(--colorStatusSuccessBackground)", flexShrink: 0 }} />
      ) : st.kind === "error" ? (
        <Warning24Regular style={{ color: "var(--colorStatusDangerBackground)", flexShrink: 0 }} />
      ) : (
        <Info24Regular style={{ color: "var(--colorNeutralForeground3)", flexShrink: 0 }} />
      )}
      <Text size={200} style={{ wordBreak: "break-word", minWidth: 0 }}>{st.message}</Text>
    </div>
  );

  const statusIcon =
    status?.kind === "success" ? (
      <CheckmarkCircle24Regular style={{ color: "var(--colorStatusSuccessBackground)" }} />
    ) : status?.kind === "error" ? (
      <Warning24Regular style={{ color: "var(--colorStatusDangerBackground)" }} />
    ) : (
      <Info24Regular style={{ color: "var(--colorNeutralForeground3)" }} />
    );

  return (
    <div className={styles.container}>
      <div className={styles.content}>
        <div className="admt-settings-card">
          {/* 本地文件导入导出 */}
          <div
            className="admt-settings-row admt-settings-row--clickable"
            role="button"
            tabIndex={0}
            aria-label={t("settings.data_backup.file_title")}
            data-settings-section="backup-local"
            data-setting-id="data.local-backup"
            onClick={() => openCard("file")}
            onKeyDown={(event) => handleCardKeyDown(event, "file")}
          >
            <div className="admt-settings-row-info">
              <span className="admt-settings-row-title">{t("settings.data_backup.file_title")}</span>
              <span className="admt-settings-row-desc">{t("settings.data_backup.file_desc")}</span>
              <span className="admt-settings-row-desc">{t("settings.data_backup.file_summary")}</span>
            </div>
            <div className="admt-settings-row-control">
              <ChevronRight20Regular style={{ width: 18, height: 18 }} />
            </div>
          </div>

          {/* WebDAV 自动备份 */}
          <div
            className="admt-settings-row admt-settings-row--clickable"
            role="button"
            tabIndex={0}
            aria-label={t("settings.data_backup.webdav_title")}
            data-settings-section="backup-webdav"
            data-setting-id="data.webdav"
            onClick={() => openCard("webdav")}
            onKeyDown={(event) => handleCardKeyDown(event, "webdav")}
          >
            <div className="admt-settings-row-info">
              <span className="admt-settings-row-title">{t("settings.data_backup.webdav_title")}</span>
              <span className="admt-settings-row-desc">{t("settings.data_backup.webdav_desc")}</span>
              <span className="admt-settings-row-desc">
                {t("settings.data_backup.auto_enable")}:{" "}
                {config.enabled
                  ? t("settings.data_backup.auto_enabled")
                  : t("settings.data_backup.auto_disabled")}
                {" · "}
                {t("settings.data_backup.last_backup")}: {formatTime(config.lastBackupAt)}
                {config.lastBackupStatus ? `（${config.lastBackupStatus}）` : ""}
              </span>
            </div>
            <div className="admt-settings-row-control">
              <Badge appearance="tint" color={config.hasPassword ? "success" : "subtle"}>
                {config.hasPassword
                  ? t("settings.data_backup.credential_ready")
                  : t("settings.data_backup.credential_missing")}
              </Badge>
              <ChevronRight20Regular style={{ width: 18, height: 18 }} />
            </div>
          </div>

          {/* 云端备份版本 */}
          <div
            className="admt-settings-row admt-settings-row--clickable"
            role="button"
            tabIndex={0}
            aria-label={t("settings.data_backup.remote_title")}
            data-settings-section="backup-cloud"
            data-setting-id="data.cloud-backup"
            onClick={() => openCard("remote")}
            onKeyDown={(event) => handleCardKeyDown(event, "remote")}
          >
            <div className="admt-settings-row-info">
              <span className="admt-settings-row-title">{t("settings.data_backup.remote_title")}</span>
              <span className="admt-settings-row-desc">{t("settings.data_backup.remote_desc")}</span>
              <span className="admt-settings-row-desc">
                {entries.length > 0
                  ? t("settings.data_backup.remote_summary", { count: entries.length })
                  : t("settings.data_backup.remote_summary_empty")}
              </span>
            </div>
            <div className="admt-settings-row-control">
              <ChevronRight20Regular style={{ width: 18, height: 18 }} />
            </div>
          </div>
        </div>

        <div className={styles.stripCard}>
          {statusIcon}
          <Text size={200}>
            {status?.message || t("settings.data_backup.status_idle")}
          </Text>
          <Text size={200} className={styles.muted} style={{ marginLeft: "auto" }}>
            {t("settings.data_backup.security_note")}
          </Text>
        </div>
      </div>

      {/* 本地文件导入导出弹窗 */}
      <Dialog
        open={activeCard === "file"}
        onOpenChange={(_, data) => {
          if (!data.open) closeCard();
        }}
      >
        <DialogSurface className={styles.dialogSurface}>
          <DialogBody>
            <DialogTitle>{t("settings.data_backup.file_title")}</DialogTitle>
            <DialogContent className={styles.dialogForm}>
              <Text size={200} className={styles.muted}>
                {t("settings.data_backup.file_desc")}
              </Text>
              <div className={styles.actions}>
                <Button
                  appearance="primary"
                  icon={<ArrowDownload24Regular />}
                  onClick={handleExport}
                  disabled={busy !== null}
                >
                  {busy === "export" ? <Spinner size="tiny" /> : t("settings.data_backup.export")}
                </Button>
                <Button
                  icon={<ArrowCounterclockwise24Regular />}
                  onClick={handleImport}
                  disabled={busy !== null}
                >
                  {busy === "import" ? <Spinner size="tiny" /> : t("settings.data_backup.import")}
                </Button>
                <Button
                  appearance="subtle"
                  onClick={handleRollback}
                  disabled={busy !== null || !canRollback}
                >
                  {busy === "rollback" ? <Spinner size="tiny" /> : t("settings.data_backup.rollback")}
                </Button>
              </div>
              {status && renderStatus(status)}
              <Divider />
              <Text size={200} className={styles.muted}>
                {t("settings.data_backup.file_scope")}
              </Text>
            </DialogContent>
            <DialogActions style={{ marginTop: "16px" }}>
              <Button appearance="primary" className={styles.pillButton} onClick={closeCard}>
                {t("common.close")}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* WebDAV 配置弹窗 */}
      <Dialog
        open={activeCard === "webdav"}
        onOpenChange={(_, data) => {
          if (!data.open) closeCard();
        }}
      >
        <DialogSurface className={styles.dialogSurface}>
          <DialogBody>
            <DialogTitle>{t("settings.data_security.webdav_settings")}</DialogTitle>
            <DialogContent className={styles.dialogForm}>
              <div className={styles.row}>
                <div className={styles.rowInfo}>
                  <Text size={300}>{t("settings.data_backup.last_backup")}</Text>
                  <Text size={200} className={styles.muted}>
                    {formatTime(config.lastBackupAt)}
                    {config.lastBackupStatus ? `（${config.lastBackupStatus}）` : ""}
                  </Text>
                </div>
                <Button
                  icon={<ArrowDownload24Regular />}
                  onClick={handleBackupNow}
                  disabled={busy !== null || !config.hasPassword}
                >
                  {busy === "backup" ? <Spinner size="tiny" /> : t("settings.data_backup.backup_now")}
                </Button>
              </div>
              <Field label={t("settings.data_backup.webdav_url")}>
                <Input
                  value={draft.baseUrl}
                  placeholder="https://dav.example.com/remote.php/dav/files/user"
                  onChange={(_, data) => patchDraft({ baseUrl: data.value })}
                />
              </Field>
              <Field label={t("settings.data_backup.webdav_username")}>
                <Input
                  value={draft.username}
                  onChange={(_, data) => patchDraft({ username: data.value })}
                />
              </Field>
              <Field
                label={t("settings.data_backup.webdav_password")}
                hint={
                  draft.hasPassword
                    ? t("settings.data_backup.password_keep_hint")
                    : t("settings.data_backup.password_encrypt_hint")
                }
              >
                <Input
                  type="password"
                  value={draftPassword}
                  placeholder={draft.hasPassword ? "••••••••" : ""}
                  onChange={(_, data) => setDraftPassword(data.value)}
                />
              </Field>
              <Field label={t("settings.data_backup.webdav_dir")}>
                <Input
                  value={draft.remoteDir}
                  placeholder="ADMT/backups"
                  onChange={(_, data) => patchDraft({ remoteDir: data.value })}
                />
              </Field>

              <div className={styles.row}>
                <div className={styles.rowInfo}>
                  <Text size={300}>{t("settings.data_backup.auto_enable")}</Text>
                  <Text size={200} className={styles.muted}>
                    {t("settings.data_backup.auto_enable_desc")}
                  </Text>
                </div>
                <Switch
                  checked={draft.enabled}
                  onChange={(_, data) => patchDraft({ enabled: data.checked })}
                />
              </div>

              <div className={styles.row}>
                <div className={styles.rowInfo}>
                  <Text size={300}>{t("settings.data_backup.backup_on_start")}</Text>
                  <Text size={200} className={styles.muted}>
                    {t("settings.data_backup.backup_on_start_desc")}
                  </Text>
                </div>
                <Switch
                  checked={draft.backupOnStart}
                  onChange={(_, data) => patchDraft({ backupOnStart: data.checked })}
                />
              </div>

              <div className={styles.row}>
                <div className={styles.rowInfo}>
                  <Text size={300}>{t("settings.data_backup.interval")}</Text>
                  <Text size={200} className={styles.muted}>
                    {t("settings.data_backup.interval_desc")}
                  </Text>
                </div>
                <Select
                  value={String(draft.intervalHours)}
                  onChange={(_, data) => patchDraft({ intervalHours: Number(data.value) })}
                  style={{ minWidth: "150px" }}
                >
                  {intervalOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div className={styles.row}>
                <div className={styles.rowInfo}>
                  <Text size={300}>{t("settings.data_backup.keep_versions")}</Text>
                  <Text size={200} className={styles.muted}>
                    {t("settings.data_backup.keep_versions_desc")}
                  </Text>
                </div>
                <Select
                  value={String(draft.keepVersions)}
                  onChange={(_, data) => patchDraft({ keepVersions: Number(data.value) })}
                  style={{ minWidth: "110px" }}
                >
                  {[3, 5, 7, 14, 30].map((n) => (
                    <option key={n} value={String(n)}>
                      {t("settings.data_backup.keep_count", { count: n })}
                    </option>
                  ))}
                </Select>
              </div>

              <div className={styles.row}>
                <div className={styles.rowInfo}>
                  <Text size={300}>{t("settings.data_backup.allow_http")}</Text>
                  <Text size={200} className={styles.muted}>
                    {t("settings.data_backup.allow_http_desc")}
                  </Text>
                </div>
                <Switch
                  checked={draft.allowInsecureHttp}
                  onChange={(_, data) => patchDraft({ allowInsecureHttp: data.checked })}
                />
              </div>

              {dialogStatus && renderStatus(dialogStatus)}
            </DialogContent>
            <DialogActions style={{ marginTop: "16px" }}>
              <Button
                appearance="subtle"
                className={styles.pillButton}
                onClick={closeCard}
              >
                {t("common.cancel", "取消")}
              </Button>
              <Button
                className={styles.pillButton}
                onClick={handleDialogSaveAndTest}
                disabled={busy !== null}
              >
                {busy === "test" ? <Spinner size="tiny" /> : t("settings.data_backup.test")}
              </Button>
              <Button
                appearance="primary"
                className={styles.pillButton}
                onClick={handleDialogSave}
                disabled={busy !== null}
              >
                {busy === "save" ? <Spinner size="tiny" /> : t("settings.data_backup.save")}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* 云端备份版本弹窗 */}
      <Dialog
        open={activeCard === "remote"}
        onOpenChange={(_, data) => {
          if (!data.open) closeCard();
        }}
      >
        <DialogSurface className={styles.dialogSurface} style={{ maxWidth: "600px" }}>
          <DialogBody>
            <DialogTitle>{t("settings.data_backup.remote_title")}</DialogTitle>
            <DialogContent className={styles.dialogForm}>
              <div className={styles.row}>
                <Text size={200} className={styles.muted} style={{ flex: 1 }}>
                  {t("settings.data_backup.remote_desc")}
                </Text>
                <Button
                  size="small"
                  appearance="subtle"
                  icon={<ArrowSync24Regular />}
                  onClick={refreshList}
                  disabled={busy !== null || !config.hasPassword}
                >
                  {busy === "list" ? <Spinner size="tiny" /> : t("settings.data_backup.refresh")}
                </Button>
              </div>
              {status && renderStatus(status)}
              {entries.length === 0 ? (
                <Text size={200} className={styles.muted}>
                  {t("settings.data_backup.empty_list")}
                </Text>
              ) : (
                <div className={styles.list}>
                  {entries.map((entry) => (
                    <div key={entry.name} className={styles.listRow}>
                      <div className={styles.listMeta}>
                        <Text className={styles.fileName}>{entry.name}</Text>
                        <Text size={200} className={styles.muted}>
                          {formatBytes(entry.size)} · {entry.modified || "—"}
                        </Text>
                      </div>
                      <div className={styles.actions}>
                        <Button
                          size="small"
                          onClick={() => handleRestore(entry)}
                          disabled={busy !== null}
                        >
                          {busy === `restore:${entry.name}` ? (
                            <Spinner size="tiny" />
                          ) : (
                            t("settings.data_backup.restore")
                          )}
                        </Button>
                        <Button
                          size="small"
                          appearance="subtle"
                          icon={<Delete24Regular />}
                          onClick={() => handleDelete(entry)}
                          disabled={busy !== null}
                          aria-label={t("settings.data_backup.delete")}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </DialogContent>
            <DialogActions style={{ marginTop: "16px" }}>
              <Button appearance="primary" className={styles.pillButton} onClick={closeCard}>
                {t("common.close")}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
};

export default DataBackupPanel;
