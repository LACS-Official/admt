import React, { useCallback, useEffect, useState } from "react";
import {
  makeStyles,
  Text,
  Button,
  Spinner,
  Table,
  TableHeader,
  TableRow,
  TableHeaderCell,
  TableBody,
  TableCell,
  TableCellLayout,
} from "@fluentui/react-components";
import {
  ArrowClockwise20Regular,
  ArrowDownload20Regular,
  ArrowUpload20Regular,
} from "@fluentui/react-icons";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useTranslation } from "react-i18next";
import {
  listSharedFiles,
  downloadSharedFile,
  uploadFileToPhone,
  companionErrorMessage,
  type CompanionSharedFile,
} from "../../services/companionService";
import { useAppStore } from "../../stores/appStore";
import { logService } from "../../services/logService";

const useStyles = makeStyles({
  container: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  row: {
    display: "flex",
    gap: "8px",
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  label: {
    fontSize: "13px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground1)",
  },
  hint: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
    lineHeight: 1.5,
  },
  empty: {
    padding: "24px",
    textAlign: "center",
    color: "var(--colorNeutralForeground3)",
    fontSize: "13px",
  },
});

interface Props {
  ready: boolean;
}

export const FileTransferTab: React.FC<Props> = ({ ready }) => {
  const { t } = useTranslation();
  const styles = useStyles();
  const setStatusBarMessage = useAppStore((s) => s.setStatusBarMessage);
  const [files, setFiles] = useState<CompanionSharedFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const refresh = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    try {
      const list = await listSharedFiles();
      setFiles(list);
    } catch (error) {
      logService.debug("获取手机共享文件失败", "FileTransferTab", error);
      const msg = companionErrorMessage(error);
      setStatusBarMessage({
        type: "error",
        message:
          msg === "unauthorized"
            ? t("companion.err_unauthorized")
            : t("companion.err_files_list"),
      });
    } finally {
      setLoading(false);
    }
  }, [ready, setStatusBarMessage, t]);

  useEffect(() => {
    if (!ready) return;
    refresh();
    const timer = window.setInterval(refresh, 5000);
    return () => window.clearInterval(timer);
  }, [ready, refresh]);

  const download = useCallback(
    async (file: CompanionSharedFile) => {
      setBusyId(file.id);
      try {
        const dest = await downloadSharedFile(file.id, file.name);
        setStatusBarMessage({
          type: "success",
          message: t("companion.msg_file_downloaded", { name: file.name, path: dest }),
        });
      } catch (error) {
        logService.warn("下载手机文件失败", "FileTransferTab", error);
        setStatusBarMessage({ type: "error", message: t("companion.err_file_download") });
      } finally {
        setBusyId(null);
      }
    },
    [setStatusBarMessage, t]
  );

  const upload = useCallback(async () => {
    const picked = await openDialog({
      multiple: false,
      title: t("companion.file_pick_title"),
    });
    if (!picked || typeof picked !== "string") return;
    setUploading(true);
    try {
      await uploadFileToPhone(picked);
      setStatusBarMessage({ type: "success", message: t("companion.msg_file_uploaded") });
      refresh();
    } catch (error) {
      logService.warn("上传到手机失败", "FileTransferTab", error);
      const msg = companionErrorMessage(error);
      setStatusBarMessage({
        type: "error",
        message:
          msg === "unauthorized"
            ? t("companion.err_unauthorized")
            : t("companion.err_file_upload"),
      });
    } finally {
      setUploading(false);
    }
  }, [refresh, setStatusBarMessage, t]);

  return (
    <div className={styles.container}>
      <div className={styles.row}>
        <Text className={styles.label}>{t("companion.files_from_phone")}</Text>
        <div style={{ display: "flex", gap: 8 }}>
          <Button
            size="small"
            icon={<ArrowClockwise20Regular />}
            disabled={!ready || loading}
            onClick={refresh}
          >
            {t("common.refresh", "刷新")}
          </Button>
          <Button
            size="small"
            appearance="primary"
            icon={<ArrowUpload20Regular />}
            disabled={!ready || uploading}
            onClick={upload}
          >
            {uploading ? <Spinner size="tiny" /> : t("companion.files_upload")}
          </Button>
        </div>
      </div>

      {loading && files.length === 0 ? (
        <div className={styles.empty}>
          <Spinner label={t("common.loading", "加载中...")} />
        </div>
      ) : files.length === 0 ? (
        <div className={styles.empty}>
          {ready ? t("companion.files_empty") : t("companion.need_connect")}
        </div>
      ) : (
        <Table aria-label={t("companion.files_from_phone")}>
          <TableHeader>
            <TableRow>
              <TableHeaderCell>{t("companion.files_name")}</TableHeaderCell>
              <TableHeaderCell>{t("companion.files_size")}</TableHeaderCell>
              <TableHeaderCell>{t("companion.files_action")}</TableHeaderCell>
            </TableRow>
          </TableHeader>
          <TableBody>
            {files.map((file) => (
              <TableRow key={file.id}>
                <TableCell>
                  <TableCellLayout truncate title={file.name}>
                    {file.name}
                  </TableCellLayout>
                </TableCell>
                <TableCell>{file.size}</TableCell>
                <TableCell>
                  <Button
                    size="small"
                    icon={<ArrowDownload20Regular />}
                    disabled={busyId !== null}
                    onClick={() => download(file)}
                  >
                    {busyId === file.id ? <Spinner size="tiny" /> : t("companion.files_download")}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Text className={styles.hint}>{t("companion.files_hint")}</Text>
    </div>
  );
};

export default FileTransferTab;
