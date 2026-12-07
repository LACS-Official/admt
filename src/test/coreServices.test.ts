import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8');

/**
 * 核心服务契约测试：这些服务依赖 Tauri IPC / 浏览器 API，
 * 无法在 vitest 的 node 环境直接实例化，因此以源码契约方式锁定关键行为，
 * 防止回归（尤其是已经修过的假成功、静默异常、错误链丢失问题）。
 */
describe('controlService 命令执行契约', () => {
  const src = read('src/services/controlService.ts');

  it('空命令返回 skipped 语义而非伪装成功', () => {
    expect(src).toMatch(/skipped:\s*true/);
    expect(src).not.toMatch(/command\.trim\(\)\.length === 0[\s\S]{0,80}success:\s*true/);
  });

  it('DeviceControlPanel 对 skipped 给出「无需执行」提示', () => {
    const ui = read('src/components/AdbTools/DeviceControlPanel.tsx');
    expect(ui).toMatch(/res\.skipped/);
    expect(ui).toMatch(/无需执行/);
  });
});

describe('logService 错误链契约', () => {
  const src = read('src/services/logService.ts');

  it('文件日志写入时携带 errorCode / stack / context', () => {
    expect(src).toMatch(/sendToPluginLog\(\s*params\.level[\s\S]{0,300}errorCode:/);
    expect(src).toContain('stackTrace: params.stackTrace');
  });

  it('Error 对象被显式提取 name/message/stack', () => {
    expect(src).toContain('details instanceof Error');
    expect(src).toMatch(/name:\s*details\.name,\s*message:\s*details\.message,\s*stack:\s*details\.stack/);
  });

  it('对外 API 不再使用 any，改用 LogDetails(unknown)', () => {
    expect(src).toContain('export type LogDetails = unknown');
    expect(src).not.toMatch(/details\?:\s*any/);
    expect(src).not.toMatch(/context\?:\s*any/);
  });

  it('写盘单条日志有长度上限，防止大对象撑爆日志文件', () => {
    expect(src).toContain('MAX_LOG_LINE');
    expect(src).toMatch(/\.\.\.\(truncated\)/);
  });
});

describe('deviceService 轮询异常契约', () => {
  const src = read('src/services/deviceService.ts');

  it('自动检测轮询异常不再静默吞掉', () => {
    expect(src).not.toContain('静默处理轮询中的常规错误');
    expect(src).toMatch(/logService\.debug\(["']设备自动检测轮询失败/);
  });

  it('扫描定时器有对应的清理逻辑', () => {
    expect(src).toContain('clearInterval(this.scanInterval)');
  });
});

describe('悬空 Promise 契约', () => {
  it('关键交互组件已为 fire-and-forget 链补 catch', () => {
    const ui = read('src/components/Bar/TitleBar.tsx');
    expect(ui).toContain('logService.error("未处理的异步操作失败"');
  });

  it('已带降级的 catch 链不被重复包裹（VersionChecker 启动放行链完整）', () => {
    const ui = read('src/components/Common/VersionChecker.tsx');
    expect(ui).toMatch(/onNoUpdate\?\.\('current'\)/);
    expect(ui).not.toMatch(/未处理的异步操作失败[\s\S]{0,200}onNoUpdate\?\.\('current'\)/);
  });
});
