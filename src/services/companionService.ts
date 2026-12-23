import { invoke } from "@tauri-apps/api/core";
import { fetch } from "@tauri-apps/plugin-http";
import { readFile, writeFile, mkdir, exists } from "@tauri-apps/plugin-fs";
import { documentDir, join } from "@tauri-apps/api/path";
import { logService } from "./logService";

/** 设备互联中心（局域网直连版）协议。
 *
 * 桌面端与手机端 ADMTCompanion（玩机管家安卓端）在同一局域网，手机端每个工具
 * 内置一个 HTTP ServerSocket（剪贴板 8989 / 快传 8888 / 通知 9091）。
 * 桌面端通过 `discover_companion_devices` 扫描发现设备后直连 `http://<ip>:<port>`。
 *
 * 鉴权（PcConnectAuthManager，挑战应答，配对码不上网络）：
 *  1. GET /api/auth_challenge -> { success, challenge, ts }
 *  2. proof = hex(HMAC-SHA256(SHA-256("admt-pin|" + pin), challenge))
 *  3. POST /api/auth_bind { challenge, proof } -> { success, token }
 * 之后请求带 HMAC 签名头：
 *  key = SHA-256("admt-companion|" + token)
 *  sig = hex(HMAC-SHA256(key, ts + "." + nonce + "." + path))
 *  请求头：X-Admt-Auth / X-Admt-Ts / X-Admt-Nonce / X-Admt-Sig（并附 Cookie 兜底）
 */

export const COMPANION_PACKAGE = "admtapk.lacs.cc";

export type CompanionServiceId = "clipboard" | "files" | "notify";

export interface CompanionServiceDef {
  id: CompanionServiceId;
  /** 手机端 ServerSocket 端口 */
  port: number;
  /** i18n key（companion.services.<key>） */
  labelKey: string;
}

export const COMPANION_SERVICES: Record<CompanionServiceId, CompanionServiceDef> = {
  clipboard: { id: "clipboard", port: 8989, labelKey: "clipboard" },
  files: { id: "files", port: 8888, labelKey: "files" },
  notify: { id: "notify", port: 9091, labelKey: "notify" },
};

export const COMPANION_SERVICE_LIST: CompanionServiceDef[] = [
  COMPANION_SERVICES.clipboard,
  COMPANION_SERVICES.files,
  COMPANION_SERVICES.notify,
];

export interface DiscoveredDevice {
  ip: string;
  ports: number[];
  /** 设备名（UDP 发现时由对端自报） */
  name?: string;
  /** 发现来源：udp / tcp / both */
  source?: string;
}

export interface CompanionSharedFile {
  id: string;
  name: string;
  size: string;
}

export interface CompanionNotification {
  id: number;
  title: string;
  content: string;
  time: string;
}

interface BindResult {
  success: boolean;
  token?: string;
  message?: string;
}

// ---------- Web Crypto 原语（对齐 CompanionCrypto.kt） ----------

function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256(data: Uint8Array): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest("SHA-256", data as unknown as BufferSource);
  return new Uint8Array(digest);
}

async function hmacSha256(key: Uint8Array, message: string): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key as unknown as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, utf8Bytes(message) as unknown as BufferSource);
  return new Uint8Array(sig);
}

/** key = SHA-256("admt-companion|" + token) */
export async function deriveCompanionKey(token: string): Promise<Uint8Array> {
  return sha256(utf8Bytes(`admt-companion|${token}`));
}

/** sig = hex(HMAC-SHA256(key, ts.nonce.path)) */
export async function signCompanionRequest(
  token: string,
  ts: string,
  nonce: string,
  path: string
): Promise<string> {
  const key = await deriveCompanionKey(token);
  return toHex(await hmacSha256(key, `${ts}.${nonce}.${path}`));
}

/** proof = hex(HMAC-SHA256(SHA-256("admt-pin|" + pin), challenge)) */
export async function computePinProof(pin: string, challenge: string): Promise<string> {
  const key = await sha256(utf8Bytes(`admt-pin|${pin}`));
  return toHex(await hmacSha256(key, challenge));
}

function randomNonceHex(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

// ---------- Token 持久化（按设备 IP + 服务隔离） ----------

const TOKEN_PREFIX = "admt_companion_token_";

function tokenKey(host: string, id: CompanionServiceId): string {
  return `${TOKEN_PREFIX}${host}_${id}`;
}

export function loadToken(host: string, id: CompanionServiceId): string | null {
  try {
    return localStorage.getItem(tokenKey(host, id));
  } catch {
    return null;
  }
}

export function saveToken(host: string, id: CompanionServiceId, token: string): void {
  try {
    localStorage.setItem(tokenKey(host, id), token);
  } catch (error) {
    logService.warn("保存互联 token 失败", "companionService", error);
  }
}

export function clearToken(host: string, id: CompanionServiceId): void {
  try {
    localStorage.removeItem(tokenKey(host, id));
  } catch {
    /* 忽略 */
  }
}

export function clearAllTokens(host: string): void {
  for (const def of COMPANION_SERVICE_LIST) {
    clearToken(host, def.id);
  }
}

// ---------- 目标主机（局域网 IP，持久化以便重开窗口自动恢复） ----------

const HOST_KEY = "admt_companion_host";
let currentHost = "";
try {
  currentHost = localStorage.getItem(HOST_KEY) || "";
} catch {
  /* 忽略读取失败 */
}

export function setCompanionHost(ip: string): void {
  currentHost = ip;
  try {
    localStorage.setItem(HOST_KEY, ip);
  } catch {
    /* 忽略写入失败 */
  }
}

export function getCompanionHost(): string {
  return currentHost;
}

function serviceUrl(id: CompanionServiceId, path: string): string {
  return `http://${currentHost}:${COMPANION_SERVICES[id].port}${path}`;
}

// ---------- HTTP 基础（plugin-http 绕过 WebView CORS） ----------

let lastAuthExpiredAt = 0;

/** 手机端刷新配对码/更换 token 后本机旧 token 失效：通知互联窗口清 token 并回到重新配对 */
function notifyAuthExpired(): void {
  const now = Date.now();
  if (now - lastAuthExpiredAt < 1500) return;
  lastAuthExpiredAt = now;
  try {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("admt-companion-auth-expired"));
    }
  } catch {
    /* 忽略事件派发失败 */
  }
}

async function requestWithAuth(
  id: CompanionServiceId,
  method: string,
  path: string,
  options: { body?: BodyInit | Uint8Array; headers?: Record<string, string>; token?: string | null } = {}
): Promise<Response> {
  const token = options.token !== undefined ? options.token : loadToken(currentHost, id);
  const headers: Record<string, string> = { ...(options.headers || {}) };
  if (token) {
    const ts = Math.floor(Date.now() / 1000).toString();
    const nonce = randomNonceHex();
    const sig = await signCompanionRequest(token, ts, nonce, path);
    headers["X-Admt-Auth"] = token;
    headers["X-Admt-Ts"] = ts;
    headers["X-Admt-Nonce"] = nonce;
    headers["X-Admt-Sig"] = sig;
    headers["Cookie"] = `admt_auth_token=${token}`;
  }
  const res = await fetch(serviceUrl(id, path), {
    method,
    headers,
    body: options.body,
  } as RequestInit);
  if (res.status === 401) notifyAuthExpired();
  return res;
}

// ---------- 发现 / 探测 / 配对 ----------

/** 局域网扫描发现 ADMTCompanion 设备（Rust 端口扫描 + 握手确认） */
export async function discoverCompanionDevices(): Promise<DiscoveredDevice[]> {
  return invoke<DiscoveredDevice[]>("discover_companion_devices");
}

/** 显示 / 隐藏「设备互联中心」悬浮窗，返回是否可见 */
export async function toggleCompanionWindow(): Promise<boolean> {
  return invoke<boolean>("toggle_companion_window");
}

/** 探测某服务是否已开（手机端 toggleService 打开 ServerSocket 才响应） */
export async function probeCompanionService(
  id: CompanionServiceId,
  host: string = currentHost
): Promise<boolean> {
  if (!host) return false;
  try {
    const res = await fetch(`http://${host}:${COMPANION_SERVICES[id].port}/api/auth_challenge`, {
      method: "GET",
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** 探测一台设备上三个服务的开启状态 */
export async function probeHostServices(
  host: string
): Promise<Record<CompanionServiceId, boolean>> {
  const [clipboard, files, notify] = await Promise.all([
    probeCompanionService("clipboard", host),
    probeCompanionService("files", host),
    probeCompanionService("notify", host),
  ]);
  return { clipboard, files, notify };
}

// ---------- 配对（挑战应答，配对码不上网络） ----------

export async function bindWithPin(
  id: CompanionServiceId,
  pin: string
): Promise<BindResult> {
  try {
    const challengeRes = await fetch(serviceUrl(id, "/api/auth_challenge"), { method: "GET" });
    if (!challengeRes.ok) {
      return { success: false, message: "auth_challenge_http_error" };
    }
    const challengeData = (await challengeRes.json()) as { success?: boolean; challenge?: string };
    if (!challengeData.success || !challengeData.challenge) {
      return { success: false, message: "auth_challenge_invalid" };
    }
    const proof = await computePinProof(pin.trim(), challengeData.challenge);
    const bindRes = await fetch(serviceUrl(id, "/api/auth_bind"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ challenge: challengeData.challenge, proof }),
    });
    const bindData = (await bindRes.json()) as BindResult;
    if (bindData.success && bindData.token) {
      saveToken(currentHost, id, bindData.token);
      return { success: true, token: bindData.token };
    }
    return { success: false, message: bindData.message || "auth_bind_failed" };
  } catch (error) {
    logService.debug("互联配对失败", "companionService", error);
    return { success: false, message: "network_error" };
  }
}

// ---------- 剪贴板（8989） ----------

export async function getClipboardText(id: CompanionServiceId = "clipboard"): Promise<string> {
  const res = await requestWithAuth(id, "GET", "/api/get");
  if (res.status === 401) throw new Error("unauthorized");
  const data = (await res.json()) as { text?: string };
  return data.text || "";
}

export async function setClipboardText(
  text: string,
  id: CompanionServiceId = "clipboard"
): Promise<void> {
  const res = await requestWithAuth(id, "POST", "/api/post", {
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `text=${encodeURIComponent(text)}`,
  });
  if (res.status === 401) throw new Error("unauthorized");
}

/** 剪贴板历史池条目（手机 syncLogs 镜像） */
export interface ClipHistoryEntry {
  id: number;
  text: string;
  time: string;
  source: string;
}

/** 拉取手机端剪贴板历史（最近 N 条，新→旧） */
export async function getClipboardHistory(
  id: CompanionServiceId = "clipboard"
): Promise<ClipHistoryEntry[]> {
  const res = await requestWithAuth(id, "GET", "/api/history");
  if (res.status === 401) throw new Error("unauthorized");
  if (!res.ok) return [];
  const data = (await res.json()) as { history?: ClipHistoryEntry[] };
  return Array.isArray(data.history) ? data.history : [];
}

// ---------- 文件快传（8888） ----------

/** 清理手机端传来的文件名：剥离路径与 Windows 非法字符，防止目录穿越或写入失败 */
export function sanitizeCompanionFileName(name: string): string {
  const base = (name || "").split(/[\\/]/).pop() || "";
  let safe = Array.from(base)
    .map((ch) => (ch.charCodeAt(0) < 0x20 || '<>:"\\/|?*'.includes(ch) ? "_" : ch))
    .join("")
    .trim()
    .replace(/[. ]+$/g, "");
  if (!safe || safe === "." || safe === "..") safe = "companion_file";
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(safe)) safe = `_${safe}`;
  return safe;
}

/** 目标目录内重名时追加 (1)/(2)…，避免静默覆盖已有文件 */
async function uniqueDestination(targetDir: string, fileName: string): Promise<string> {
  const safe = sanitizeCompanionFileName(fileName);
  let dest = await join(targetDir, safe);
  if (!(await exists(dest))) return dest;
  const dot = safe.lastIndexOf(".");
  const stem = dot > 0 ? safe.slice(0, dot) : safe;
  const ext = dot > 0 ? safe.slice(dot) : "";
  for (let i = 1; i < 1000; i += 1) {
    dest = await join(targetDir, `${stem} (${i})${ext}`);
    if (!(await exists(dest))) return dest;
  }
  return await join(targetDir, `${stem}_${Date.now()}${ext}`);
}

async function saveIncomingCompanionFile(buffer: ArrayBuffer, fileName: string): Promise<string> {
  const docDir = await documentDir();
  const targetDir = await join(docDir, "ADMT", "companion");
  if (!(await exists(targetDir))) {
    await mkdir(targetDir, { recursive: true });
  }
  const dest = await uniqueDestination(targetDir, fileName);
  await writeFile(dest, new Uint8Array(buffer));
  return dest;
}

export async function listSharedFiles(id: CompanionServiceId = "files"): Promise<CompanionSharedFile[]> {
  const res = await requestWithAuth(id, "GET", "/api/files");
  if (res.status === 401) throw new Error("unauthorized");
  return (await res.json()) as CompanionSharedFile[];
}

export async function downloadSharedFile(
  fileId: string,
  fileName: string,
  id: CompanionServiceId = "files"
): Promise<string> {
  const res = await requestWithAuth(id, "GET", `/download?id=${encodeURIComponent(fileId)}`);
  if (res.status === 401) throw new Error("unauthorized");
  if (!res.ok) throw new Error(`download_failed_${res.status}`);
  const buffer = await res.arrayBuffer();
  return saveIncomingCompanionFile(buffer, fileName);
}

export async function uploadFileWithProgress(
  filePath: string,
  onProgress?: (sent: number, total: number) => void,
  id: CompanionServiceId = "files"
): Promise<void> {
  const name = filePath.split(/[\\/]/).pop() || "file.bin";
  const bytes = await readFile(filePath);
  const total = bytes.byteLength;
  onProgress?.(0, total);
  // HTTP 头只允许 ASCII：中文文件名必须 URL 编码（手机端 /upload 会解码还原）。
  const asciiName = encodeURIComponent(name);
  const headers = {
    "Content-Type": "application/octet-stream",
    "Content-Disposition": `attachment; filename="${asciiName}"`,
    "X-Filename": asciiName,
  };
  // 手机端 /upload 按 Content-Length 精确读取请求体（不支持 chunked），
  // 因此必须整块上传；进度只能给起止两点。
  const res = await requestWithAuth(id, "POST", "/upload", {
    headers,
    body: bytes,
  });
  if (res.status === 401) throw new Error("unauthorized");
  if (!res.ok) throw new Error(`upload_failed_${res.status}`);
  onProgress?.(total, total);
}

export async function uploadFileToPhone(
  filePath: string,
  id: CompanionServiceId = "files"
): Promise<void> {
  return uploadFileWithProgress(filePath, undefined, id);
}

/** 准备上传路径：目录→临时 zip 文件；普通文件→原样。返回 [实际上传路径, 展示文件名] */
export async function prepareCompanionUpload(filePath: string): Promise<[string, string]> {
  return invoke<[string, string]>("prepare_companion_upload", { path: filePath });
}

// ---------- 文件快传：手机推送到电脑（端点确认后再下载） ----------

/** 拉取手机端「发送到电脑」的待确认推送列表 */
export async function listPendingPushes(id: CompanionServiceId = "files"): Promise<CompanionSharedFile[]> {
  const res = await requestWithAuth(id, "GET", "/api/pending");
  if (res.status === 401) throw new Error("unauthorized");
  if (!res.ok) return [];
  return (await res.json()) as CompanionSharedFile[];
}

/** 接收一个推送：下载 /push?id= 到本地，再回执 accept */
export async function acceptPushFile(
  offerId: string,
  fileName: string,
  id: CompanionServiceId = "files"
): Promise<string> {
  const res = await requestWithAuth(id, "GET", `/push?id=${encodeURIComponent(offerId)}`);
  if (res.status === 401) throw new Error("unauthorized");
  if (!res.ok) throw new Error(`push_download_failed_${res.status}`);
  const buffer = await res.arrayBuffer();
  const dest = await saveIncomingCompanionFile(buffer, fileName);
  await pushAck(offerId, "accept", id);
  return dest;
}

/** 拒收一个推送 */
export async function rejectPush(offerId: string, id: CompanionServiceId = "files"): Promise<void> {
  await pushAck(offerId, "reject", id);
}

async function pushAck(offerId: string, action: "accept" | "reject", id: CompanionServiceId): Promise<void> {
  try {
    await requestWithAuth(id, "POST", "/api/push_ack", {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: offerId, action }),
    });
  } catch (error) {
    logService.debug("推送回执失败", "companionService", error);
  }
}

// ---------- 通知流转（9091） ----------

export async function listNotifications(
  id: CompanionServiceId = "notify"
): Promise<CompanionNotification[]> {
  const res = await requestWithAuth(id, "GET", "/api/notify");
  if (res.status === 401) throw new Error("unauthorized");
  return (await res.json()) as CompanionNotification[];
}

// ---------- 供 UI 直接调用的错误转换 ----------

export function companionErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message === "unauthorized") return "unauthorized";
  return String(error);
}

// ---------- 传输历史（本地持久化，关窗口不丢） ----------

export interface TransferHistoryEntry {
  id: number;
  /** "MM-DD HH:mm" 展示时间 */
  time: string;
  name: string;
  sizeStr: string;
  /** send = 传到手机；recv = 手机推到电脑 */
  direction: "send" | "recv";
  /** done / failed:<原因> / accepted / rejected */
  status: string;
}

const TRANSFER_HISTORY_KEY = "admt_companion_transfer_history";
const TRANSFER_HISTORY_MAX = 100;

export function getTransferHistory(): TransferHistoryEntry[] {
  try {
    const raw = localStorage.getItem(TRANSFER_HISTORY_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr as TransferHistoryEntry[] : [];
  } catch {
    return [];
  }
}

export function appendTransferHistory(
  entry: Omit<TransferHistoryEntry, "id" | "time"> & { id?: number }
): void {
  try {
    const list = getTransferHistory();
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    list.unshift({
      ...entry,
      id: entry.id ?? now.getTime(),
      time: `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
    });
    if (list.length > TRANSFER_HISTORY_MAX) list.length = TRANSFER_HISTORY_MAX;
    localStorage.setItem(TRANSFER_HISTORY_KEY, JSON.stringify(list));
  } catch {
    /* 存储失败不影响传输 */
  }
}

export function clearTransferHistory(): void {
  try {
    localStorage.removeItem(TRANSFER_HISTORY_KEY);
  } catch {
    /* 忽略 */
  }
}
