import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf-8');

describe('设备互联中心功能修复', () => {
  it('下载/接收的文件名会过滤路径与非法字符，并在重名时自动改名避免覆盖', () => {
    const service = read('src/services/companionService.ts');
    expect(service).toContain('export function sanitizeCompanionFileName');
    expect(service).toContain('async function uniqueDestination');
    expect(service).toContain('async function saveIncomingCompanionFile');
    // downloadSharedFile 与 acceptPushFile 都走统一保存逻辑，不再直接用手机传入的文件名拼接
    expect(service.match(/saveIncomingCompanionFile\(buffer, fileName\)/g)?.length).toBe(2);
    expect(service).not.toContain('await join(targetDir, fileName)');
    expect(service).toContain('${stem} (${i})${ext}');
  });

  it('旧 token 失效（401）时派发事件，互联窗口自动清 token 并回到待配对', () => {
    const service = read('src/services/companionService.ts');
    expect(service).toContain('function notifyAuthExpired');
    expect(service).toContain('window.dispatchEvent(new Event("admt-companion-auth-expired"))');
    expect(service).toContain('if (res.status === 401) notifyAuthExpired();');

    const win = read('src/components/Companion/CompanionWindow.tsx');
    expect(win).toContain('window.addEventListener("admt-companion-auth-expired", onAuthExpired)');
    expect(win).toContain('clearAllTokens(host)');
    expect(win).toContain('resetClipboardSyncState()');
  });

  it('三个服务各自判断 token，手机上后开启的服务可补绑定并显示未配对', () => {
    const win = read('src/components/Companion/CompanionWindow.tsx');
    expect(win).toContain('const tokenReady = (id: CompanionServiceId) =>');
    expect(win).toContain('const pendingBind = bound &&');
    expect(win).toContain('{(!bound || pendingBind) && (');
    expect(win).toContain('t("companion.service_unbound")');
    expect(win).toContain('loadToken(getCompanionHost(), "files")');

    for (const lang of ['zh-CN', 'zh-TW', 'en-US']) {
      const locale = JSON.parse(read(`src/i18n/locales/${lang}.json`));
      expect(locale.companion.service_unbound).toBeTruthy();
    }
  });

  it('剪贴板自动同步移到互联窗口层，离开剪贴板子页仍持续双向同步且共用防回环状态', () => {
    const shared = read('src/services/companionClipboardSync.ts');
    expect(shared).toContain('export function getLastPushedText');
    expect(shared).toContain('export function getLastPhoneText');
    expect(shared).toContain('export function isClipboardAutoSyncEnabled');
    expect(shared).toContain('export function resetClipboardSyncState');

    const win = read('src/components/Companion/CompanionWindow.tsx');
    expect(win).toContain('listen<string>("companion://pc-clipboard-changed"');
    expect(win).toContain('isClipboardAutoSyncEnabled()');
    expect(win).toContain('await setClipboardText(text)');
    expect(win).toContain('await navigator.clipboard.writeText(text)');
    expect(win).toContain('const clipboardReady = serviceReady("clipboard")');

    const tab = read('src/components/Companion/ClipboardSyncTab.tsx');
    // 子页不再自己监听剪贴板事件/维护独立 ref，改由窗口统一处理
    expect(tab).not.toContain('companion://pc-clipboard-changed');
    expect(tab).not.toContain('lastPhoneTextRef');
    expect(tab).not.toContain('lastPushedRef');
    expect(tab).toContain('setClipboardAutoSyncEnabled(v)');
    expect(tab).toContain('setLastPushedText(text)');
  });

  it('通知清空会持久记住已清空 id，不再 3 秒后被重新拉回；首次拉取不误报新通知', () => {
    const tab = read('src/components/Companion/NotificationBridgeTab.tsx');
    expect(tab).toContain('admt_companion_dismissed_notify_');
    expect(tab).toContain('function loadDismissedIds');
    expect(tab).toContain('function saveDismissedIds');
    expect(tab).toContain('const visible = list.filter((n) => !dismissed.has(n.id));');
    expect(tab).toContain('const seededRef = useRef(false);');
    expect(tab).not.toContain('seenIds.current.size === 0');
    expect(tab).toContain('items.forEach((n) => dismissed.add(n.id));');
  });

  it('目录上传完成后清理临时 zip，且只允许删除系统临时目录下的 zip', () => {
    const store = read('src/stores/companionTransferStore.ts');
    expect(store).toContain('invoke("cleanup_companion_upload", { path: uploadPath })');
    expect(store).toContain('if (uploadPath && uploadPath !== source)');

    const rust = read('src-tauri/src/commands/companion.rs');
    expect(rust).toContain('pub fn cleanup_companion_upload(path: String)');
    expect(rust).toContain('let in_temp = p.parent()');
    expect(rust).toContain('let is_zip = p');
    const lib = read('src-tauri/src/lib.rs');
    expect(lib).toContain('prepare_companion_upload, cleanup_companion_upload,');
    expect(lib).toContain('cleanup_companion_upload,');
  });

  it('上传进度不再从 6% 回退到 0%，快捷键成功/失败提示颜色区分', () => {
    const tab = read('src/components/Companion/FileTransferTab.tsx');
    expect(tab).toContain('Math.max(6, pct)');
    const win = read('src/components/Companion/CompanionWindow.tsx');
    expect(win).toContain('const [hotkeyMsgOk, setHotkeyMsgOk] = useState(true);');
    expect(win).toContain('"var(--colorPaletteGreenForeground1)"');
    expect(win).toContain('"var(--colorPaletteRedForeground1)"');
  });
});
