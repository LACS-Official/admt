import { describe, expect, it } from "vitest";
import { extractArtifactPathsFromMessages } from "../utils/chatArtifacts";

describe("AI 对话产物路径解析", () => {
  it("从工具返回对象中提取 Windows 产物路径并去重", () => {
    const paths = extractArtifactPathsFromMessages([
      {
        role: "assistant",
        content: "",
        toolResult: undefined,
      },
      {
        role: "tool",
        content: JSON.stringify({ imagePath: "C:\\Users\\Administrator\\Downloads\\ADMT-IMG\\boot.img", size: 10 }),
        toolResult: {
          imagePath: "C:\\Users\\Administrator\\Downloads\\ADMT-IMG\\boot.img",
          outputPath: "C:\\Users\\Administrator\\Documents\\ADMT\\output\\chip_script.bat",
          note: "已保存 C:\\Users\\Administrator\\Downloads\\ADMT-IMG\\boot.img",
        },
      },
    ]);
    expect(paths).toEqual([
      "C:\\Users\\Administrator\\Downloads\\ADMT-IMG\\boot.img",
      "C:\\Users\\Administrator\\Documents\\ADMT\\output\\chip_script.bat",
    ]);
  });

  it("从工具消息 content（双反斜杠转义 JSON）中提取产物路径", () => {
    const paths = extractArtifactPathsFromMessages([
      {
        role: "tool",
        content: JSON.stringify({
          path: "C:\\Users\\Administrator\\Downloads\\chrome_20261221.png",
          message: "截图成功",
        }),
      },
    ]);
    expect(paths).toContain("C:\\Users\\Administrator\\Downloads\\chrome_20261221.png");
  });

  it("提取 POSIX 路径并过滤 node_modules 与可执行文件", () => {
    const paths = extractArtifactPathsFromMessages([
      {
        role: "assistant",
        content:
          "已生成 /tmp/out/report.md 与 /home/u/node_modules/pkg/ignored.md，工具 /usr/bin/adb.exe 不算产物",
      },
    ]);
    expect(paths).toEqual(["/tmp/out/report.md"]);
  });

  it("用户消息不作为产物来源", () => {
    const paths = extractArtifactPathsFromMessages([
      { role: "user", content: "C:\\Users\\Administrator\\Downloads\\old\\legacy.img" },
    ]);
    expect(paths).toEqual([]);
  });
});
