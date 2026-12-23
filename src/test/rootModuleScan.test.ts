import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf-8');

describe('LSPosed 模块扫描判定', () => {
  it('通过 unzip -l 列表 + grep 精确匹配 assets/xposed_init，不再把 pattern 直接传给 unzip', () => {
    const svc = read('src/services/rootModuleService.ts');
    // 旧写法在部分设备的 busybox/toybox unzip 上无匹配也返回 0，会把所有第三方 App 误判为模块
    expect(svc).not.toMatch(/unzip\s+-l\s+"\$\{c\.apkPath\}"\s+assets\/xposed_init/);
    expect(svc).toContain('unzip -l "${c.apkPath}" 2>/dev/null | grep -qE');
    expect(svc).toContain('assets/xposed_init$');
  });

  it('扫描结果保留 lsposed 类型与包名以便启用/卸载', () => {
    const svc = read('src/services/rootModuleService.ts');
    expect(svc).toContain('type: "lsposed"');
    expect(svc).toContain('packageName: item.packageName');
  });
});
