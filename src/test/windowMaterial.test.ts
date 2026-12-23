import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf-8');

describe('窗口材质（毛玻璃 / 亚克力）', () => {
  it('主窗口外壳具有材质样式钩子，且外壳/标题栏/状态栏/侧栏可透明', () => {
    expect(read('src/App.tsx')).toContain('admt-app-shell');
    const main = read('src/components/MainContent/MainContent.tsx');
    expect(main).toContain('admt-main-shell');
    expect(main).toContain('admt-sidebar');
    expect(main).toContain('admt-content');
    expect(read('src/components/Bar/TitleBar.tsx')).toContain('admt-titlebar');
    expect(read('src/components/Bar/StatusBar.tsx')).toContain('admt-statusbar');
  });

  it('材质样式让外壳透明并按毛玻璃/亚克力区分表面透明度', () => {
    const css = read('src/styles/global.css');
    expect(css).toContain('html[data-admt-material="blur"] .admt-app-shell');
    expect(css).toContain('html[data-admt-material="blur"] .fui-FluentProvider');
    expect(css).toContain('html[data-admt-material="acrylic"] .admt-app-shell');
    expect(css).toContain('html[data-admt-material="blur"] .admt-titlebar');
    expect(css).toContain('html[data-admt-material="acrylic"][data-admt-dark="true"] .fui-FluentProvider');
    expect(css).toContain('--admt-glass-chrome');
    // FluentProvider 自身的默认底色会与外壳玻璃层叠加成近乎不透明，必须让出背景让系统模糊透出
    const providerBlock = css.match(/html\[data-admt-material="blur"\] \.fui-FluentProvider,\r?\nhtml\[data-admt-material="acrylic"\] \.fui-FluentProvider \{[\s\S]*?background-color: transparent !important;[\s\S]*?\n\}/)?.[0] ?? '';
    expect(providerBlock).toContain('background-color: transparent !important;');
  });

  it('侧栏玻璃遮罩足够薄，且设备卡片不再叠加 backdrop-filter 造成亮色块', () => {
    const css = read('src/styles/global.css');
    // 毛玻璃更清透、亚克力略浓；都是薄遮罩，避免盖住系统实时模糊
    expect(css).toContain('--admt-glass-chrome: rgba(255, 255, 255, 0.3);');
    expect(css).toContain('--admt-glass-chrome: rgba(255, 255, 255, 0.42);');
    expect(css).toContain('--admt-glass-chrome: rgba(26, 26, 29, 0.34);');
    expect(css).toContain('--admt-glass-chrome: rgba(24, 24, 27, 0.46);');
    // 卡片若再带 backdrop-filter，会把半透明侧栏底色重复绘制成更亮的圆角色块
    const main = read('src/components/MainContent/MainContent.tsx');
    const deviceInfoBlock = main.match(/deviceInfo:\s*\{[\s\S]*?\n {2}\},/)?.[0] ?? '';
    expect(deviceInfoBlock).not.toContain('backdropFilter');
  });

  it('侧栏设备图区域不再画独立底色块，与侧栏背景融为一体', () => {
    const main = read('src/components/MainContent/MainContent.tsx');
    const iconBlock = main.match(/^ {2}deviceIconSection: \{[\s\S]*?\n {2}\},/m)?.[0] ?? '';
    expect(iconBlock).toContain('backgroundColor: "transparent"');
    expect(iconBlock).not.toContain('var(--colorNeutralBackground2)');
  });

  it('壁纸/材质模式下弹窗与浮层保持实色表面，不随半透明令牌变透', () => {
    const css = read('src/styles/global.css');
    expect(css).toContain('html[data-admt-translucent="true"] .fui-DialogSurface');
    expect(css).toContain('html[data-admt-translucent="true"] [role="dialog"]');
    expect(css).toContain('html[data-admt-translucent="true"] .fui-PopoverSurface');
    expect(css).toContain('html[data-admt-translucent="true"] .fui-MenuPopover');
    // 亮色实色表面
    expect(css).toContain('--colorNeutralBackground1: #ffffff !important;');
    // 暗色实色表面（与 webDarkTheme 的 Background1 一致）
    expect(css).toContain('html[data-admt-translucent="true"][data-admt-dark="true"] .fui-DialogSurface');
    expect(css).toContain('--colorNeutralBackground1: #292929 !important;');
  });

  it('主窗口与所有独立子窗口统一应用原生材质与透明令牌', () => {
    const src = read('src/main.tsx');
    expect(src).toContain('const effectiveMaterial = windowMaterial;');
    expect(src).toContain('root.setAttribute("data-admt-material", effectiveMaterial)');
    expect(src).toContain('invoke("set_window_material", { material: windowMaterial, dark: isDarkMode })');
    expect(src).not.toContain('isMainWindow');
    expect(src).not.toContain('if (!isMainWindow) return;');
  });

  it('子窗口创建时启用透明窗口，并与主窗口共用玻璃外壳/标题栏/结构面板样式钩子', () => {
    expect(read('src/services/windowManagerService.ts')).toContain('transparent: true');
    expect(read('src-tauri/src/commands/companion.rs')).toContain('.transparent(true)');
    const css = read('src/styles/global.css');
    expect(css).toContain('html[data-admt-material="blur"] .admt-window-shell');
    expect(css).toContain('html[data-admt-material="acrylic"] .admt-window-shell');
    expect(css).toContain('html[data-admt-material="blur"] .admt-window-titlebar');
    expect(css).toContain('html[data-admt-material="acrylic"] .admt-window-flat');
    for (const file of [
      'src/components/Console/CommandLineWindow.tsx',
      'src/components/Console/LogsWindow.tsx',
      'src/components/Console/AIChatWindow.tsx',
      'src/components/Settings/SettingsWindow.tsx',
      'src/components/MainContent/DeviceSelectionWindow.tsx',
      'src/components/Companion/CompanionWindow.tsx',
    ]) {
      expect(read(file)).toContain('admt-window-shell');
    }
    expect(read('src/components/Console/ConsoleTitleBar.tsx')).toContain('admt-window-titlebar');
    expect(read('src/components/Settings/SettingsPanel.tsx')).toContain('admt-window-flat');
    expect(read('src/components/Others/CommandExecutePanel.tsx')).toContain('admt-window-flat');
    expect(read('src/components/Others/LogsPanel.tsx')).toContain('admt-window-flat');
    expect(read('src/components/Console/AIChatPanel.tsx')).toContain('admt-window-flat');
  });

  it('Windows 11 毛玻璃不再使用近乎实色的云母，改用 DWM 亚克力背景获得实时模糊；Win10 回退低浓度 Blur', () => {
    const rust = read('src-tauri/src/commands/app.rs');
    expect(rust).toContain('fn is_windows_11()');
    expect(rust).toContain('EffectsBuilder::new().effect(Effect::Acrylic).build()');
    expect(rust).toContain('Effect::Blur');
    expect(rust).not.toContain('Effect::MicaDark');
    expect(rust).not.toContain('Effect::MicaLight');
    expect(rust).toContain('set_window_material');
  });
});
