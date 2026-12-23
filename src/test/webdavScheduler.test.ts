import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();

function readSrc(rel: string): string {
  return readFileSync(resolve(ROOT, rel), 'utf-8');
}

describe('WebDAV 自动备份调度契约', () => {
  const service = readSrc('src/services/settingsBackupService.ts');
  const panel = readSrc('src/components/Settings/DataBackupPanel.tsx');

  it('不再用 schedulerStarted 早退把调度器锁死', () => {
    expect(service).not.toMatch(/\bschedulerStarted\b/);
  });

  it('轮询定时器常驻且幂等，不依赖启动那一刻的配置就绪状态', () => {
    const ensure = service.match(/function ensureSchedulerTimer\(\)[\s\S]*?\n\}/)?.[0];
    expect(ensure).toBeTruthy();
    expect(ensure).toMatch(/if \(schedulerTimer !== null\) return;/);
    expect(ensure).toMatch(/window\.setInterval/);
    expect(ensure).toMatch(/getWebDavConfig\(\)/);
  });

  it('启动函数先挂定时器再判断配置，且保留启动备份逻辑', () => {
    const start = service.match(/export async function startAutoBackupScheduler\(\)[\s\S]*?\n\}/)?.[0];
    expect(start).toBeTruthy();
    expect(start).toMatch(/ensureSchedulerTimer\(\);/);
    expect(start!.indexOf('ensureSchedulerTimer()')).toBeLessThan(start!.indexOf('getWebDavConfig('));
    expect(start).toMatch(/backupOnStart/);
  });

  it('提供配置保存后的重建入口并同样挂上定时器', () => {
    const reconfigure = service.match(
      /export async function reconfigureAutoBackupScheduler\(\)[\s\S]*?\n\}/
    )?.[0];
    expect(reconfigure).toBeTruthy();
    expect(reconfigure).toMatch(/ensureSchedulerTimer\(\);/);
    expect(reconfigure).toMatch(/getWebDavConfig\(\)/);
  });

  it('到期判断基于最新配置，手动模式（间隔<=0）永不自动触发', () => {
    const due = service.match(/function isDue\(cfg: WebDavConfigView\)[\s\S]*?\n\}/)?.[0];
    expect(due).toBeTruthy();
    expect(due).toMatch(/intervalMs === 0/);
    expect(due).toMatch(/Date\.now\(\) - last >= intervalMs/);
  });

  it('设置面板保存配置后立即重建调度器，新启用无需等重启', () => {
    const persist = panel.match(/const persistDraft = async \(\)[\s\S]*?\n {2}\};/)?.[0];
    expect(persist).toBeTruthy();
    expect(persist).toMatch(/reconfigureAutoBackupScheduler\(\)/);
    expect(persist!.indexOf('saveWebDavConfig')).toBeLessThan(
      persist!.indexOf('reconfigureAutoBackupScheduler')
    );
  });
});
