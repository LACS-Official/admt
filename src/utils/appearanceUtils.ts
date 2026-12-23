// 显示设置相关纯函数与浏览器辅助：字号/字体映射、侧栏宽度约束、夜间时段判断、
// 壁纸压缩与主色提取。无副作用函数便于单元测试，DOM 相关函数在非浏览器环境安全拒绝。

export type FontScaleLevel = "small" | "standard" | "large";
export type UiFontKey = "system" | "yahei" | "sourcehan";
export type CodeFontKey = "cascadia" | "jetbrains" | "consolas";
export type WindowMaterial = "none" | "blur" | "acrylic";

export const FONT_SCALE_PRESETS: Record<FontScaleLevel, number> = {
  small: 0.9,
  standard: 1,
  large: 1.1,
};

export const UI_FONT_STACKS: Record<UiFontKey, string> = {
  system: '"Segoe UI", "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", sans-serif',
  yahei: '"Microsoft YaHei", "Microsoft YaHei UI", "PingFang SC", sans-serif',
  sourcehan: '"Source Han Sans SC", "Noto Sans CJK SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif',
};

export const CODE_FONT_STACKS: Record<CodeFontKey, string> = {
  cascadia: '"Cascadia Code", "Cascadia Mono", "Consolas", monospace',
  jetbrains: '"JetBrains Mono", "Cascadia Code", "Consolas", monospace',
  consolas: 'Consolas, "Courier New", monospace',
};

export const DEFAULT_SIDEBAR_WIDTH = 180;
export const MIN_SIDEBAR_WIDTH = 150;
export const MAX_SIDEBAR_WIDTH = 260;

export const DEFAULT_NIGHT_START = "22:00";
export const DEFAULT_NIGHT_END = "07:00";

export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_SIDEBAR_WIDTH;
  return Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, Math.round(width)));
}

/** 解析 "HH:mm" 为当天分钟数；非法输入返回 null */
export function parseTimeToMinutes(value: string): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** 判断 nowMinutes 是否落在 [start, end) 夜间时段内，支持跨午夜；start === end 视为未开启 */
export function isTimeInNightWindow(nowMinutes: number, start: string, end: string): boolean {
  const startMin = parseTimeToMinutes(start);
  const endMin = parseTimeToMinutes(end);
  if (startMin === null || endMin === null || startMin === endMin) return false;
  const current = ((Math.floor(nowMinutes) % 1440) + 1440) % 1440;
  if (startMin < endMin) {
    return current >= startMin && current < endMin;
  }
  return current >= startMin || current < endMin;
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toLowerCase();
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const match = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!match) return null;
  let raw = match[1];
  if (raw.length === 3) {
    raw = raw.split("").map((c) => c + c).join("");
  }
  return {
    r: parseInt(raw.slice(0, 2), 16),
    g: parseInt(raw.slice(2, 4), 16),
    b: parseInt(raw.slice(4, 6), 16),
  };
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h /= 6;
  }
  return [h * 360, s * 100, l * 100];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sat = s / 100;
  const light = l / 100;
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  let [r1, g1, b1] = [0, 0, 0];
  if (hh < 1) [r1, g1, b1] = [c, x, 0];
  else if (hh < 2) [r1, g1, b1] = [x, c, 0];
  else if (hh < 3) [r1, g1, b1] = [0, c, x];
  else if (hh < 4) [r1, g1, b1] = [0, x, c];
  else if (hh < 5) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  const m = light - c / 2;
  return [(r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255];
}

/**
 * 从 RGBA 像素数据中提取一个适合作为强调色的主色。
 * 忽略近黑/近白/低饱和像素，按「饱和度 × 明度 × 出现频次」加权分桶，
 * 再对选中桶的平均色做饱和度与亮度归一化，保证作为品牌色可读。
 */
export function extractDominantColorFromPixels(data: Uint8ClampedArray): string | null {
  if (!data || data.length < 4) return null;
  const totalPixels = Math.floor(data.length / 4);
  const step = Math.max(1, Math.floor(totalPixels / 6000));
  const buckets = new Map<string, { weight: number; count: number; r: number; g: number; b: number }>();

  for (let pixel = 0; pixel < totalPixels; pixel += step) {
    const i = pixel * 4;
    const a = data[i + 3];
    if (a < 128) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const brightness = (r + g + b) / 3;
    if (brightness < 36 || brightness > 232) continue;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const saturation = max === 0 ? 0 : (max - min) / max;
    if (saturation < 0.14) continue;

    const key = `${r >> 4},${g >> 4},${b >> 4}`;
    const weight = saturation * (0.55 + brightness / 255 * 0.45);
    const existing = buckets.get(key);
    if (existing) {
      existing.weight += weight;
      existing.count += 1;
      existing.r += r;
      existing.g += g;
      existing.b += b;
    } else {
      buckets.set(key, { weight, count: 1, r, g, b });
    }
  }

  let best: { weight: number; count: number; r: number; g: number; b: number } | null = null;
  for (const bucket of buckets.values()) {
    if (!best || bucket.weight > best.weight) best = bucket;
  }
  if (!best) return null;

  const count = Math.max(1, best.count);
  const [h, s, l] = rgbToHsl(best.r / count, best.g / count, best.b / count);
  const outS = Math.max(48, Math.min(90, s));
  const outL = Math.max(36, Math.min(58, l));
  const [r, g, b] = hslToRgb(h, outS, outL);
  return rgbToHex(r, g, b);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (typeof Image === "undefined") {
      reject(new Error("当前环境不支持图片加载"));
      return;
    }
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片解码失败"));
    img.src = src;
  });
}

/** 读取图片并提取主色（浏览器环境） */
export async function extractDominantColorFromImage(src: string): Promise<string | null> {
  if (typeof document === "undefined" || !src) return null;
  const img = await loadImage(src);
  const canvas = document.createElement("canvas");
  const size = 48;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);
  return extractDominantColorFromPixels(data);
}

/** 把用户选择的壁纸压缩为 JPEG DataURL，控制体积避免撑爆 localStorage */
export async function fileToWallpaperDataUrl(
  file: File,
  maxDimension = 1600,
  quality = 0.8,
): Promise<string> {
  if (!file || !file.type.startsWith("image/")) {
    throw new Error("请选择图片文件");
  }
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function" || typeof document === "undefined") {
    throw new Error("当前环境不支持读取本地图片");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) throw new Error("图片尺寸无效");
    const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("无法创建画布");
    ctx.drawImage(img, 0, 0, width, height);

    let q = quality;
    let dataUrl = canvas.toDataURL("image/jpeg", q);
    // 体积过大时逐级降低质量，避免撑爆 localStorage 配额
    for (let i = 0; i < 4 && dataUrl.length > 1_600_000; i += 1) {
      q = Math.max(0.4, q - 0.12);
      dataUrl = canvas.toDataURL("image/jpeg", q);
    }
    if (dataUrl.length > 2_200_000) {
      throw new Error("图片体积过大，请选择更小的图片");
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
