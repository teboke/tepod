// 主色派生与可读性计算：强调色在界面中主要作文字，按 WCAG 正文 4.5:1 把关
export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
export const MIN_ACCENT_CONTRAST = 4.5;

export interface Hsl {
  h: number;
  s: number;
  l: number;
}

export interface DerivedColors {
  ember: string;
  gold: string;
  link: string;
  speakers: [string, string, string, string, string, string];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function relativeLuminance(hex: string): number {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function isAccentReadable(accent: string, background: string): boolean {
  if (!HEX_COLOR.test(accent) || !HEX_COLOR.test(background)) return false;
  return contrastRatio(accent, background) >= MIN_ACCENT_CONTRAST;
}

export function hexToHsl(hex: string): Hsl {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (delta) {
    s = delta / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return {h, s, l};
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 1);
  const light = clamp(l, 0, 1);
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;
  let rgb: [number, number, number];
  if (hue < 60) rgb = [c, x, 0];
  else if (hue < 120) rgb = [x, c, 0];
  else if (hue < 180) rgb = [0, c, x];
  else if (hue < 240) rgb = [0, x, c];
  else if (hue < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return `#${rgb.map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('')}`;
}

// 保持色相与饱和度，只沿亮度方向找最接近的可读色
export function nearestReadableAccent(accent: string, background: string): string {
  if (!HEX_COLOR.test(accent) || !HEX_COLOR.test(background)) return '';
  const normalized = accent.toLowerCase();
  if (isAccentReadable(normalized, background)) return normalized;
  const {h, s, l} = hexToHsl(normalized);
  const darkBg = relativeLuminance(background) < 0.35;
  const direction = darkBg ? 1 : -1;
  for (let step = 1; step <= 50; step++) {
    const candidate = hslToHex(h, s, l + direction * step * 0.02);
    if (isAccentReadable(candidate, background)) return candidate;
  }
  return darkBg ? '#ffffff' : '#000000';
}

// 由主色派生整套语义色：深浅背景自动调亮度，派生色全部满足 4.5:1 文字对比度
export function deriveAccentColors(accent: string, background: string): DerivedColors {
  const {h, s, l} = hexToHsl(accent);
  const darkBg = relativeLuminance(background) < 0.35;
  const fitHue = (hue: number, sat: number, light: number) =>
    nearestReadableAccent(hslToHex(hue, sat, light), background);
  const baseL = darkBg ? Math.max(l, 0.66) : Math.min(l, 0.38);
  const sat = clamp(s, 0.42, 0.78);
  return {
    ember: accent.toLowerCase(),
    gold: fitHue(h + 28, Math.min(sat, 0.65), baseL + (darkBg ? 0.05 : -0.04)),
    link: fitHue(h + 300, sat, baseL + (darkBg ? 0.02 : -0.02)),
    speakers: [0, 52, 128, 196, 258, 316].map((offset) =>
      fitHue(h + offset, sat, baseL + (offset % 2 ? 0.06 : -0.03)),
    ) as DerivedColors['speakers'],
  };
}
