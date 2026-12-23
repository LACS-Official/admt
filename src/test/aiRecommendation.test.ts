import { describe, expect, it } from "vitest";
import { DEFAULT_RECOMMENDED_TOPICS, generateRecommendedPlans } from "../services/aiRecommendationService";

const device = {
  brand: "Xiaomi",
  model: "Redmi K70",
  androidVersion: "14",
  connected: true,
};

describe("推荐对话方案生成", () => {
  it("无对话记录与偏好时输出默认 4 个方案", () => {
    const plans = generateRecommendedPlans({ conversations: [], preferences: { topicStats: {} } });
    expect(plans).toHaveLength(4);
    expect(plans.map((p) => p.topic)).toEqual(DEFAULT_RECOMMENDED_TOPICS);
    expect(plans.every((p) => p.reason === "常用方案")).toBe(true);
  });

  it("根据最近对话主题自动切换推荐方案", () => {
    const plans = generateRecommendedPlans({
      conversations: [
        {
          title: "给手机刷 Magisk 获取 root 权限",
          updatedAt: "2026-12-22T10:00:00.000Z",
          messages: [
            { role: "user", content: "我想给手机刷 Magisk 获取 root 权限，KernelSU 模块怎么装？" },
            { role: "assistant", content: "需要先解锁 BL，再提取 boot/init_boot 镜像修补。" },
          ],
        },
      ],
      preferences: { topicStats: {} },
    });

    expect(plans).toHaveLength(4);
    const rootPlan = plans.find((p) => p.topic === "root");
    expect(rootPlan).toBeTruthy();
    expect(rootPlan!.reason).toContain("最近对话");
    expect(rootPlan!.prompt).toContain("补充");
  });

  it("对话主题变化时推荐组合随之切换", () => {
    const rootPlans = generateRecommendedPlans({
      conversations: [
        {
          updatedAt: "2026-12-22T10:00:00.000Z",
          messages: [{ role: "user", content: "Magisk root 修补 boot 镜像失败怎么排查" }],
        },
      ],
    });
    const perfPlans = generateRecommendedPlans({
      conversations: [
        {
          updatedAt: "2026-12-22T10:00:00.000Z",
          messages: [{ role: "user", content: "手机最近发热严重而且耗电很快，电池温度也高" }],
        },
      ],
    });
    expect(rootPlans.map((p) => p.topic)).not.toEqual(perfPlans.map((p) => p.topic));
    expect(perfPlans.some((p) => p.topic === "perf")).toBe(true);
  });

  it("根据用户点击偏好加权推荐并展示偏好来源", () => {
    const plans = generateRecommendedPlans({
      conversations: [],
      preferences: { topicStats: { app: 8 } },
    });
    const appPlan = plans.find((p) => p.topic === "app");
    expect(appPlan).toBeTruthy();
    expect(appPlan!.reason).toContain("使用偏好");
  });

  it("把当前设备信息与最近关注关键词注入推荐提示词", () => {
    const plans = generateRecommendedPlans({
      conversations: [
        {
          updatedAt: "2026-12-22T10:00:00.000Z",
          messages: [{ role: "user", content: "手机发热严重" }],
        },
      ],
      device,
    });
    const perfPlan = plans.find((p) => p.topic === "perf");
    expect(perfPlan).toBeTruthy();
    expect(perfPlan!.prompt).toContain("Xiaomi Redmi K70");
    expect(perfPlan!.prompt).toContain("Android 14");
    expect(perfPlan!.prompt).toContain("补充");
  });
});
