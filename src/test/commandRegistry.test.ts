import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = process.cwd();

function registeredCommands(): Set<string> {
  const lib = readFileSync(resolve(ROOT, 'src-tauri/src/lib.rs'), 'utf-8');
  const block = lib.match(/generate_handler!\s*\[([\s\S]*?)\]/);
  if (!block) throw new Error('未找到 generate_handler! 块');
  const names = new Set<string>();
  for (const raw of block[1].split(/[,\n]/)) {
    const cleaned = raw
      .replace(/\/\/.*$/, '')
      .trim()
      .split('::')
      .pop()
      ?.trim() ?? '';
    if (/^[a-z][a-z0-9_]*$/.test(cleaned)) names.add(cleaned);
  }
  return names;
}

function collectSourceFiles(dir: string): string[] {
  const result: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      result.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry) && !/\.(test|spec)\./.test(entry)) {
      result.push(full);
    }
  }
  return result;
}

describe('Tauri 命令注册契约', () => {
  it('前端静态 invoke 的命令全部已在后端注册', () => {
    const registered = registeredCommands();
    expect(registered.size).toBeGreaterThan(100);

    const missing = new Map<string, string>();
    const pattern = /invoke(?:<[^>]*>)?\(\s*['"`]([a-z][a-z0-9_]*)['"`]/g;
    for (const file of collectSourceFiles(resolve(ROOT, 'src'))) {
      const content = readFileSync(file, 'utf-8');
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(content)) !== null) {
        if (!registered.has(match[1])) missing.set(match[1], file);
      }
    }
    expect(
      [...missing.entries()].map(([cmd, file]) => `${cmd} <- ${file}`).sort(),
    ).toEqual([]);
  });

  it('get_rom_download_url 与 watch_fastboot_config_file 均已注册', () => {
    const registered = registeredCommands();
    expect(registered.has('get_rom_download_url')).toBe(true);
    expect(registered.has('watch_fastboot_config_file')).toBe(true);
  });

  it('MCP 前端统一执行入口已注册', () => {
    const registered = registeredCommands();
    expect(registered.has('mcp_execute_tool')).toBe(true);
  });

  it('会话产物目录命令已注册', () => {
    const registered = registeredCommands();
    expect(registered.has('set_active_conversation')).toBe(true);
    expect(registered.has('get_conversation_workspace')).toBe(true);
  });

  it('mcp_execute_tool 的前端入参使用 Tauri 2 要求的 camelCase 键名', () => {
    const executor = readFileSync(resolve(ROOT, 'src/services/mcpExecutor.ts'), 'utf-8');
    expect(executor).toContain('toolName,');
    expect(executor).not.toContain('tool_name:');
    const rust = readFileSync(resolve(ROOT, 'src-tauri/src/mcp/mod.rs'), 'utf-8');
    expect(rust).toMatch(/fn mcp_execute_tool\([\s\S]*?tool_name: String/);
    expect(rust).toMatch(/#\[serde\(rename_all = "camelCase"\)\]\s*pub struct McpExecutionResult/);
  });
});

describe('系统托盘能力契约', () => {
  it('后端提供能力探测命令，销毁托盘时真正移除句柄', () => {
    const registered = registeredCommands();
    expect(registered.has('is_system_tray_supported')).toBe(true);

    const backend = readFileSync(
      resolve(ROOT, 'src-tauri/src/system_features.rs'),
      'utf-8',
    );
    // 旧实现只 set_visible(false)，同 id 再次 build 会失败，导致「关掉后开不回来」
    expect(backend).toContain('remove_tray_by_id(TRAY_ID)');
    expect(backend).not.toContain('托盘菜单更新完成（需要重新创建托盘以更新菜单）');
  });

  it('前端用 Tauri 2 官方 isTauri() 判定，不再依赖 Tauri 1 的 window.__TAURI__', () => {
    const svc = readFileSync(
      resolve(ROOT, 'src/services/systemTrayService.ts'),
      'utf-8',
    );
    expect(svc).toContain('isTauri()');
    expect(svc).toContain("invoke<boolean>('is_system_tray_supported')");
    expect(svc).not.toContain('!window.__TAURI__');
  });

  it('设置页不会用「托盘是否已创建」反向覆盖用户刚打开的开关', () => {
    const panel = readFileSync(
      resolve(ROOT, 'src/components/Settings/OtherSettingsPanel.tsx'),
      'utf-8',
    );
    expect(panel).not.toContain('trayReady !== config.systemTrayEnabled');
    expect(panel).toContain('systemTrayManager.initialize');
  });
});

describe('按键映射注入链路契约', () => {
  it('键盘桥接与运行时诊断命令均已注册', () => {
    const registered = registeredCommands();
    expect(registered.has('inject_key_mapping_event')).toBe(true);
    expect(registered.has('get_key_mapping_diagnostics')).toBe(true);
  });

  it('后端使用设备真实分辨率，且启动失败不会静默当作成功', () => {
    const src = readFileSync(
      resolve(ROOT, 'src-tauri/src/adb/scrcpy/key_mapping.rs'),
      'utf-8',
    );
    expect(src).toContain('query_screen_size');
    expect(src).toContain('supports_motion_event');
    // 旧版把分辨率写死成 1080x2400，且用 .ok() 吞掉 ADB 会话创建失败
    expect(src).not.toMatch(/\(2400\.0,\s*1080\.0\)/);
    expect(src).not.toContain('AdbTouchSession::new(&config.device_serial).ok()');
  });

  it('应用窗口键盘桥接与失焦释放均已接入', () => {
    const panel = readFileSync(
      resolve(ROOT, 'src/components/AdbTools/ScreenMirrorPanel.tsx'),
      'utf-8',
    );
    expect(panel).toContain('injectKeyEvent');
    expect(panel).toContain('__release_all__');
  });
});

describe('托盘参数与下载取消契约', () => {
  it('create_system_tray 参数名可被前端 camelCase 映射', () => {
    const backend = readFileSync(
      resolve(ROOT, 'src-tauri/src/system_features.rs'),
      'utf-8',
    );
    expect(backend).toContain('menu_items: Option<Vec<TrayMenuItem>>');
    expect(backend).not.toContain('_menu_items: Option<Vec<TrayMenuItem>>');
    expect(backend).toContain('build_tray_menu(&app, menu_items)');
  });

  it('cancel_download 真正中断写盘并删除残件，前端不误报失败', () => {
    const backend = readFileSync(
      resolve(ROOT, 'src-tauri/src/commands/download.rs'),
      'utf-8',
    );
    expect(backend).toContain('is_cancelled(&task_id)');
    expect(backend).toContain('DOWNLOAD_CANCELLED');
    // 下载改为写 .part 临时文件，取消/失败清理临时文件，成功后才原子改名
    expect(backend).toContain('fs::remove_file(&part_path)');
    expect(backend).toContain('fs::rename(&part_path, &file_path)');

    const front = readFileSync(
      resolve(ROOT, 'src/services/onlineResourcesService.ts'),
      'utf-8',
    );
    expect(front).toContain("errorMessage.includes('DOWNLOAD_CANCELLED')");
  });
});

describe('Root 镜像修补（Magisk / KernelSU / APatch）契约', () => {
  it('新增的刷入与 KMI 探测命令均已注册', () => {
    const registered = registeredCommands();
    expect(registered.has('root_flash_patched_image')).toBe(true);
    expect(registered.has('root_detect_kmi')).toBe(true);
  });

  it('patch_boot_image_local 支持分区参数化（boot/init_boot/vendor_boot）与 KMI/SuperKey', () => {
    const src = readFileSync(
      resolve(ROOT, 'src-tauri/src/root/patch.rs'),
      'utf-8',
    );
    // 旧实现硬编码 boot.img / new-boot.img，GKI（Android 13+）设备会走错文件
    expect(src).toContain('partition: Option<String>');
    expect(src).toContain('kmi: Option<String>');
    expect(src).toContain('super_key: Option<String>');
    // 工作镜像按分区命名，而非永远 boot.img
    expect(src).toContain('format!("{}.img", partition)');
    expect(src).toContain('format!("new-{}.img", partition)');
    // APatch 仅支持 boot 分区（强制覆盖用户选择）
    expect(src).toContain('eq_ignore_ascii_case("APatch")');
    expect(src).toContain('"boot".to_string()');
  });

  it('ensure_root_patch_tool 可自动安装 ksud 与 kptools/kpimg（PC 原生修补）', () => {
    const src = readFileSync(
      resolve(ROOT, 'src-tauri/src/root/patch.rs'),
      'utf-8',
    );
    expect(src).toContain('"ksud" => ensure_ksud');
    expect(src).toContain('"kptools" | "kpimg-android" => ensure_kptools');
    // 不再把 KSU/APatch 一律判为「需设备端」
    expect(src).not.toContain('该引擎无法在电脑端自动注入内核');
  });

  it('前端引擎选择覆盖四种引擎，并按引擎透传 KMI / SuperKey', () => {
    const panel = readFileSync(
      resolve(ROOT, 'src/components/Root/PatchImagePanel.tsx'),
      'utf-8',
    );
    expect(panel).toContain('"KernelSU"');
    expect(panel).toContain('"SukiSU Ultra"');
    expect(panel).toContain('"APatch"');
    expect(panel).toContain('partition: partition === "auto" ? null : partition');
    expect(panel).toContain('kmi: (patchType === "KernelSU" || patchType === "SukiSU Ultra") ? kmi : null');
    expect(panel).toContain('superKey: patchType === "APatch" ? superKey : null');
  });

  it('刷入命令支持禁用 AVB 校验（高危写 vbmeta）', () => {
    const src = readFileSync(
      resolve(ROOT, 'src-tauri/src/root/workflow.rs'),
      'utf-8',
    );
    expect(src).toContain('disable_avb: Option<bool>');
    expect(src).toContain('"--disable-verification"');
  });

  it('推荐分区按设备真实分区表判断，不再仅凭 SDK>=33 推荐 init_boot', () => {
    const src = readFileSync(
      resolve(ROOT, 'src-tauri/src/root/workflow.rs'),
      'utf-8',
    );
    expect(src).toContain('ls -1 /dev/block/by-name');
    expect(src).toContain('parse_root_relevant_partitions');
    expect(src).toContain('infer_recommended_partition');
    expect(src).toContain('available_partitions');
    expect(src).toContain('partition_table_detected');
    // 设备不存在 init_boot 时阻断，避免刷入不存在的分区
    expect(src).toContain('设备分区表中不存在');
    // 旧逻辑：只要 sdk>=33 就无条件推荐 init_boot
    expect(src).not.toContain('let recommended = if sdk.map(|v| v >= 33).unwrap_or(false) {');

    const service = readFileSync(
      resolve(ROOT, 'src/services/oneClickRootService.ts'),
      'utf-8',
    );
    expect(service).toContain('availablePartitions');
    expect(service).toContain('if (availablePartitions.includes("init_boot")) return "init_boot"');
    const panel = readFileSync(
      resolve(ROOT, 'src/components/Root/OneClickRootPanel.tsx'),
      'utf-8',
    );
    expect(panel).toContain('availablePartitions');
  });

  it('新增 root_check_image_version 并接入一键 Root 流程，拦截旧版本镜像', () => {
    const registered = registeredCommands();
    expect(registered.has('root_check_image_version')).toBe(true);
    const src = readFileSync(
      resolve(ROOT, 'src-tauri/src/root/workflow.rs'),
      'utf-8',
    );
    expect(src).toContain('pub async fn root_check_image_version');
    expect(src).toContain('extract_version_tokens');
    expect(src).toContain('evaluate_image_version');
    expect(src).toContain('"mismatch"');

    const service = readFileSync(
      resolve(ROOT, 'src/services/oneClickRootService.ts'),
      'utf-8',
    );
    expect(service).toContain('root_check_image_version');
    expect(service).toContain('checkImageVersion');
    expect(service).toContain('镜像版本与设备系统不匹配');
  });

  it('Root 校验区分等待授权与未安装 su，等待授权不触发回滚', () => {
    const rust = readFileSync(
      resolve(ROOT, 'src-tauri/src/root/workflow.rs'),
      'utf-8',
    );
    expect(rust).toContain('pub authorization_pending: bool');
    expect(rust).toContain('pub su_installed: bool');
    expect(rust).toContain('"su -v"');
    expect(rust).toContain('su 尚未授权');

    const service = readFileSync(
      resolve(ROOT, 'src/services/oneClickRootService.ts'),
      'utf-8',
    );
    expect(service).toContain('verification.authorizationPending');
    expect(service).toContain('等待手机授权 Root');
    // 等待授权分支只记录状态与提示，不能 throw 触发回滚
    expect(service).toContain('pendingRootAuthorization = true');

    const panel = readFileSync(
      resolve(ROOT, 'src/components/Root/OneClickRootPanel.tsx'),
      'utf-8',
    );
    expect(panel).toContain('已刷入 Root，等待手机授权');
    expect(panel).toContain('重新校验 Root');
  });
});

describe('标准日志规则与工具下载链路', () => {
  it('AGENTS.md 已固化标准日志规范', () => {
    const doc = readFileSync(resolve(ROOT, 'AGENTS.md'), 'utf-8');
    expect(doc).toContain('6. 标准日志规范');
    expect(doc).toContain('log::{info, warn, error, debug}');
    expect(doc).toContain('logService');
  });

  it('read_plugin_log_files 已注册且读取 tauri-plugin-log 的 LogDir', () => {
    const lib = readFileSync(resolve(ROOT, 'src-tauri/src/lib.rs'), 'utf-8');
    const handler = lib.match(/generate_handler!\s*\[([\s\S]*?)\]/)?.[1] ?? '';
    expect(handler).toContain('read_plugin_log_files');
    const core = readFileSync(resolve(ROOT, 'src-tauri/src/core/log.rs'), 'utf-8');
    expect(core).toContain('pub fn read_plugin_log_files');
    expect(core).toContain('app_log_dir()');
  });

  it('日志页提供载入历史与打开日志目录，并接入统一 logService', () => {
    const panel = readFileSync(
      resolve(ROOT, 'src/components/Others/LogsPanel.tsx'),
      'utf-8',
    );
    expect(panel).toContain('logService.refreshFromBackend(500)');
    expect(panel).toContain('logService.getPluginLogDirectory()');
    expect(panel).toContain('invoke("open_folder", { path: dir })');
    const svc = readFileSync(resolve(ROOT, 'src/services/logService.ts'), 'utf-8');
    expect(svc).toContain('"read_plugin_log_files"');
    expect(svc).toContain('importHistoryLines');
    expect(svc).toContain('parsePluginLogLine');
  });

  it('默认采集级别包含 info，功能日志默认可见', () => {
    const store = readFileSync(resolve(ROOT, 'src/stores/appStore.ts'), 'utf-8');
    expect(store).toContain('logRecordingLevels: ["error", "warning", "info"]');
    const svc = readFileSync(resolve(ROOT, 'src/services/logService.ts'), 'utf-8');
    expect(svc).toContain('["error", "warning", "info"]');
    const logsPanel = readFileSync(
      resolve(ROOT, 'src/components/Others/LogsPanel.tsx'),
      'utf-8',
    );
    expect(logsPanel).toContain('["error", "warning", "info"]');
    expect(logsPanel).toContain('logRecordingLevels');
  });

  it('工具下载改走 GitHub API，并支持系统代理与镜像兜底', () => {
    const src = readFileSync(resolve(ROOT, 'src-tauri/src/root/patch.rs'), 'utf-8');
    expect(src).toContain('KSU_LATEST_API');
    expect(src).toContain('KERNELPATCH_LATEST_API');
    expect(src).toContain('https://api.github.com/repos/tiann/KernelSU/releases/latest');
    expect(src).not.toContain('format!("{}/latest", KSU_RELEASES)');
    expect(src).toContain('windows_system_proxy()');
    expect(src).toContain('ProxyEnable');
    expect(src).toContain('https://ghproxy.net/');
    expect(src).toContain('https://gh-proxy.com/');
    expect(src).toContain('fetch_release_json');
    expect(src).toContain('[root-patch]');
    // 空响应体必须视为失败，否则镜像返回 200 但 0 字节会被当成成功
    expect(src).toContain('下载内容异常');
  });

  it('三语 logs_panel 新增按钮文案一致', () => {
    for (const locale of ['zh-CN', 'en-US', 'zh-TW']) {
      const json = JSON.parse(
        readFileSync(resolve(ROOT, `src/i18n/locales/${locale}.json`), 'utf-8'),
      );
      expect(json.logs_panel.load_history).toBeTruthy();
      expect(json.logs_panel.open_log_dir).toBeTruthy();
    }
  });
});

describe('主窗口关闭确认与防后台残留契约', () => {
  it('主窗口销毁时后端兜底退出进程，且不再预创建隐藏的 ai-chat 窗口', () => {
    const lib = readFileSync(resolve(ROOT, 'src-tauri/src/lib.rs'), 'utf-8');
    expect(lib).toContain('WindowEvent::Destroyed');
    expect(lib).toContain('app_handle.exit(0)');

    const conf = JSON.parse(
      readFileSync(resolve(ROOT, 'src-tauri/tauri.conf.json'), 'utf-8'),
    ) as { app?: { windows?: Array<{ label: string }> } };
    const labels = (conf.app?.windows ?? []).map((w) => w.label);
    expect(labels).toContain('main');
    expect(labels).not.toContain('ai-chat');
  });

  it('TitleBar 与全局拦截器共用 requestMainWindowClose 并同步软件设置', () => {
    const traySvc = readFileSync(
      resolve(ROOT, 'src/services/systemTrayService.ts'),
      'utf-8',
    );
    expect(traySvc).toContain('requestMainWindowClose');
    expect(traySvc).toContain('ensureMainWindowCloseInterceptor');

    const titleBar = readFileSync(
      resolve(ROOT, 'src/components/Bar/TitleBar.tsx'),
      'utf-8',
    );
    expect(titleBar).toContain('requestMainWindowClose()');
    expect(titleBar).not.toContain('getCurrentWindow().close()');

    const dialog = readFileSync(
      resolve(ROOT, 'src/components/Common/CloseConfirmDialog.tsx'),
      'utf-8',
    );
    expect(dialog).toContain('closeConfirmEnabled');
    expect(dialog).toContain('minimizeToTrayOnClose');
    expect(dialog).toContain('systemTrayEnabled');
  });
});

describe("在线 ROM 按需提取镜像契约（不下载整包）", () => {
  it("在线提取统一走 extract_online_image_sync，支持 tgz 流式与 zip Range 分片", () => {
    const src = readFileSync(
      resolve(ROOT, "src-tauri/src/commands/rom.rs"),
      "utf-8",
    );
    expect(src).toContain("pub fn extract_online_image_sync");
    expect(src).toContain("MultiGzDecoder::new");
    expect(src).toContain("extract_image_from_tar_stream");
    expect(src).toContain("ota_zip_payload_range");
    expect(src).toContain("zip_partition_image");
    expect(src).toContain("direct_image");
    // Range 读取必须拒绝整包 200 回退，避免悄悄下载完整 ROM
    expect(src).toContain("避免下载整个固件包");
    // Tauri 命令复用同一实现并推送进度
    expect(src).toContain("extract_online_partition");
    expect(src).toContain("extract_online_image_streaming(&url, &part_name, &out_dir");
  });

  it("MCP 暴露 admt_extract_rom_image_from_url 并受指令开关管控", () => {
    const mcp = readFileSync(resolve(ROOT, "src-tauri/src/mcp/mod.rs"), "utf-8");
    expect(mcp).toContain('"name": "admt_extract_rom_image_from_url"');
    expect(mcp).toContain('"admt_extract_rom_image_from_url" =>');
    expect(mcp).toContain("crate::commands::rom::extract_online_image_sync");
    expect(mcp).toContain('"admt_download_rom_file", "admt_extract_rom_image_from_url"');
  });
});
