/**
 * 软件设置的导入 / 导出 / WebDAV 自动备份与恢复。
 *
 * 设计要点：
 * 1. 快照只包含「软件设置」——应用配置、主题、MCP 服务参数、投屏参数。
 *    激活状态、账号 token、伴侣配对 token、AI API Key、MCP authToken、日志全部排除，
 *    导出文件里会写明 `redacted` 列表，避免用户误以为整机配置都被打包。
 * 2. 快照按 zustand persist 的 `{ state, version }` 结构原样合并，
 *    导入后重载窗口让各 store 重新水合，避免半套状态不一致。
 * 3. 导入前自动留一份回滚点（`admt-settings-rollback`），可在界面上撤销一次。
 * 4. WebDAV 的密码只在 Rust 侧加密存放，前端永远拿不到明文。
 */

import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { save as saveDialog, open as openDialog } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import type { AppConfig } from "../types/app";
import type { McpServerConfig } from "../types/mcp";
import { logService } from "./logService";

export const SETTINGS_SCHEMA = "admt-settings";
export const SETTINGS_SCHEMA_VERSION = 1;

const KEY_APP = "hout-app-storage";
const KEY_THEME = "hout-theme-storage";
const KEY_MCP = "admt-mcp-store";
const KEY_MIRROR = "hout-screen-mirror-storage";
const ROLLBACK_KEY = "admt-settings-rollback";

/** 导出时剔除的敏感字段（只记录路径，不记录值） */
const REDACTED_APP_PATHS = ["ai.apiKey", "ai.yuanbaoSearch.apiKey", "mcpServer.authToken"] as const;

export interface SettingsSnapshotSettings {
  app?: Partial<AppConfig>;
  theme?: Record<string, unknown>;
  mcp?: Partial<McpServerConfig>;
  mirror?: Record<string, unknown>;
}

export interface SettingsBundle {
  schema: typeof SETTINGS_SCHEMA;
  schemaVersion: number;
  appVersion: string;
  exportedAt: string;
  source: { platform: string };
  /** 未包含的敏感字段路径，导入时保持本机原值 */
  redacted: string[];
  settings: SettingsSnapshotSettings;
}

export interface WebDavConfig {
  enabled: boolean;
  baseUrl: string;
  username: string;
  remoteDir: string;
  intervalHours: number;
  keepVersions: number;
  backupOnStart: boolean;
  allowInsecureHttp: boolean;
  lastBackupAt: number | null;
  lastBackupStatus: string | null;
}

export interface WebDavConfigView extends WebDavConfig {
  hasPassword: boolean;
}

export interface WebDavEntry {
  name: string;
  size: number;
  modified: string;
}

export const DEFAULT_WEBDAV_CONFIG: WebDavConfig = {
  enabled: false,
  baseUrl: "",
  username: "",
  remoteDir: "ADMT/backups",
  intervalHours: 24,
  keepVersions: 7,
  backupOnStart: true,
  allowInsecureHttp: false,
  lastBackupAt: null,
  lastBackupStatus: null,
};

/** zustand persist 的存储包装 */
interface PersistWrapper {
  // 各 store 的 state 形状不同，这里按任意对象处理，合并时只做浅层覆盖
  state: Record<string, any>;
  version?: number;
}

function readWrapper(key: string): PersistWrapper | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      state: (parsed.state ?? {}) as Record<string, unknown>,
      version: typeof parsed.version === "number" ? parsed.version : undefined,
    };
  } catch {
    return null;
  }
}

function writeWrapper(key: string, wrapper: PersistWrapper): void {
  localStorage.setItem(key, JSON.stringify(wrapper));
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function stripPaths<T extends Record<string, any>>(input: T, paths: readonly string[]): T {
  const copy = clone(input);
  for (const path of paths) {
    const parts = path.split(".");
    let node: any = copy;
    for (let i = 0; i < parts.length - 1; i += 1) {
      node = node?.[parts[i]];
      if (!node || typeof node !== "object") break;
    }
    if (node && typeof node === "object") {
      delete node[parts[parts.length - 1]];
    }
  }
  return copy;
}

/** 采集当前设置快照 */
export async function collectSettings(): Promise<SettingsBundle> {
  const app = readWrapper(KEY_APP);
  const theme = readWrapper(KEY_THEME);
  const mcp = readWrapper(KEY_MCP);
  const mirror = readWrapper(KEY_MIRROR);

  const appConfig = (app?.state?.config ?? {}) as Record<string, any>;
  const mcpConfig = (mcp?.state?.config ?? {}) as Record<string, any>;

  const snapshot: SettingsSnapshotSettings = {
    app: stripPaths(appConfig, REDACTED_APP_PATHS),
    theme: theme ? clone(theme.state) : undefined,
    mcp: stripPaths(mcpConfig, ["authToken"] as const),
    mirror: mirror ? { config: mirror.state?.config ?? null } : undefined,
  };

  // 去掉运行时字段，避免把「上次停在哪个页面」写进快照
  if (snapshot.app) {
    delete (snapshot.app as any).currentView;
  }

  let appVersion = "unknown";
  try {
    appVersion = await getVersion();
  } catch {
    /* 非 Tauri 环境忽略 */
  }

  return {
    schema: SETTINGS_SCHEMA,
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    appVersion,
    exportedAt: new Date().toISOString(),
    source: { platform: detectPlatform() },
    redacted: [
      ...REDACTED_APP_PATHS,
      "mcp.authToken",
      "激活状态 / 账号与配对凭据 / 日志 / 下载记录",
    ],
    settings: snapshot,
  };
}

function detectPlatform(): string {
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("win")) return "windows";
  if (ua.includes("mac")) return "macos";
  if (ua.includes("linux")) return "linux";
  return "unknown";
}

export interface ValidateResult {
  ok: boolean;
  reason?: string;
  bundle?: SettingsBundle;
}

/** 校验外部快照：结构、schema、版本、体积 */
export function validateBundle(raw: string): ValidateResult {
  if (raw.length > 8 * 1024 * 1024) {
    return { ok: false, reason: "文件超过 8MB，可能不是设置快照" };
  }
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "不是合法的 JSON 文件" };
  }
  if (!parsed || parsed.schema !== SETTINGS_SCHEMA) {
    return { ok: false, reason: "不是 ADMT 设置快照（schema 不匹配）" };
  }
  if (typeof parsed.schemaVersion !== "number") {
    return { ok: false, reason: "缺少 schemaVersion" };
  }
  if (parsed.schemaVersion > SETTINGS_SCHEMA_VERSION) {
    return {
      ok: false,
      reason: `快照版本 ${parsed.schemaVersion} 高于当前软件支持的 ${SETTINGS_SCHEMA_VERSION}，请升级 ADMT 后再导入`,
    };
  }
  if (!parsed.settings || typeof parsed.settings !== "object") {
    return { ok: false, reason: "快照内容为空" };
  }
  return { ok: true, bundle: parsed as SettingsBundle };
}

/** 应用快照前留回滚点（只保留最近一份） */
export function createRollbackPoint(): void {
  try {
    const point = {
      createdAt: new Date().toISOString(),
      data: {
        [KEY_APP]: readWrapper(KEY_APP),
        [KEY_THEME]: readWrapper(KEY_THEME),
        [KEY_MCP]: readWrapper(KEY_MCP),
        [KEY_MIRROR]: readWrapper(KEY_MIRROR),
      },
    };
    localStorage.setItem(ROLLBACK_KEY, JSON.stringify(point));
  } catch (error) {
    logService.warn("创建设置回滚点失败", "settingsBackup", error);
  }
}

export function hasRollbackPoint(): boolean {
  try {
    return Boolean(localStorage.getItem(ROLLBACK_KEY));
  } catch {
    return false;
  }
}

/**
 * 应用快照：把设置合并进 persist 存储，然后重载窗口让 store 重新水合。
 * 调用方需保证 bundle 已通过 validateBundle。
 */
export function applyBundle(bundle: SettingsBundle, opts?: { reload?: boolean }): void {
  const { settings } = bundle;

  if (settings.app) {
    const cur = readWrapper(KEY_APP);
    const currentConfig = (cur?.state?.config ?? {}) as Record<string, any>;
    const incoming = clone(settings.app) as Record<string, any>;
    const currentAi = currentConfig.ai ?? {};
    const incomingAi = incoming.ai ?? {};
    const nextConfig: Record<string, any> = { ...currentConfig, ...incoming };
    if (currentConfig.ai !== undefined || incoming.ai !== undefined) {
      const nextAi: Record<string, any> = { ...currentAi, ...incomingAi };
      // 快照中的敏感字段已被脱敏剔除，导入时保留本机原有凭据，避免覆盖成空值
      if (currentAi.apiKey && !incomingAi.apiKey) nextAi.apiKey = currentAi.apiKey;
      const currentYb = currentAi.yuanbaoSearch;
      const incomingYb = incomingAi.yuanbaoSearch;
      if (currentYb || incomingYb) {
        const nextYb = { ...(currentYb ?? {}), ...(incomingYb ?? {}) };
        if (currentYb?.apiKey && !incomingYb?.apiKey) nextYb.apiKey = currentYb.apiKey;
        nextAi.yuanbaoSearch = nextYb;
      }
      nextConfig.ai = nextAi;
    }
    writeWrapper(KEY_APP, {
      state: { ...(cur?.state ?? {}), config: nextConfig },
      version: cur?.version,
    });
  }

  if (settings.theme) {
    const cur = readWrapper(KEY_THEME);
    writeWrapper(KEY_THEME, {
      state: { ...(cur?.state ?? {}), ...clone(settings.theme) },
      version: cur?.version,
    });
  }

  if (settings.mcp) {
    const cur = readWrapper(KEY_MCP);
    const nextConfig = { ...(cur?.state?.config ?? {}), ...clone(settings.mcp) };
    writeWrapper(KEY_MCP, {
      state: { ...(cur?.state ?? {}), config: nextConfig },
      version: cur?.version,
    });
  }

  if (settings.mirror?.config) {
    const cur = readWrapper(KEY_MIRROR);
    writeWrapper(KEY_MIRROR, {
      state: { ...(cur?.state ?? {}), config: { ...(cur?.state?.config ?? {}), ...clone(settings.mirror.config as any) } },
      version: cur?.version,
    });
  }

  if (opts?.reload !== false) {
    window.location.reload();
  }
}

/** 撤销上一次导入 */
export function rollbackLastImport(): boolean {
  try {
    const raw = localStorage.getItem(ROLLBACK_KEY);
    if (!raw) return false;
    const point = JSON.parse(raw);
    const data = point?.data ?? {};
    for (const key of [KEY_APP, KEY_THEME, KEY_MCP, KEY_MIRROR]) {
      const wrapper = data[key];
      if (wrapper && wrapper.state) {
        writeWrapper(key, wrapper);
      }
    }
    localStorage.removeItem(ROLLBACK_KEY);
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// 文件导入 / 导出
// ---------------------------------------------------------------------------

function stamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export async function exportToFile(): Promise<string | null> {
  const bundle = await collectSettings();
  const suggested = `admt-settings-${bundle.appVersion}-${stamp()}.json`;
  const path = await saveDialog({
    title: "导出 ADMT 软件设置",
    defaultPath: suggested,
    filters: [{ name: "ADMT 设置快照", extensions: ["json"] }],
  });
  if (!path) return null;
  await writeTextFile(path, JSON.stringify(bundle, null, 2));
  logService.info(`设置已导出到 ${path}`, "settingsBackup");
  return path;
}

export async function importFromFile(): Promise<{ applied: boolean; reason?: string }> {
  const picked = await openDialog({
    title: "导入 ADMT 软件设置",
    multiple: false,
    filters: [{ name: "ADMT 设置快照", extensions: ["json"] }],
  });
  if (!picked || Array.isArray(picked)) {
    return { applied: false, reason: "已取消" };
  }
  const raw = await readTextFile(picked as string);
  const result = validateBundle(raw);
  if (!result.ok || !result.bundle) {
    return { applied: false, reason: result.reason };
  }
  createRollbackPoint();
  applyBundle(result.bundle);
  return { applied: true };
}

// ---------------------------------------------------------------------------
// WebDAV
// ---------------------------------------------------------------------------

export async function getWebDavConfig(): Promise<WebDavConfigView> {
  try {
    return await invoke<WebDavConfigView>("webdav_get_config");
  } catch {
    return { ...DEFAULT_WEBDAV_CONFIG, hasPassword: false };
  }
}

export async function saveWebDavConfig(
  config: WebDavConfig,
  password?: string | null
): Promise<WebDavConfigView> {
  return invoke<WebDavConfigView>("webdav_save_config", { config, password });
}

export async function testWebDavConnection(): Promise<string> {
  return invoke<string>("webdav_test_connection");
}

export async function listWebDavBackups(): Promise<WebDavEntry[]> {
  return invoke<WebDavEntry[]>("webdav_list_backups");
}

export async function deleteWebDavBackup(name: string): Promise<void> {
  await invoke("webdav_delete_backup", { fileName: name });
}

/** 立即备份一次，返回远端文件名 */
export async function backupNow(): Promise<string> {
  const bundle = await collectSettings();
  const fileName = `admt-settings-${stamp()}.json`;
  await invoke<WebDavEntry>("webdav_upload_backup", {
    fileName,
    content: JSON.stringify(bundle, null, 2),
  });
  logService.info(`设置已备份到 WebDAV: ${fileName}`, "settingsBackup");
  return fileName;
}

/** 从远端恢复：下载 → 校验 → 应用 */
export async function restoreFromRemote(name: string): Promise<{ applied: boolean; reason?: string }> {
  const raw = await invoke<string>("webdav_download_backup", { fileName: name });
  const result = validateBundle(raw);
  if (!result.ok || !result.bundle) {
    return { applied: false, reason: result.reason };
  }
  createRollbackPoint();
  applyBundle(result.bundle);
  return { applied: true };
}

// ---------------------------------------------------------------------------
// 自动备份调度
// ---------------------------------------------------------------------------

/** 调度器内部状态：定时器一旦挂上便常驻，配置就绪与否交给每次触发时动态判断 */
let schedulerTimer: number | null = null;
let running = false;
/** 用于处理"启动备份"与"定时器触发"并发时的排队：真正执行串行化由 running 保证 */
const POLL_INTERVAL_MS = 30 * 60 * 1000;

/** 配置是否具备自动备份条件 */
function isBackupReady(cfg: WebDavConfigView): boolean {
  return Boolean(cfg.enabled && cfg.hasPassword && cfg.baseUrl.trim());
}

async function runAutoBackup(reason: "startup" | "interval"): Promise<void> {
  if (running) return;
  running = true;
  try {
    const cfg = await getWebDavConfig();
    const fileName = await backupNow();
    await invoke("webdav_record_backup", {
      success: true,
      message: `${reason === "startup" ? "启动" : "定时"}备份成功：${fileName}`,
    });
    logService.info(`自动备份完成（${reason}, 间隔 ${cfg.intervalHours}h）`, "settingsBackup");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logService.warn(`自动备份失败：${message}`, "settingsBackup");
    try {
      await invoke("webdav_record_backup", { success: false, message: `自动备份失败：${message}` });
    } catch {
      /* 记录失败也不影响主流程 */
    }
  } finally {
    running = false;
  }
}

/** 按当前配置判断定时备份是否到期（intervalHours<=0 表示手动模式，永不自动触发） */
function isDue(cfg: WebDavConfigView): boolean {
  const intervalMs = Math.max(0, cfg.intervalHours) * 3600_000;
  if (intervalMs === 0) return false;
  const last = cfg.lastBackupAt ? cfg.lastBackupAt * 1000 : 0;
  if (last === 0) return true;
  return Date.now() - last >= intervalMs;
}

/**
 * 挂上常驻轮询定时器（幂等）。
 * 关键修复：定时器不再依赖"启动那一刻配置就绪"——即使首次启动时未配置 WebDAV，
 * 定时器也会每 30 分钟读取一次最新配置；用户之后在设置里启用即可自动生效。
 */
function ensureSchedulerTimer(): void {
  if (schedulerTimer !== null) return;
  schedulerTimer = window.setInterval(() => {
    void (async () => {
      try {
        const cfg = await getWebDavConfig();
        if (!isBackupReady(cfg)) return;
        if (isDue(cfg)) await runAutoBackup("interval");
      } catch (error) {
        logService.warn(`自动备份轮询异常：${String(error)}`, "settingsBackup");
      }
    })();
  }, POLL_INTERVAL_MS);
}

/**
 * 启动后调用一次：挂上常驻定时器，并按当时的配置决定是否立即做一次启动备份。
 * 幂等——重复调用不会重复挂定时器。
 */
export async function startAutoBackupScheduler(): Promise<void> {
  ensureSchedulerTimer();

  const cfg = await getWebDavConfig();
  if (!isBackupReady(cfg)) return;

  const last = cfg.lastBackupAt ? cfg.lastBackupAt * 1000 : 0;
  if (cfg.backupOnStart && (isDue(cfg) || last === 0)) {
    await runAutoBackup("startup");
  }
}

/**
 * 配置保存后调用：立即用新配置评估一次"启动备份"，并兜底挂上定时器。
 * 修复原 bug：原先配置在启动后变更时，调度器因一次性启动标志早退而永不生效。
 */
export async function reconfigureAutoBackupScheduler(): Promise<void> {
  ensureSchedulerTimer();

  const cfg = await getWebDavConfig();
  if (!isBackupReady(cfg)) return;

  const last = cfg.lastBackupAt ? cfg.lastBackupAt * 1000 : 0;
  if (cfg.backupOnStart && (isDue(cfg) || last === 0)) {
    await runAutoBackup("startup");
  }
}
