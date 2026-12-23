import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf-8');

describe('日志记录设置迁移到日志页面', () => {
  it('基础设置不再包含日志级别与保留时长设置', () => {
    const panel = read('src/components/Settings/OtherSettingsPanel.tsx');
    expect(panel).not.toContain('logRecordingLevels');
    expect(panel).not.toContain('logRetentionDays');
    expect(panel).not.toContain('log_section_title');
  });

  it('日志页面提供保留时长与记录级别设置弹窗', () => {
    const panel = read('src/components/Others/LogsPanel.tsx');
    expect(panel).toContain('logs_panel.log_settings');
    expect(panel).toContain('handleLogRetentionChange');
    expect(panel).toContain('handleToggleLogLevel');
    expect(panel).toContain('applyLogRetention');
    expect(panel).toContain('applyRecordedLevelsFilter');
    expect(panel).toContain('logRecordingLevels');
  });
});

describe('AI / 命令行 / 设置使用独立窗口', () => {
  it('窗口管理器统一负责创建、聚焦与定向定位', () => {
    const svc = read('src/services/windowManagerService.ts');
    expect(svc).toContain('WebviewWindow.getByLabel');
    expect(svc).toContain('new WebviewWindow(label');
    expect(svc).toContain('openAIChatWindow');
    expect(svc).toContain('openCommandLineWindow');
    expect(svc).toContain('openSettingsWindow');
    expect(svc).toContain('emitTo("settings", "settings-navigate"');
  });

  it('主窗口入口不再把 AI / 命令行 / 设置切入主视图', () => {
    const main = read('src/components/MainContent/MainContent.tsx');
    expect(main).toContain('openAIChatWindow');
    expect(main).toContain('openCommandLineWindow');
    expect(main).toContain('openSettingsWindow');
    expect(main).toContain('legacyViewRedirectedRef');
  });

  it('设置独立窗口挂载全局弹窗宿主与页签定位', () => {
    const win = read('src/components/Settings/SettingsWindow.tsx');
    expect(win).toContain('SettingsPanel initialTab={initialTab}');
    expect(win).toContain('ConfirmDialogHost');
    expect(win).toContain('SecurityVerificationDialog');

    const panel = read('src/components/Settings/SettingsPanel.tsx');
    expect(panel).toContain('settings-navigate');
    expect(panel).toContain('normalizeSettingsView');

    const main = read('src/main.tsx');
    expect(main).toContain('label === "settings"');
    expect(main).toContain('SettingsWindow');
  });

  it('capabilities 授权 settings 窗口', () => {
    const cap = JSON.parse(read('src-tauri/capabilities/default.json')) as {
      windows: string[];
    };
    expect(cap.windows).toContain('ai-chat');
    expect(cap.windows).toContain('command-line');
    expect(cap.windows).toContain('settings');
  });
});
