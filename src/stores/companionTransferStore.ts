import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { appendTransferHistory, prepareCompanionUpload, uploadFileWithProgress } from "../services/companionService";
import { logService } from "../services/logService";

export type TransferStatus = "queued" | "zipping" | "uploading" | "done" | "error";

export interface TransferItem {
  id: string;
  /** 拖入/选择的原始路径（可能是目录） */
  sourcePath: string;
  /** 实际上传的文件路径（目录经压缩后的 zip，文件则为原路径） */
  uploadPath: string;
  /** 展示名 */
  name: string;
  status: TransferStatus;
  sent: number;
  total: number;
  error?: string;
}

interface TransferState {
  items: TransferItem[];
  running: boolean;
  enqueuePaths: (paths: string[]) => void;
  enqueueFile: (path: string) => void;
  retry: (id: string) => void;
  remove: (id: string) => void;
  clearFinished: () => void;
  pump: () => void;
}

let seq = 0;
const nid = () => `t${Date.now().toString(36)}_${(seq++).toString(36)}`;
const baseName = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "file";
const fmtBytes = (n: number) => {
  if (!n || n < 0) return "-";
  if (n >= 1024 * 1024 * 1024) return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
};

export const useCompanionTransfer = create<TransferState>()((set, get) => {
  const update = (id: string, patch: Partial<TransferItem>) =>
    set((s) => ({ items: s.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }));

  return {
    items: [],
    running: false,

    enqueuePaths: (paths) => {
      const newItems: TransferItem[] = paths.map((p) => ({
        id: nid(),
        sourcePath: p,
        uploadPath: "",
        name: baseName(p),
        status: "queued",
        sent: 0,
        total: 0,
      }));
      set((s) => ({ items: [...s.items, ...newItems] }));
      get().pump();
    },

    enqueueFile: (path) => get().enqueuePaths([path]),

    retry: (id) => {
      update(id, { status: "queued", sent: 0, total: 0, error: undefined });
      get().pump();
    },

    remove: (id) => set((s) => ({ items: s.items.filter((it) => it.id !== id) })),

    clearFinished: () => set((s) => ({ items: s.items.filter((it) => it.status !== "done") })),

    pump: () => {
      if (get().running) return;
      const next = get().items.find((it) => it.status === "queued");
      if (!next) return;
      set({ running: true });
      const id = next.id;
      const source = next.sourcePath;
      (async () => {
        let lastTotal = 0;
        let displayName = next.name;
        let uploadPath: string | null = null;
        try {
          // 目录 → 压缩为 zip；文件 → 原样。prepare 幂等，统一先过一遍。
          update(id, { status: "zipping" });
          const [preparedPath, name] = await prepareCompanionUpload(source);
          uploadPath = preparedPath;
          displayName = name;
          update(id, { uploadPath: preparedPath, name, status: "uploading", sent: 0, total: 0 });
          await uploadFileWithProgress(uploadPath, (sent, total) => {
            lastTotal = total;
            update(id, { sent, total });
          });
          update(id, { status: "done" });
          appendTransferHistory({
            name: displayName,
            sizeStr: fmtBytes(lastTotal),
            direction: "send",
            status: "done",
          });
        } catch (err) {
          logService.debug("传输队列上传失败", "companionTransferStore", err);
          const reason = err instanceof Error ? err.message : String(err);
          update(id, { status: "error", error: reason });
          appendTransferHistory({
            name: displayName,
            sizeStr: fmtBytes(lastTotal),
            direction: "send",
            status: `failed:${reason}`,
          });
        } finally {
          // 目录压缩出的临时 zip 上传结束即清理，避免临时目录堆积
          if (uploadPath && uploadPath !== source) {
            try {
              await invoke("cleanup_companion_upload", { path: uploadPath });
            } catch {
              /* 清理失败不影响后续传输 */
            }
          }
          set({ running: false });
          get().pump();
        }
      })();
    },
  };
});
