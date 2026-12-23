import { describe, expect, it } from "vitest";
import {
  clampSidebarWidth,
  DEFAULT_SIDEBAR_WIDTH,
  extractDominantColorFromPixels,
  FONT_SCALE_PRESETS,
  hexToRgb,
  isTimeInNightWindow,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  parseTimeToMinutes,
  rgbToHex,
} from "../utils/appearanceUtils";

function makePixels(colors: Array<[number, number, number, number?]>, repeat = 1): Uint8ClampedArray {
  const out = new Uint8ClampedArray(colors.length * repeat * 4);
  let offset = 0;
  for (let r = 0; r < repeat; r += 1) {
    for (const color of colors) {
      out[offset] = color[0];
      out[offset + 1] = color[1];
      out[offset + 2] = color[2];
      out[offset + 3] = color[3] ?? 255;
      offset += 4;
    }
  }
  return out;
}

describe("appearanceUtils 时间与数值约束", () => {
  it("parseTimeToMinutes 解析合法时间并拒绝非法输入", () => {
    expect(parseTimeToMinutes("22:00")).toBe(22 * 60);
    expect(parseTimeToMinutes("7:05")).toBe(7 * 60 + 5);
    expect(parseTimeToMinutes("24:00")).toBeNull();
    expect(parseTimeToMinutes("12:60")).toBeNull();
    expect(parseTimeToMinutes("abc")).toBeNull();
    expect(parseTimeToMinutes("")).toBeNull();
  });

  it("isTimeInNightWindow 支持当天区间且结束时间不含在内", () => {
    expect(isTimeInNightWindow(13 * 60, "12:00", "14:00")).toBe(true);
    expect(isTimeInNightWindow(12 * 60, "12:00", "14:00")).toBe(true);
    expect(isTimeInNightWindow(14 * 60, "12:00", "14:00")).toBe(false);
    expect(isTimeInNightWindow(11 * 60 + 59, "12:00", "14:00")).toBe(false);
  });

  it("isTimeInNightWindow 支持跨午夜区间", () => {
    expect(isTimeInNightWindow(23 * 60 + 30, "22:00", "07:00")).toBe(true);
    expect(isTimeInNightWindow(2 * 60, "22:00", "07:00")).toBe(true);
    expect(isTimeInNightWindow(7 * 60, "22:00", "07:00")).toBe(false);
    expect(isTimeInNightWindow(12 * 60, "22:00", "07:00")).toBe(false);
    expect(isTimeInNightWindow(0, "22:00", "07:00")).toBe(true);
  });

  it("起止时间相同或非法时视为未开启", () => {
    expect(isTimeInNightWindow(23 * 60, "22:00", "22:00")).toBe(false);
    expect(isTimeInNightWindow(23 * 60, "bad", "07:00")).toBe(false);
  });

  it("clampSidebarWidth 约束在允许范围并处理非法值", () => {
    expect(clampSidebarWidth(200)).toBe(200);
    expect(clampSidebarWidth(10)).toBe(MIN_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(999)).toBe(MAX_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(Number.NaN)).toBe(DEFAULT_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(199.6)).toBe(200);
  });

  it("字号缩放档位覆盖小/标准/大且标准为 100%", () => {
    expect(FONT_SCALE_PRESETS.small).toBeLessThan(1);
    expect(FONT_SCALE_PRESETS.standard).toBe(1);
    expect(FONT_SCALE_PRESETS.large).toBeGreaterThan(1);
    expect(FONT_SCALE_PRESETS.large).toBeLessThanOrEqual(1.2);
  });

  it("rgbToHex / hexToRgb 往返转换并截断越界分量", () => {
    expect(rgbToHex(0, 113, 227)).toBe("#0071e3");
    expect(rgbToHex(300, -5, 16)).toBe("#ff0010");
    expect(hexToRgb("#0071e3")).toEqual({ r: 0, g: 113, b: 227 });
    expect(hexToRgb("#abc")).toEqual({ r: 170, g: 187, b: 204 });
    expect(hexToRgb("not-a-color")).toBeNull();
  });
});

describe("appearanceUtils 壁纸主色提取", () => {
  it("从以蓝色为主的图片中提取蓝色系强调色", () => {
    const pixels = makePixels(
      [
        [20, 90, 200],
        [24, 96, 210],
        [250, 250, 250],
        [16, 16, 16],
        [22, 92, 205],
      ],
      40,
    );
    const color = extractDominantColorFromPixels(pixels);
    expect(color).toMatch(/^#[0-9a-f]{6}$/);
    const rgb = hexToRgb(color!);
    expect(rgb).not.toBeNull();
    expect(rgb!.b).toBeGreaterThan(rgb!.r);
    expect(rgb!.b).toBeGreaterThan(rgb!.g);
  });

  it("忽略近黑、近白与低饱和像素，纯灰图返回 null", () => {
    const pixels = makePixels([
      [0, 0, 0],
      [255, 255, 255],
      [128, 128, 128],
      [240, 240, 240],
      [30, 30, 30],
    ]);
    expect(extractDominantColorFromPixels(pixels)).toBeNull();
  });

  it("忽略透明像素，数据为空时安全返回 null", () => {
    const transparent = makePixels([[220, 40, 40, 0]], 50);
    expect(extractDominantColorFromPixels(transparent)).toBeNull();
    expect(extractDominantColorFromPixels(new Uint8ClampedArray(0))).toBeNull();
  });

  it("提取结果满足强调色饱和度与亮度约束", () => {
    const pixels = makePixels([[180, 160, 140]], 30); // 低饱和暖灰
    const color = extractDominantColorFromPixels(pixels);
    expect(color).not.toBeNull();
    const rgb = hexToRgb(color!)!;
    const max = Math.max(rgb.r, rgb.g, rgb.b);
    const min = Math.min(rgb.r, rgb.g, rgb.b);
    const lightness = (max + min) / 2;
    expect(lightness).toBeGreaterThanOrEqual(80);
    expect(lightness).toBeLessThanOrEqual(170);
  });
});
