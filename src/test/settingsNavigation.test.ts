import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SETTINGS_NAV_GROUPS,
  SETTINGS_PAGES,
  SETTINGS_SEARCH_ENTRIES,
  matchesSettingsQuery,
  normalizeSettingsView,
} from '../components/Settings/settingsNavigation';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf-8');

const PANEL_FILES = [
  'src/components/Settings/OtherSettingsPanel.tsx',
  'src/components/Settings/DisplaySettingsPanel.tsx',
  'src/components/Settings/DeviceSettingsPanel.tsx',
  'src/components/Settings/AISettingsPanel.tsx',
  'src/components/Settings/PrivacyManagementPanel.tsx',
  'src/components/Settings/DataBackupPanel.tsx',
  'src/components/Settings/AboutPanel.tsx',
];

const panelSources = () => PANEL_FILES.map(read).join('\n');

describe('设置页详细分类目录', () => {
  it('每个页面的分区都在对应面板中渲染了锚点', () => {
    const source = panelSources();
    const sectionIds = SETTINGS_PAGES.flatMap((page) => page.sections.map((s) => s.id));
    expect(sectionIds.length).toBeGreaterThan(20);
    for (const id of sectionIds) {
      expect(source, `缺少 data-settings-section="${id}"`).toContain(`data-settings-section="${id}"`);
    }
  });

  it('所有可搜索设置项都有独立的 DOM 锚点且归属有效的页面/分区', () => {
    const source = panelSources();
    for (const entry of SETTINGS_SEARCH_ENTRIES) {
      expect(source, `缺少 data-setting-id="${entry.id}"`).toContain(`data-setting-id="${entry.id}"`);
      const page = SETTINGS_PAGES.find((p) => p.id === entry.page);
      expect(page, `search entry ${entry.id} 指向无效页面 ${entry.page}`).toBeTruthy();
      expect(page!.sections.some((s) => s.id === entry.sectionId)).toBe(true);
    }
  });

  it('分组、页面与搜索项的文案 key 在三种语言中均存在', () => {
    const labelKeys = Array.from(
      new Set(
        [
          ...SETTINGS_NAV_GROUPS.map((g) => g.labelKey),
          ...SETTINGS_PAGES.flatMap((p) => [p.labelKey, ...p.sections.map((s) => s.labelKey)]),
          ...SETTINGS_SEARCH_ENTRIES.map((e) => e.labelKey),
        ]
      )
    );
    for (const locale of ['zh-CN', 'zh-TW', 'en-US']) {
      const json = JSON.parse(read(`src/i18n/locales/${locale}.json`)) as Record<string, unknown>;
      for (const key of labelKeys) {
        let cursor: unknown = json;
        for (const part of key.split('.')) {
          cursor = typeof cursor === 'object' && cursor !== null ? (cursor as Record<string, unknown>)[part] : undefined;
        }
        expect(cursor, `${locale} 缺少 ${key}`).toBeTypeOf('string');
      }
    }
  });

  it('兼容旧页签映射并将非法值回退到关于页', () => {
    expect(normalizeSettingsView('privacy')).toBe('data-security');
    expect(normalizeSettingsView('data-backup')).toBe('data-security');
    expect(normalizeSettingsView('display-settings')).toBe('display-settings');
    expect(normalizeSettingsView('not-exist')).toBe('about');
    expect(normalizeSettingsView(undefined)).toBe('about');
  });

  it('多关键词搜索按全部词命中', () => {
    expect(matchesSettingsQuery(['护眼模式', 'eye care'], '护眼')).toBe(true);
    expect(matchesSettingsQuery(['护眼模式', 'eye care'], 'eye')).toBe(true);
    expect(matchesSettingsQuery(['护眼模式', 'eye care'], '护眼 eye')).toBe(true);
    expect(matchesSettingsQuery(['护眼模式', 'eye care'], '护眼 webdav')).toBe(false);
  });
});

describe('设置搜索跳转与高亮', () => {
  it('设置面板搜索展示细粒度结果并支持跳转高亮', () => {
    const panel = read('src/components/Settings/SettingsPanel.tsx');
    expect(panel).toContain('SETTINGS_SEARCH_ENTRIES');
    expect(panel).toContain('handleSelectSearchEntry');
    expect(panel).toContain('settings.search_results');
    expect(panel).toContain('admt-setting-highlight');
    expect(panel).toContain('scrollIntoView');
    expect(panel).toContain('data-settings-section');
    expect(panel).toContain('data-setting-id');
  });

  it('设置面板为当前页渲染二级分区导航', () => {
    const panel = read('src/components/Settings/SettingsPanel.tsx');
    expect(panel).toContain('page.sections.map');
    expect(panel).toContain('handleSelectSection');
    expect(panel).toContain('aria-expanded');
  });

  it('全局样式包含设置高亮与滚动偏移规则', () => {
    const css = read('src/styles/global.css');
    expect(css).toContain('.admt-setting-highlight');
    expect(css).toContain('scroll-margin-top');
    expect(css).toContain('admt-setting-highlight-pulse');
  });

  it('设置选项统一使用「分组标题 + 圆角卡片 + 设置行」布局', () => {
    const source = panelSources();
    expect(source).toContain('admt-settings-section');
    expect(source).toContain('admt-settings-section-title');
    expect(source).toContain('admt-settings-card');
    expect(source).toContain('admt-settings-row-info');
    expect(source).toContain('admt-settings-row-control');
    const css = read('src/styles/global.css');
    expect(css).toContain('.admt-settings-section-title');
    expect(css).toContain('.admt-settings-card .admt-settings-row');
    expect(css).toContain('.admt-settings-card .admt-settings-row-desc');
  });
});
