import { invoke } from "@tauri-apps/api/core";
import { readFile, writeFile, mkdir, exists } from "@tauri-apps/plugin-fs";
import { documentDir, join } from "@tauri-apps/api/path";
import { logService } from "./logService";
import { deviceService } from "./deviceService";
import type { CommandResult } from "../types/device";

/** ADMTCompanion（玩机管家安卓端）互联协议。
 *
 * 手机端每个工具内置一个 HTTP ServerSocket，桌面端通过 `adb forward` 把端口转到
 * 127.0.0.1 后访问。鉴权（PcConnectAuthManager）：
 *  1. GET /api/auth_challenge -> { challenge, ts }（PIN 永不上网络）
 *  2. proof = hex(HMAC-SHA256(SHA-256("admt-pin|" + pin), challenge))
 *  3. POST /api/auth_bind { challenge, proof } -> { token }
 * 之后请求带 Cookie admt_auth_token / query token= / 或 HMAC 签名头：
 *  key = SHA-256("admt-companion|" + token)
 *  sig = hex(HMAC-SHA256(key, ts + "." + nonce + "." + path))
 *  请求头：X-Admt-Auth / X-Admt-Ts / X-Admt-Nonce / X-Admt-Sig
 */

export const COMPANION_PACKAGE = "admtapk.lacs.cc";

export type CompanionServiceId = "clipboard" | "files" | "notify";

export interface CompanionServiceDef {
  id: CompanionServiceId;
  /** 手机端 ServerSocket 端口 */
  remotePort: number;
  /** 本地 adb forward 端口（固定值，避免冲突） */
  localPort: number;
  /** am start --ei target_screen，见 AppRoutes.OVERLAY_IDS */
  screenId: number;
  /** i18n key（companion.services.<key>） */
  labelKey: string;
}

export const COMPANION_SERVICES: Record<CompanionServiceId, CompanionServiceDef> = {
  clipboard: { id: "clipboard", remotePort: 8989, localPort: 18989, screenId: 71, labelKey: "clipboard" },
  files: { id: "files", remotePort: 8888, localPort: 18888, screenId: 72, labelKey: "files" },
  notify: { id: "notify", remotePort: 9091, localPort: 19091, screenId: 74, labelKey: "notify" },
};

export const COMPANION_SERVICE_LIST: CompanionServiceDef[] = [
  COMPANION_SERVICES.clipboard,
  COMPANION_SERVICES.files,
  COMPANION_SERVICES.notify,
];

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

// ---------- Token 持久化（按设备序列号隔离） ----------

const TOKEN_PREFIX = "admt_companion_token_";

function tokenKey(serial: string, id: CompanionServiceId): string {
  return `${TOKEN_PREFIX}${serial}_${id}`;
}

export function loadToken(serial: string, id: CompanionServiceId): string | null {
  try {
    return localStorage.getItem(tokenKey(serial, id));
  } catch {
    return null;
  }
}

export function saveToken(serial: string, id: CompanionServiceId, token: string): void {
  try {
    localStorage.setItem(tokenKey(serial, id), token);
  } catch (error) {
    logService.warn("保存互联 token 失败", "companionService", error);
  }
}

export function clearToken(serial: string, id: CompanionServiceId): void {
  try {
    localStorage.removeItem(tokenKey(serial, id));
  } catch {
    /* 忽略 */
  }
}

// ---------- HTTP 基础 ----------

function serviceUrl(id: CompanionServiceId, path: string): string {
  return `http://127.0.0.1:${COMPANION_SERVICES[id].localPort}${path}`;
}

async function requestWithAuth(
  id: CompanionServiceId,
  method: string,
  path: string,
  options: { body?: BodyInit; headers?: Record<string, string>; token?: string | null; raw?: boolean } = {}
): Promise<Response> {
  const serial = currentSerial;
  const token = options.token !== undefined ? options.token : serial ? loadToken(serial, id) : null;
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
  return fetch(serviceUrl(id, path), {
    method,
    headers,
    body: options.body,
  });
}

/** 记录当前设备序列号，供请求签名取 token 用 */
let currentSerial = "";

export function setCompanionDevice(serial: string): void {
  currentSerial = serial;
}

// ---------- 设备侧：检测 / 启动 / 端口转发 ----------

export async function isCompanionInstalled(serial: string): Promise<boolean> {
  try {
    const result: CommandResult = await deviceService.executeAdbCommand(serial, "shell", [
      "pm",
      "path",
      COMPANION_PACKAGE,
    ]);
    return result.success && result.output.includes("package:");
  } catch (error) {
    logService.debug("检测互联 App 失败", "companionService", error);
    return false;
  }
}

export async function launchCompanionTool(serial: string, id: CompanionServiceId): Promise<boolean> {
  const def = COMPANION_SERVICES[id];
  try {
    const result: CommandResult = await deviceService.executeAdbCommand(serial, "shell", [
      "am",
      "start",
      "-n",
      `${COMPANION_PACKAGE}/.MainActivity`,
      "--ei",
      "target_screen",
      String(def.screenId),
    ]);
    return result.success;
  } catch (error) {
    logService.error("启动互联工具页失败", "companionService", error);
    return false;
  }
}

export async function forwardCompanionPorts(serial: string): Promise<void> {
  for (const def of COMPANION_SERVICE_LIST) {
    try {
      await deviceService.executeAdbCommand(serial, "forward", [
        `tcp:${def.localPort}`,
        `tcp:${def.remotePort}`,
      ]);
    } catch (error) {
      logService.warn(`端口转发失败 ${def.remotePort}`, "companionService", error);
    }
  }
}

export async function removeCompanionForwards(serial: string): Promise<void> {
  for (const def of COMPANION_SERVICE_LIST) {
    try {
      await deviceService.executeAdbCommand(serial, "forward", ["--remove", `tcp:${def.localPort}`]);
    } catch {
      /* 清理失败可忽略 */
    }
  }
}

/** 探测服务是否已开（手机端 toggleService 打开 ServerSocket 才响应） */
export async function probeCompanionService(id: CompanionServiceId): Promise<boolean> {
  try {
    const res = await fetch(serviceUrl(id, "/api/auth_challenge"), { method: "GET" });
    return res.ok;
  } catch {
    return false;
  }
}

// ---------- 配对（挑战应答，PIN 不上网） ----------

export async function bindWithPin(
  id: CompanionServiceId,
  serial: string,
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
    const bindData = (await bindRes.json()) as BindResult & { token?: string };
    if (bindData.success && bindData.token) {
      saveToken(serial, id, bindData.token);
      return { success: true, token: bindData.token };
    }
    return { success: false, message: bindData.message || "auth_bind_failed" };
  } catch (error) {
    logService.debug("互联配对失败", "companionService", error);
    return { success: false, message: "network_error" };
  }
}

/** 兼容旧接口：PIN 直接验证（仅走 USB 转发时使用） */
export async function verifyPinFallback(
  id: CompanionServiceId,
  serial: string,
  pin: string
): Promise<BindResult> {
  try {
    const res = await fetch(serviceUrl(id, `/api/verify_pin?pin=${encodeURIComponent(pin.trim())}`));
    const data = (await res.json()) as BindResult;
    if (data.success && data.token) {
      saveToken(serial, id, data.token);
      return { success: true, token: data.token };
    }
    return { success: false, message: data.message || "verify_pin_failed" };
  } catch (error) {
    logService.debug("PIN 校验失败", "companionService", error);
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

// ---------- 文件快传（8888） ----------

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
  const docDir = await documentDir();
  const targetDir = await join(docDir, "ADMT", "companion");
  if (!(await exists(targetDir))) {
    await mkdir(targetDir, { recursive: true });
  }
  const dest = await join(targetDir, fileName);
  await writeFile(dest, new Uint8Array(buffer));
  return dest;
}

export async function uploadFileToPhone(
  filePath: string,
  id: CompanionServiceId = "files"
): Promise<void> {
  const name = filePath.split(/[\\/]/).pop() || "file.bin";
  const bytes = await readFile(filePath);
  // 手机端解析头里 filename=，body 为原始字节
  const res = await requestWithAuth(id, "POST", "/upload", {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${name}"`,
      "X-Filename": name,
    },
    body: bytes as unknown as BodyInit,
  });
  if (res.status === 401) throw new Error("unauthorized");
  if (!res.ok) throw new Error(`upload_failed_${res.status}`);
}

// ---------- 通知流转（9091） ----------

export async function listNotifications(
  id: CompanionServiceId = "notify"
): Promise<CompanionNotification[]> {
  const res = await requestWithAuth(id, "GET", "/api/notify");
  if (res.status === 401) throw new Error("unauthorized");
  return (await res.json()) as CompanionNotification[];
}

// ---------- 一键就绪：转发 + 探测 ----------

export interface CompanionConnectStatus {
  installed: boolean;
  forwardsReady: boolean;
  services: Record<CompanionServiceId, boolean>;
}

export async function prepareCompanionConnection(
  serial: string
): Promise<CompanionConnectStatus> {
  setCompanionDevice(serial);
  const installed = await isCompanionInstalled(serial);
  if (!installed) {
    return {
      installed: false,
      forwardsReady: false,
      services: { clipboard: false, files: false, notify: false },
    };
  }
  await forwardCompanionPorts(serial);
  const services = {
    clipboard: await probeCompanionService("clipboard"),
    files: await probeCompanionService("files"),
    notify: await probeCompanionService("notify"),
  };
  return { installed: true, forwardsReady: true, services };
}

/** 供 UI 直接调用的错误转换 */
export function companionErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message === "unauthorized") return "unauthorized";
  return String(error);
}
