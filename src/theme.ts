import {syncPlatformColors} from './platformColors';
import {
  HEX_COLOR,
  MIN_ACCENT_CONTRAST,
  contrastRatio,
  deriveAccentColors,
  isAccentReadable,
  nearestReadableAccent,
  relativeLuminance,
} from './colorMath';

export type ThemeMode = 'dark' | 'light' | 'paper' | 'contrast' | 'system';
export type ResolvedTheme = 'dark' | 'light' | 'paper' | 'contrast';

export const THEME_KEY = 'tepod:theme';
export const ACCENT_KEY = 'tepod:accent';

const MODES: readonly ThemeMode[] = ['dark', 'light', 'paper', 'contrast', 'system'];

export const PRESETS: {mode: ThemeMode; label: string}[] = [
  {mode: 'dark', label: '深色'},
  {mode: 'light', label: '浅色'},
  {mode: 'paper', label: '纸感'},
  {mode: 'contrast', label: '高对比'},
  {mode: 'system', label: '跟随系统'},
];

// 六个色相跨度明显的候选主色，具体亮度由当前背景自动校准
export const ACCENT_SWATCHES = ['#e890a8', '#e29b62', '#c2b057', '#7ec49a', '#78b0d8', '#b18ad8'];

export interface ThemePalette {
  id: string;
  label: string;
  mode: ThemeMode;
  accent: string;
  colors: {
    bg: string;
    panel: string;
    bright: string;
    accent: string;
  };
}

// 各模式默认强调色，与 style.css 中对应主题变量的 --ember 一致
export const DEFAULT_ACCENTS: Record<ResolvedTheme, string> = {
  dark: '#e890a8',
  light: '#b0546f',
  paper: '#b0546f',
  contrast: '#ff8fb0',
};

// 各模式基础色，与 style.css 对应主题变量一致，供预览与色板共用
export const PRESET_COLORS: Record<ResolvedTheme, {bg: string; panel: string; bright: string}> = {
  dark: {bg: '#1e1e1e', panel: '#252526', bright: '#ffffff'},
  light: {bg: '#f5f2ec', panel: '#ece7de', bright: '#1c1917'},
  paper: {bg: '#faf6ee', panel: '#f1eadd', bright: '#211c16'},
  contrast: {bg: '#000000', panel: '#111111', bright: '#ffffff'},
};

// 四套预设：四个背景各一套，色相拉开（粉、陶土棕、紫、青），其余入口交给强调色
const PALETTE_DEFS: {id: string; label: string; mode: Exclude<ThemeMode, 'system'>; accent: string}[] = [
  {id: 'midnight', label: '夜色', mode: 'dark', accent: '#e890a8'},
  {id: 'linen', label: '浅麻', mode: 'light', accent: '#a3561c'},
  {id: 'paper', label: '纸页', mode: 'paper', accent: '#7b4fb0'},
  {id: 'contrast', label: '纯黑', mode: 'contrast', accent: '#8ec9b0'},
];

export const PALETTES: ThemePalette[] = PALETTE_DEFS.map((item) => ({
  ...item,
  colors: {
    ...PRESET_COLORS[item.mode],
    accent: item.accent,
  },
}));

// 主色会覆盖的派生变量，切回默认主题时必须一并清除，避免残留
const ACCENT_VARS = [
  '--ember',
  '--gold',
  '--link',
  '--speaker-fallback',
  '--speaker-1',
  '--speaker-2',
  '--speaker-3',
  '--speaker-4',
  '--speaker-5',
  '--speaker-6',
];

function darkQuery(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;
}

// 非法值一律回退默认深色，兼容旧版只存 dark/light/system 的备份
export function readTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw && MODES.includes(raw as ThemeMode)) return raw as ThemeMode;
  } catch {
    // localStorage 不可用时沿用默认深色
  }
  return 'dark';
}

export function writeTheme(mode: ThemeMode): boolean {
  try {
    localStorage.setItem(THEME_KEY, mode);
    return true;
  } catch {
    return false;
  }
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode !== 'system') return mode;
  return darkQuery()?.matches ? 'dark' : 'light';
}

export function readAccent(): string {
  try {
    const raw = localStorage.getItem(ACCENT_KEY);
    return raw && HEX_COLOR.test(raw) ? raw.toLowerCase() : '';
  } catch {
    return '';
  }
}

export function writeAccent(hex: string): boolean {
  if (!HEX_COLOR.test(hex)) return false;
  try {
    localStorage.setItem(ACCENT_KEY, hex.toLowerCase());
    return true;
  } catch {
    return false;
  }
}

export function clearAccent(): void {
  try {
    localStorage.removeItem(ACCENT_KEY);
  } catch {
    // 存储不可用时只影响持久化，不阻断本次会话
  }
}

// 预设色板里 --bg 的近似值，供写入自定义主色前做对比度守卫
export const PRESET_BACKGROUNDS: Record<ResolvedTheme, string> = {
  dark: PRESET_COLORS.dark.bg,
  light: PRESET_COLORS.light.bg,
  paper: PRESET_COLORS.paper.bg,
  contrast: PRESET_COLORS.contrast.bg,
};

function backgroundOf(mode: ThemeMode): string {
  return PRESET_BACKGROUNDS[resolveTheme(mode)];
}

let activeMode: ThemeMode = 'dark';
let activeAccent = '';
let listening = false;

function onSystemChange(): void {
  if (activeMode !== 'system') return;
  applyTheme('system', activeAccent);
}

// 把解析后的主题写到 html[data-theme]，由主色派生整套语义色；同步平台栏颜色
export function applyTheme(mode: ThemeMode, accent: string = readAccent()): ResolvedTheme {
  const resolved = resolveTheme(mode);
  const usableAccent = accent && isAccentReadable(accent, backgroundOf(mode)) ? accent.toLowerCase() : '';
  activeMode = mode;
  activeAccent = usableAccent;

  document.documentElement.dataset.theme = resolved;
  const root = document.documentElement.style;
  for (const name of ACCENT_VARS) root.removeProperty(name);
  if (usableAccent) {
    const derived = deriveAccentColors(usableAccent, backgroundOf(mode));
    root.setProperty('--ember', derived.ember);
    root.setProperty('--gold', derived.gold);
    root.setProperty('--link', derived.link);
    root.setProperty('--speaker-fallback', derived.link);
    derived.speakers.forEach((color, index) => root.setProperty(`--speaker-${index + 1}`, color));
  }
  syncPlatformColors();

  if (mode === 'system' && !listening) {
    darkQuery()?.addEventListener('change', onSystemChange);
    listening = true;
  }
  return resolved;
}

export function accentReadableFor(mode: ThemeMode, accent: string): boolean {
  return isAccentReadable(accent, backgroundOf(mode));
}

// 当前背景下最接近用户所选色相的合规主色
export function nearestReadableFor(mode: ThemeMode, accent: string): string {
  return nearestReadableAccent(accent, backgroundOf(mode));
}

export function defaultAccentOf(mode: ThemeMode): string {
  return DEFAULT_ACCENTS[resolveTheme(mode)];
}

// 实际生效的强调色：自定义色不可读时回落模式默认色，供预览与色板选中态共用
export function effectiveAccent(mode: ThemeMode, accent: string): string {
  if (!accent || !accentReadableFor(mode, accent)) return defaultAccentOf(mode);
  return accent.toLowerCase();
}

export function paletteOf(mode: ThemeMode, accent: string): ThemePalette | null {
  const current = effectiveAccent(mode, accent);
  return PALETTES.find((p) => p.mode === mode && effectiveAccent(p.mode, p.accent) === current) ?? null;
}

// 预览画面按当前主色派生同一套语义变量，供主题预览与译文预览共用
export function previewPaletteVars(colors: ThemePalette['colors']): Record<string, string> {
  const derived = deriveAccentColors(colors.accent, colors.bg);
  return {
    '--pv-bg': colors.bg,
    '--pv-panel': colors.panel,
    '--pv-bright': colors.bright,
    '--pv-accent': colors.accent,
    '--pv-gold': derived.gold,
    '--pv-link': derived.link,
    ...Object.fromEntries(
      derived.speakers.map((color, index) => [`--pv-speaker-${index + 1}`, color]),
    ),
  };
}

export {
  MIN_ACCENT_CONTRAST,
  backgroundOf,
  deriveAccentColors,
  nearestReadableAccent,
  relativeLuminance,
  contrastRatio,
  isAccentReadable,
};
