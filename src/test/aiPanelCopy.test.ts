import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf-8");

describe("AI 助手窗口默认页文案与布局", () => {
  const panel = read("src/components/Console/AIChatPanel.tsx");
  const recommend = read("src/services/aiRecommendationService.ts");

  it("空状态与右侧栏使用精简文案", () => {
    expect(panel).toContain("可询问 Android 调试、刷机或快捷诊断。");
    expect(panel).toContain("<span>Token 消耗</span>");
    expect(panel).toContain("发送消息后显示");
    expect(panel).toContain("<span>对话产物 ({aiArtifacts.length})</span>");
    expect(panel).toContain("暂无产物");
    expect(panel).not.toContain("本对话 Token 消耗");
    expect(panel).not.toContain("本对话暂未生成产物");
    expect(panel).not.toContain("根据对话记录与使用偏好自动切换");
    expect(recommend).not.toContain("随对话记录与偏好自动切换");
  });

  it("默认推荐依据精简为「常用方案」", () => {
    expect(recommend).toContain('let reason = "常用方案";');
  });

  it("空状态紧凑布局，避免默认窗口下推荐卡片被底部裁切", () => {
    expect(panel).toContain('style={{ padding: "16px 8px", maxWidth: "660px", margin: "auto" }}');
    expect(panel).toContain('width: "56px", height: "56px"');
    expect(panel).toContain('gap: "10px"');
    expect(panel).not.toContain('style={{ padding: "32px 16px", maxWidth: "680px", margin: "auto" }}');
  });

  it("右侧边栏顶栏高度与主聊天顶栏一致，避免分隔线错位", () => {
    const sidebarBar = panel.match(/sidebarTabBar:\s*\{[\s\S]*?\n  \},/);
    const chatHeader = panel.match(/chatHeader:\s*\{[\s\S]*?\n  \},/);
    expect(sidebarBar?.[0]).toMatch(/height: "48px"/);
    expect(sidebarBar?.[0]).toMatch(/boxSizing: "border-box"/);
    expect(chatHeader?.[0]).toMatch(/height: "48px"/);
  });

  it("空会话顶部标题显示为 AI 玩机助手，不与「新建」按钮文案重复", () => {
    expect(panel).toContain('{messages.length === 0 ? "AI 玩机助手" : (currentConversation?.title || "AI 玩机助手")}');
  });
});
