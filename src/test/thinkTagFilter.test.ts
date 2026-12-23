import { describe, expect, it } from "vitest";
import { createThinkTagFilter } from "../utils/thinkTagFilter";

const OPEN = String.fromCharCode(60) + "think" + String.fromCharCode(62);
const CLOSE = String.fromCharCode(60) + "/think" + String.fromCharCode(62);

describe("思考标签流式分离", () => {
  it("将思考标签内容分流到思考流，标签外作为正文", () => {
    let content = "";
    let think = "";
    const filter = createThinkTagFilter((t) => (content += t), (t) => (think += t));
    filter.push(OPEN + "先想想..." + CLOSE + "最终回答");
    filter.flush();
    expect(think).toBe("先想想...");
    expect(content).toBe("最终回答");
  });

  it("标签与内容被任意切分时仍能正确恢复", () => {
    let content = "";
    let think = "";
    const filter = createThinkTagFilter((t) => (content += t), (t) => (think += t));
    for (const ch of ["<thi", "nk>分析", "一下</thi", "nk>答", "案"]) {
      filter.push(ch);
    }
    filter.flush();
    expect(think).toBe("分析一下");
    expect(content).toBe("答案");
  });

  it("无思考标签时正文原样输出且不丢字符", () => {
    let content = "";
    let think = "";
    const filter = createThinkTagFilter((t) => (content += t), (t) => (think += t));
    filter.push("普通回复 < 3 且 ");
    filter.push("没有标签");
    filter.flush();
    expect(think).toBe("");
    expect(content).toBe("普通回复 < 3 且 没有标签");
  });

  it("支持多段思考标签交替出现", () => {
    let content = "";
    let think = "";
    const filter = createThinkTagFilter((t) => (content += t), (t) => (think += t));
    filter.push(OPEN + "第一段思考" + CLOSE + "回答中间" + OPEN + "第二段思考" + CLOSE + "结束");
    filter.flush();
    expect(think).toBe("第一段思考第二段思考");
    expect(content).toBe("回答中间结束");
  });
});
