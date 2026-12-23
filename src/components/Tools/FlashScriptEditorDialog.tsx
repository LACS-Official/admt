import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Badge,
  Button,
  Dialog,
  DialogSurface,
  Dropdown,
  Option,
  Spinner,
  Text,
  makeStyles,
} from "@fluentui/react-components";
import {
  ArrowSync24Regular,
  Dismiss24Regular,
  DocumentText24Regular,
  Edit24Regular,
  Save24Regular,
} from "@fluentui/react-icons";
import { readDir } from "@tauri-apps/plugin-fs";
import { useTranslation } from "react-i18next";
import {
  FlashScriptInfo,
  readFlashScript,
  writeFlashScript,
} from "../../services/flashPackageService";
import { confirm } from "../../services/confirmService";
import { useAppStore } from "../../stores/appStore";
import { logService } from "../../services/logService";

const useStyles = makeStyles({
  surface: {
    padding: "0",
    width: "min(1080px, 94vw)",
    maxWidth: "min(1080px, 94vw)",
    height: "min(780px, 88vh)",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    borderRadius: "var(--admt-radius-panel)",
    backgroundColor: "var(--colorNeutralBackground1)",
  },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "14px 20px",
    flexShrink: 0,
    borderBottom: "1px solid var(--colorNeutralStroke2)",
  },
  headerTitle: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
  },
  toolbar: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexWrap: "wrap",
    padding: "10px 20px",
    flexShrink: 0,
    borderBottom: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground2)",
  },
  editorWrap: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    padding: "12px 20px",
    backgroundColor: "var(--colorNeutralBackground2)",
  },
  textarea: {
    flex: 1,
    width: "100%",
    minHeight: 0,
    resize: "none",
    outline: "none",
    boxSizing: "border-box",
    padding: "14px",
    fontFamily: "'JetBrains Mono', 'Cascadia Mono', Consolas, monospace",
    fontSize: "13px",
    lineHeight: 1.55,
    whiteSpace: "pre",
    overflow: "auto",
    tabSize: 4,
    color: "var(--colorNeutralForeground1)",
    backgroundColor: "var(--colorNeutralBackground1)",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-panel)",
  },
  empty: {
    flex: 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "8px",
    color: "var(--colorNeutralForeground3)",
  },
  errorBar: {
    margin: "0 20px 8px",
    padding: "8px 12px",
    flexShrink: 0,
    borderRadius: "var(--admt-radius-panel)",
    backgroundColor: "var(--colorPaletteRedBackground1)",
    border: "1px solid var(--colorPaletteRedBorder1)",
    color: "var(--colorPaletteRedForeground1)",
    fontSize: "12px",
    wordBreak: "break-all",
  },
  footer: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    padding: "12px 20px",
    flexShrink: 0,
    borderTop: "1px solid var(--colorNeutralStroke2)",
  },
  footerPath: {
    flex: 1,
    minWidth: 0,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    fontFamily: "'JetBrains Mono', Consolas, monospace",
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
  },
  footerButtons: {
    display: "flex",
    gap: "8px",
    alignItems: "center",
    flexShrink: 0,
  },
});

interface ScriptFile {
  name: string;
  path: string;
}

interface FlashScriptEditorDialogProps {
  open: boolean;
  /** 线刷包目录（flash_all*.bat 所在目录） */
  directory: string;
  /** 打开时优先选中的脚本文件名或完整路径 */
  initialScript?: string;
  onClose: () => void;
  /** 保存成功后回调，携带最新脚本解析信息（ARB 等级 / 机型等） */
  onSaved?: (info: FlashScriptInfo) => void;
}

const SCRIPT_EXT = /\.(bat|cmd|sh|txt)$/i;

function joinPath(dir: string, name: string): string {
  const sep = dir.includes("\\") ? "\\" : "/";
  return `${dir.replace(/[\\/]+$/, "")}${sep}${name}`;
}

function baseName(p: string): string {
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

const FlashScriptEditorDialog: React.FC<FlashScriptEditorDialogProps> = ({
  open,
  directory,
  initialScript,
  onClose,
  onSaved,
}) => {
  const styles = useStyles();
  const { t } = useTranslation();
  const { setStatusBarMessage } = useAppStore();

  const [files, setFiles] = useState<ScriptFile[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>("");
  const [content, setContent] = useState<string>("");
  const [savedContent, setSavedContent] = useState<string>("");
  const [info, setInfo] = useState<FlashScriptInfo | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = content !== savedContent;
  const selectedName = useMemo(
    () => files.find((f) => f.path === selectedPath)?.name ?? baseName(selectedPath || ""),
    [files, selectedPath],
  );

  const loadScript = useCallback(async (path: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await readFlashScript(path);
      setInfo(res);
      setContent(res.content);
      setSavedContent(res.content);
    } catch (e) {
      setInfo(null);
      setContent("");
      setSavedContent("");
      setError(t("flash.editor_load_fail", { error: String(e) }));
    } finally {
      setLoading(false);
    }
  }, [t]);

  const scanDirectory = useCallback(async () => {
    if (!directory) {
      setFiles([]);
      setSelectedPath("");
      return;
    }
    try {
      const entries = await readDir(directory);
      const list: ScriptFile[] = entries
        .filter((e) => !!e.name && !e.isDirectory && SCRIPT_EXT.test(e.name))
        .map((e) => ({ name: e.name as string, path: joinPath(directory, e.name as string) }))
        .sort((a, b) => {
          const aFlash = a.name.toLowerCase().startsWith("flash_all") ? 0 : 1;
          const bFlash = b.name.toLowerCase().startsWith("flash_all") ? 0 : 1;
          return aFlash - bFlash || a.name.localeCompare(b.name);
        });
      setFiles(list);
      const wanted = initialScript ? baseName(initialScript).toLowerCase() : "";
      const preferred =
        list.find((f) => (wanted && f.name.toLowerCase() === wanted) || (initialScript && f.path === initialScript)) ||
        list.find((f) => f.name.toLowerCase() === "flash_all.bat") ||
        list[0];
      setSelectedPath(preferred ? preferred.path : "");
    } catch (e) {
      setFiles([]);
      setSelectedPath("");
      setError(t("flash.editor_load_fail", { error: String(e) }));
    }
  }, [directory, initialScript, t]);

  useEffect(() => {
    if (!open) {
      setFiles([]);
      setSelectedPath("");
      setContent("");
      setSavedContent("");
      setInfo(null);
      setError(null);
      return;
    }
    scanDirectory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, directory]);

  useEffect(() => {
    if (open && selectedPath) {
      loadScript(selectedPath);
    }
  }, [open, selectedPath, loadScript]);

  const handleSave = useCallback(async () => {
    if (!selectedPath || !dirty || saving || loading) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await writeFlashScript(selectedPath, content);
      setInfo(updated);
      setSavedContent(content);
      setStatusBarMessage({
        type: "success",
        message: t("flash.editor_saved", { name: baseName(selectedPath) }),
      });
      logService.info(`刷机脚本已保存: ${selectedPath}`, "FlashScriptEditor");
      onSaved?.(updated);
    } catch (e) {
      const msg = t("flash.editor_save_fail", { error: String(e) });
      setError(msg);
      setStatusBarMessage({ type: "error", message: msg });
    } finally {
      setSaving(false);
    }
  }, [selectedPath, dirty, saving, loading, content, t, setStatusBarMessage, onSaved]);

  const requestClose = useCallback(async () => {
    if (saving) return;
    if (dirty) {
      const ok = await confirm({
        title: t("flash.editor_unsaved_title"),
        message: t("flash.editor_unsaved_desc"),
        confirmLabel: t("flash.editor_discard"),
        cancelLabel: t("common.cancel"),
        danger: true,
      });
      if (!ok) return;
    }
    onClose();
  }, [saving, dirty, t, onClose]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      handleSave();
    }
  };

  return (
    <Dialog open={open} onOpenChange={(_, data) => { if (!data.open) requestClose(); }}>
      <DialogSurface className={styles.surface}>
        <div className={styles.header}>
          <div className={styles.headerTitle}>
            <Edit24Regular />
            <Text weight="semibold" size={500}>{t("flash.editor_title")}</Text>
          </div>
          <Button appearance="subtle" icon={<Dismiss24Regular />} onClick={requestClose}>
            {t("common.close")}
          </Button>
        </div>

        <div className={styles.toolbar}>
          <Dropdown
            value={selectedName || t("flash.editor_no_files")}
            selectedOptions={selectedPath ? [selectedPath] : []}
            onOptionSelect={(_, data) => { if (data.optionValue) setSelectedPath(data.optionValue); }}
            disabled={files.length === 0 || saving}
            style={{ minWidth: "260px", maxWidth: "340px" }}
            aria-label={t("flash.editor_title")}
          >
            {files.map((f) => (
              <Option key={f.path} value={f.path}>
                {f.name}
              </Option>
            ))}
          </Dropdown>
          <Button
            appearance="secondary"
            icon={<ArrowSync24Regular />}
            onClick={() => selectedPath && loadScript(selectedPath)}
            disabled={!selectedPath || loading || saving}
          >
            {t("flash.editor_reload")}
          </Button>
          {dirty && (
            <Badge appearance="tint" color="warning">
              {t("flash.editor_unsaved")}
            </Badge>
          )}
          {info && (
            <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>
              ARB {info.antiVersion ?? "-"}
              {info.product ? ` · ${info.product}` : ""}
            </Text>
          )}
          <Text size={200} style={{ marginLeft: "auto", color: "var(--colorNeutralForeground3)" }}>
            {t("flash.editor_shortcut_hint")}
          </Text>
        </div>

        <div className={styles.editorWrap}>
          {loading ? (
            <div className={styles.empty}>
              <Spinner size="small" />
              <Text>{t("flash.editor_loading")}</Text>
            </div>
          ) : files.length === 0 ? (
            <div className={styles.empty}>
              <DocumentText24Regular />
              <Text>{t("flash.editor_no_files")}</Text>
            </div>
          ) : (
            <textarea
              className={styles.textarea}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onKeyDown={handleKeyDown}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              wrap="off"
              aria-label={selectedName}
            />
          )}
        </div>

        {error && (
          <div className={styles.errorBar}>
            {error}
          </div>
        )}

        <div className={styles.footer}>
          <Text className={styles.footerPath} title={selectedPath || directory}>
            {selectedPath || directory}
          </Text>
          <div className={styles.footerButtons}>
            <Button appearance="secondary" onClick={requestClose} disabled={saving}>
              {t("common.cancel")}
            </Button>
            <Button
              appearance="primary"
              icon={saving ? <Spinner size="tiny" /> : <Save24Regular />}
              disabled={!dirty || saving || loading || !selectedPath}
              onClick={handleSave}
            >
              {t("flash.editor_save")}
            </Button>
          </div>
        </div>
      </DialogSurface>
    </Dialog>
  );
};

export default FlashScriptEditorDialog;
