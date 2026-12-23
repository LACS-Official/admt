/** 剪贴板自动同步的共享状态与开关。
 *
 * 自动同步监听放在互联窗口根组件，子页关闭/切走时仍持续工作；
 * 剪贴板子页与窗口共用 lastPushed / lastPhone，避免双份状态互相覆盖或形成回环。
 */
export const CLIPBOARD_AUTO_KEY = "admt_companion_clipboard_auto";
export const CLIPBOARD_AUTO_EVENT = "admt-companion-clipboard-auto-change";

let lastPushedText = "";
let lastPhoneText = "";

export function getLastPushedText(): string {
  return lastPushedText;
}

export function setLastPushedText(text: string): void {
  lastPushedText = text;
}

export function getLastPhoneText(): string {
  return lastPhoneText;
}

export function setLastPhoneText(text: string): void {
  lastPhoneText = text;
}

/** 切换目标设备/解绑时清空防回环记录，避免旧设备的文本抑制新设备同步 */
export function resetClipboardSyncState(): void {
  lastPushedText = "";
  lastPhoneText = "";
}

export function isClipboardAutoSyncEnabled(): boolean {
  try {
    return localStorage.getItem(CLIPBOARD_AUTO_KEY) === "1";
  } catch {
    return false;
  }
}

export function setClipboardAutoSyncEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(CLIPBOARD_AUTO_KEY, enabled ? "1" : "0");
  } catch {
    /* 忽略存储失败 */
  }
  try {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(CLIPBOARD_AUTO_EVENT, { detail: enabled }));
    }
  } catch {
    /* 忽略事件派发失败 */
  }
}
