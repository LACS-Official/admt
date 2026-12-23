import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf-8');

describe('侧栏与内容区交界的圆角过渡', () => {
  it('内容区左上/左下圆角使用显示设置的圆角变量，外壳底色统一由容器提供', () => {
    const main = read('src/components/MainContent/MainContent.tsx');
    const contentBlock = main.match(/^ {2}content: \{[\s\S]*?\n {2}\},/m)?.[0] ?? '';
    expect(contentBlock).toContain('borderTopLeftRadius: "var(--admt-radius-card)"');
    expect(contentBlock).toContain('borderBottomLeftRadius: "var(--admt-radius-card)"');
    expect(contentBlock).toContain('overflow: "hidden"');

    const containerBlock = main.match(/^ {2}container: \{[\s\S]*?\n {2}\},/m)?.[0] ?? '';
    expect(containerBlock).toContain('backgroundColor: "var(--colorNeutralBackground2)"');

    const sidebarBlock = main.match(/^ {2}sidebar: \{[\s\S]*?\n {2}\},/m)?.[0] ?? '';
    expect(sidebarBlock).toContain('backgroundColor: "transparent"');
    // 直角边框会破坏圆角过渡，分隔线改由内容区左侧内阴影绘制
    expect(sidebarBlock).not.toContain('borderRight');
  });

  it('材质模式下玻璃底色落在主容器上，圆角缺口与侧栏同色', () => {
    const css = read('src/styles/global.css');
    expect(css).toContain('html[data-admt-material="blur"] .admt-main-shell');
    expect(css).toContain('html[data-admt-material="acrylic"] .admt-main-shell');
    expect(css).not.toContain('html[data-admt-material="blur"] .admt-sidebar');
    expect(css).not.toContain('html[data-admt-material="acrylic"] .admt-sidebar');
  });

  it('圆角半径随显示设置的圆角风格档位实时变化', () => {
    const src = read('src/main.tsx');
    expect(src).toContain('root.style.setProperty("--admt-radius-card", radius.card)');
    expect(src).toMatch(/small:\s*\{\s*card: "8px"/);
    expect(src).toMatch(/medium:\s*\{\s*card: "14px"/);
    expect(src).toMatch(/large:\s*\{\s*card: "24px"/);
  });
});
