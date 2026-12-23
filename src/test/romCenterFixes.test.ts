import { describe, expect, it, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { testRomMirrorLatency } from '../services/xiaomiRomService';

vi.mock('@tauri-apps/plugin-http', () => ({
  fetch: vi.fn(),
}));

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf-8');
const mockedFetch = vi.mocked(tauriFetch);

describe('ROM 中心：识别机型自动拉取与服务商测速', () => {
  beforeEach(() => {
    mockedFetch.mockReset();
  });

  it('识别当前机型后自动按识别条件获取 ROM 列表，不再依赖手动点击获取', () => {
    const card = read('src/components/FlashZone/RomDownloadCenterCard.tsx');
    expect(card).toContain('handleSearchXiaomi');
    expect(card).toContain('void handleSearchXiaomi(false, {');
    expect(card).toContain('codename: code');
    expect(card).toContain('region,');
    expect(card).toContain('versionFilter: "",');
    expect(card).toContain('branch,');
    expect(card).toContain('methodFilter: "all",');
    // 获取 ROM 支持外部传入识别结果，避免依赖异步 setState 的旧值
    expect(card).toContain('const targetCodename = (override?.codename ?? codename).trim();');
    expect(card).toContain('codename: targetCodename,');
    // 其他品牌识别后清理旧关键词/版本过滤，直接展示对应机型列表
    expect(card).toContain('setOtherVersionFilter("");');
    expect(card).toContain('setListSearchQuery("");');
  });

  it('详情弹窗支持一键并发测试全部服务商线路的连通性与延迟', () => {
    const card = read('src/components/FlashZone/RomDownloadCenterCard.tsx');
    expect(card).toContain('handleTestMirrors');
    expect(card).toContain('testRomMirrorLatency(m.url)');
    expect(card).toContain('Promise.all(');
    expect(card).toContain('一键测速');
    expect(card).toContain('测速中');
    expect(card).toContain('不可用');
    expect(card).toContain('fastestMirror');
    expect(card).toContain('ms{isFastest ? " · 最快" : ""}');
    // 关闭/切换弹窗时重置测速状态，旧请求结果不再写回
    expect(card).toContain('resetMirrorProbe');
    expect(card).toContain('mirrorTestRunRef.current += 1;');
    expect(card).toContain('handleCloseDetailModal');

    const service = read('src/services/xiaomiRomService.ts');
    expect(service).toContain('export async function testRomMirrorLatency');
    expect(service).toContain('Range: "bytes=0-0"');
    expect(service).toContain('controller.abort()');
    expect(service).toContain('连接超时');
  });

  it('测速只请求首字节并返回响应耗时，成功后立即中断包体传输', async () => {
    const cancel = vi.fn().mockResolvedValue(undefined);
    mockedFetch.mockResolvedValue({
      status: 206,
      body: { cancel },
    } as any);

    const result = await testRomMirrorLatency('https://bigota.d.miui.com/example.zip');

    expect(result.ok).toBe(true);
    expect(result.latencyMs).not.toBeNull();
    expect(result.latencyMs!).toBeGreaterThanOrEqual(1);
    expect(mockedFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockedFetch.mock.calls[0];
    expect(url).toBe('https://bigota.d.miui.com/example.zip');
    expect((init as any).method).toBe('GET');
    expect((init as any).headers.Range).toBe('bytes=0-0');
    expect(cancel).toHaveBeenCalled();
  });

  it('服务商返回错误状态码判定为不可用，网络异常与超时给出原因', async () => {
    mockedFetch.mockResolvedValueOnce({ status: 403, body: null } as any);
    const forbidden = await testRomMirrorLatency('https://hlota.d.miui.com/example.zip');
    expect(forbidden.ok).toBe(false);
    expect(forbidden.latencyMs).toBeNull();
    expect(forbidden.error).toContain('HTTP 403');

    mockedFetch.mockRejectedValueOnce(new Error('connection refused'));
    const failed = await testRomMirrorLatency('https://example.com/rom.zip');
    expect(failed.ok).toBe(false);
    expect(failed.error).toContain('connection refused');

    mockedFetch.mockImplementationOnce(() => new Promise(() => undefined));
    const timedOut = await testRomMirrorLatency('https://slow.example.com/rom.zip', 20);
    expect(timedOut.ok).toBe(false);
    expect(timedOut.error).toContain('超时');

    const invalid = await testRomMirrorLatency('not-a-url');
    expect(invalid.ok).toBe(false);
  });
});
