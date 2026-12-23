import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = process.cwd();
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf-8");

describe("全局右键菜单与对话文本选择", () => {
  const menu = read("src/components/Common/AppContextMenu.tsx");
  const main = read("src/main.tsx");
  const panel = read("src/components/Console/AIChatPanel.tsx");
  const appList = read("src/components/AdbTools/AppManagerPanel.tsx");
  const fileList = read("src/components/AdbTools/FileManagerPanel.tsx");

  it("全局菜单监听 contextmenu、阻止原生菜单并按上下文生成操作", () => {
    expect(menu).toMatch(/addEventListener\("contextmenu"/);
    expect(menu).toMatch(/event\.preventDefault\(\)/);
    expect(menu).toMatch(/getSelection\(\)\?\.toString\(\)/);
    expect(menu).toMatch(/navigator\.clipboard\.writeText/);
    expect(menu).toMatch(/data-app-context-menu/);
  });

  it("菜单挂载在全局主题容器内，覆盖所有窗口", () => {
    expect(main).toMatch(/import AppContextMenu from "\.\/components\/Common\/AppContextMenu"/);
    expect(main).toMatch(/<AppContextMenu \/>/);
  });

  it("对话消息内容恢复文本选择，输入框同样可选", () => {
    expect(panel).toMatch(/messageContent:[\s\S]{0,400}userSelect: "text"/);
    expect(panel).toMatch(/input:[\s\S]{0,400}userSelect: "text"/);
  });

  it("业务面板右键入口标记避让，避免与全局菜单重叠", () => {
    expect(appList).toMatch(/data-app-context-menu="true"/);
    expect(fileList).toMatch(/data-app-context-menu="true"/);
  });
});
