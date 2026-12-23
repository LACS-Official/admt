import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf-8');

const LOCALES = ['zh-CN', 'zh-TW', 'en-US'];
const localeJson = (locale: string) =>
  JSON.parse(read(`src/i18n/locales/${locale}.json`)) as Record<string, any>;

const SOURCE_FILES = [
  'src/components/Common/AppTour.tsx',
  'src/components/MainContent/MainContent.tsx',
  'src/components/Home/HomePage.tsx',
  'src/components/Bar/StatusBar.tsx',
  'src/components/Bar/TitleBar.tsx',
  'src/components/AdbTools/AdbZonePanel.tsx',
  'src/components/FlashZone/FlashZonePanel.tsx',
  'src/components/Root/RootPanel.tsx',
  'src/components/OnlineResources/OnlineZonePanel.tsx',
];

describe('新手引导内容与界面锚点同步', () => {
  const tourSource = read('src/components/Common/AppTour.tsx');
  const allSource = SOURCE_FILES.map(read).join('\n');

  it('引导步骤引用的锚点都存在于对应界面源码中', () => {
    const anchors = Array.from(tourSource.matchAll(/element:\s*'(#[a-z0-9-]+)'/gi), (m) => m[1]);
    expect(anchors.length).toBeGreaterThan(15);
    for (const anchor of anchors) {
      if (anchor.startsWith('#tour-tab-')) {
        // 侧栏标签 id 由 `tour-tab-${tab.id}` 动态生成
        expect(allSource).toContain('id={`tour-tab-${tab.id}`}');
        expect(allSource).toContain(`id: "${anchor.replace('#tour-tab-', '')}" as AppView`);
        continue;
      }
      const rawId = anchor.slice(1);
      expect(allSource, `缺少引导锚点 ${anchor}`).toContain(`id="${rawId}"`);
    }
  });

  it('主页页签切换事件与侧栏折叠/状态栏等新增锚点已接线', () => {
    expect(read('src/components/Home/HomePage.tsx')).toContain('HOME_TAB_EVENT');
    expect(read('src/components/Common/AppTour.tsx')).toContain('requestHomeTab');
    expect(read('src/components/MainContent/MainContent.tsx')).toContain('id="tour-sidebar-collapse"');
    expect(read('src/components/Bar/StatusBar.tsx')).toContain('id="tour-status-bar"');
  });

  it('三语 tour 文案 key 完全一致且覆盖 AppTour 使用的全部 key', () => {
    const usedKeys = Array.from(tourSource.matchAll(/t\('tour\.([a-z0-9_]+)'/g), (m) => m[1]);
    expect(usedKeys.length).toBeGreaterThan(25);
    // 精简模式过滤列表中出现的锚点不直接取文案，无需断言
    const tours = LOCALES.map((locale) => localeJson(locale).tour as Record<string, string>);
    const baseKeys = Object.keys(tours[0]).sort();
    for (let i = 1; i < tours.length; i++) {
      expect(Object.keys(tours[i]).sort()).toEqual(baseKeys);
    }
    for (const key of usedKeys) {
      for (const locale of LOCALES) {
        const value = localeJson(locale).tour?.[key];
        expect(typeof value, `${locale} 缺少 tour.${key}`).toBe('string');
        expect(value.length, `${locale} tour.${key} 文案为空`).toBeGreaterThan(0);
      }
    }
  });

  it('引导文案反映了独立窗口、主页页签与设置分组等新界面结构', () => {
    const zh = localeJson('zh-CN').tour as Record<string, string>;
    expect(zh.tab_settings_desc).toContain('独立窗口');
    expect(zh.tab_settings_desc).toContain('通用');
    expect(zh.tab_settings_desc).toContain('搜索');
    expect(zh.ai_button_desc).toContain('独立窗口');
    expect(zh.command_line_desc).toContain('独立窗口');
    expect(zh.home_tabs_desc).toContain('设备概览');
    expect(zh.home_tabs_desc).toContain('实时监控');
    expect(zh.sidebar_collapse_desc).toContain('侧栏布局');
    expect(zh.online_tabs_desc).toContain('ROM 中心');
    expect(zh.flash_tabs_desc).toContain('救砖向导');
    expect(zh.root_tabs_desc).toContain('授权管理');
  });
});
