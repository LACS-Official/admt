import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { logService } from "../services/logService";

/**
 * 设备互联中心总开关（持久化于 Rust 端 app_config_dir/companion.json）。
 *
 * Rust 侧在关闭时同步做三件事：注销全局呼出快捷键、停止 UDP 发现应答器、
 * 隐藏已打开的悬浮窗；开启时反向恢复。前端只需隐藏入口并切换开关状态。
 */
interface CompanionState {
  /** 是否启用（后端为唯一数据源，默认 true 直到 load 完成） */
  enabled: boolean;
  /** 是否已从后端读取过，用于避免首帧闪烁 */
  loaded: boolean;
  /** 切换请求进行中 */
  loading: boolean;
  load: () => Promise<void>;
  setEnabled: (enabled: boolean) => Promise<boolean>;
}

export const useCompanionStore = create<CompanionState>((set, get) => ({
  enabled: true,
  loaded: false,
  loading: false,

  load: async () => {
    if (get().loaded || get().loading) return;
    try {
      const enabled = await invoke<boolean>("get_companion_enabled");
      set({ enabled: enabled !== false, loaded: true });
    } catch (error) {
      // 命令不可用（如非 Tauri 环境）时按启用处理，不阻塞界面
      logService.warn("读取互联中心总开关失败", "companionStore", error);
      set({ loaded: true });
    }
  },

  setEnabled: async (enabled: boolean) => {
    set({ loading: true });
    try {
      const result = await invoke<boolean>("set_companion_enabled", { enabled });
      set({ enabled: result !== false, loaded: true, loading: false });
      return result !== false;
    } catch (error) {
      set({ loading: false });
      throw error;
    }
  },
}));
