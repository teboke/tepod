import type {EntryStorage} from './utils';

export const FAVORITES_KEY = 'tepod:favorites';

// 收藏是两个字符串：key 固定，value 是节目 id 数组。损坏时按空列表降级——
// 收藏丢失不是灾难，不进入 entries 那样的数据恢复出口。
export function parseFavorites(raw: string | null): string[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of parsed) {
    if (typeof value !== 'string' || !value) continue;
    if (seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
}

export function serializeFavorites(ids: string[]): string {
  return JSON.stringify(ids);
}

function resolveStorage(storage?: EntryStorage): EntryStorage | null {
  if (storage) return storage;
  if (typeof localStorage === 'undefined') return null;
  return localStorage;
}

export function readFavorites(storage?: EntryStorage): string[] {
  const target = resolveStorage(storage);
  if (!target) return [];
  let raw: string | null;
  try {
    raw = target.getItem(FAVORITES_KEY);
  } catch {
    return [];
  }
  return parseFavorites(raw);
}

export function writeFavorites(ids: string[], storage?: EntryStorage): boolean {
  const target = resolveStorage(storage);
  if (!target) return false;
  try {
    target.setItem(FAVORITES_KEY, serializeFavorites(ids));
    return true;
  } catch {
    return false;
  }
}
