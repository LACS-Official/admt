import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf-8');

describe('设备概览页布局与材质可读性', () => {
  it('概览卡片标签栏紧贴标签，不随父级拉伸占满整行', () => {
    const src = read('src/components/DeviceInfo/DeviceOverviewCard.tsx');
    const block = src.match(/^ {2}headerTabList: \{[\s\S]*?\n {2}\},/m)?.[0] ?? '';
    expect(block).toContain('flex: "0 0 auto"');
    expect(block).toContain('alignSelf: "flex-start"');
    expect(block).not.toContain('flex: "1 1 auto"');
  });

  it('自动刷新的状态文字与刷新按钮宽度固定，转圈不撑大胶囊也不引发布局抖动', () => {
    const src = read('src/components/DeviceInfo/DeviceOverviewCard.tsx');
    const textBlock = src.match(/^ {2}lastUpdatedText: \{[\s\S]*?\n {2}\},/m)?.[0] ?? '';
    expect(textBlock).toContain('minWidth: "104px"');
    expect(textBlock).toContain('textAlign: "right"');
    expect(textBlock).toContain('fontVariantNumeric: "tabular-nums"');

    const btnBlock = src.match(/^ {2}refreshIconButton: \{[\s\S]*?\n {2}\},/m)?.[0] ?? '';
    expect(btnBlock).toContain('width: "28px"');
    expect(btnBlock).toContain('padding: "0"');
    expect(btnBlock).toContain('justifyContent: "center"');

    // 刷新按钮里的转圈与 16px 图标同档，避免 20px 的 tiny 撑破 26px 高的胶囊
    expect(src).not.toContain('size="tiny"');
    expect(src).toContain('size="extra-tiny"');
  });

  it('信息格子带稳定类名，材质模式下用固定透明度底色与卡片区分', () => {
    const item = read('src/components/DeviceInfo/DeviceInfoItem.tsx');
    expect(item).toContain('mergeClasses(styles.infoItem, "admt-info-item")');
    const overview = read('src/components/DeviceInfo/DeviceOverviewCard.tsx');
    expect(overview.match(/admt-info-item/g)?.length).toBe(2);

    const css = read('src/styles/global.css');
    expect(css).toContain('html[data-admt-material="blur"] .admt-info-item');
    expect(css).toContain('html[data-admt-material="acrylic"] .admt-info-item');
    expect(css).toContain('background-color: rgba(255, 255, 255, 0.5) !important;');
    expect(css).toContain('background-color: rgba(0, 0, 0, 0.18) !important;');
  });
});
