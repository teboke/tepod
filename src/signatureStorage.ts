import type {EntryStorage} from './utils';

// 署名只存槽位名字，句式 "Clarity by ____." 由 UI 决定；默认 you 即空状态
export const SIGNATURE_KEY = 'tepod:signature';
export const SIGNATURE_INTRO_KEY = 'tepod:signature-intro-seen';
export const SIGNATURE_DEFAULT = 'you';

// 标题是 44px 大字，名字过长会撑破一行；留出上限，超长由输入层截断
export const SIGNATURE_MAX_LENGTH = 24;

// 署名只允许英文字母与字母间空格，非英文（中文/数字/标点）一律剔除，由产品约束决定
export function sanitizeSignature(raw: string): string {
  return raw.replace(/[^A-Za-z ]/g, '');
}

function browserStorage(): EntryStorage {
  return localStorage;
}

// 先剔除非英文，再压空格、截长；空白名回到默认 you，保证句子永远完整、不出现半截 by
export function normalizeSignatureName(raw: string | null): string {
  if (typeof raw !== 'string') return SIGNATURE_DEFAULT;
  const ascii = sanitizeSignature(raw);
  const trimmed = ascii.trim().replace(/\s+/g, ' ').slice(0, SIGNATURE_MAX_LENGTH).trim();
  return trimmed || SIGNATURE_DEFAULT;
}

export function readSignatureName(storage: EntryStorage = browserStorage()): string {
  try {
    return normalizeSignatureName(storage.getItem(SIGNATURE_KEY));
  } catch {
    return SIGNATURE_DEFAULT;
  }
}

// 写回归一化后的名字；写入失败返回 false，调用方可提示，不静默吞掉
export function writeSignatureName(name: string, storage: EntryStorage = browserStorage()): boolean {
  try {
    storage.setItem(SIGNATURE_KEY, normalizeSignatureName(name));
    return true;
  } catch {
    return false;
  }
}

// 首启动画只在第一次展示：看过一次即落标记，刷新与再进不再重播
export function readIntroSeen(storage: EntryStorage = browserStorage()): boolean {
  try {
    return storage.getItem(SIGNATURE_INTRO_KEY) === '1';
  } catch {
    return false;
  }
}

export function markIntroSeen(storage: EntryStorage = browserStorage()): void {
  try {
    storage.setItem(SIGNATURE_INTRO_KEY, '1');
  } catch {
    // 标记写失败只影响动画是否重播，不影响署名本身，静默降级
  }
}
