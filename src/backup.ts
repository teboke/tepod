import {ENTRIES_KEY, parseEntriesPayload} from './entriesStorage';
import type {EntryStorage} from './utils';

export const BACKUP_FORMAT = 'tepod-backup';
export const BACKUP_VERSION = 1;
const KEY_PREFIX = 'tepod:';

export interface BackupSnapshot {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  data: Record<string, string>;
}

export type ParseBackupResult =
  | {ok: true; snapshot: BackupSnapshot}
  | {ok: false; error: string};

// 备份需要枚举自身 key，比 EntryStorage 多一个 keys()
export interface BackupStorage extends EntryStorage {
  keys(): string[];
}

export function browserBackupStorage(): BackupStorage {
  return {
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
    removeItem: (key) => localStorage.removeItem(key),
    keys: () => {
      const out: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key) out.push(key);
      }
      return out;
    },
  };
}

// 只收集 tepod: 前缀的 key，避免把同域其他数据带进备份
export function exportSnapshot(storage: BackupStorage = browserBackupStorage()): string {
  const data: Record<string, string> = {};
  for (const key of storage.keys()) {
    if (!key.startsWith(KEY_PREFIX)) continue;
    try {
      const value = storage.getItem(key);
      if (value !== null) data[key] = value;
    } catch {
      // 单个 key 读失败不阻断整份导出
    }
  }
  const snapshot: BackupSnapshot = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    data,
  };
  return JSON.stringify(snapshot, null, 2);
}

export function parseSnapshot(text: string): ParseBackupResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {ok: false, error: '文件不是有效的 JSON。'};
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {ok: false, error: '备份文件的结构不正确。'};
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.format !== BACKUP_FORMAT || obj.version !== BACKUP_VERSION) {
    return {ok: false, error: '这不是 TEPOD 备份文件，或版本不受支持。'};
  }
  if (typeof obj.exportedAt !== 'string') {
    return {ok: false, error: '备份文件缺少导出时间。'};
  }
  if (typeof obj.data !== 'object' || obj.data === null || Array.isArray(obj.data)) {
    return {ok: false, error: '备份文件缺少数据内容。'};
  }

  const data: Record<string, string> = {};
  for (const [key, value] of Object.entries(obj.data as Record<string, unknown>)) {
    if (!key.startsWith(KEY_PREFIX) || typeof value !== 'string') {
      return {ok: false, error: '备份文件包含无法识别的条目。'};
    }
    data[key] = value;
  }

  // 笔记数据损坏时拒绝导入，避免把应用锁进只能恢复原文的状态
  const rawEntries = data[ENTRIES_KEY];
  if (rawEntries !== undefined && parseEntriesPayload(rawEntries).formatInvalid) {
    return {ok: false, error: '备份里的笔记数据已损坏，无法导入。'};
  }

  return {
    ok: true,
    snapshot: {format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: obj.exportedAt, data},
  };
}

// 导入采用「先清后写」，保证导入后的状态与备份一致，不留备份里已删除的残留 key
export function applySnapshot(
  snapshot: BackupSnapshot,
  storage: BackupStorage = browserBackupStorage()
): boolean {
  const keys = snapshot.data;
  try {
    for (const key of storage.keys()) {
      if (key.startsWith(KEY_PREFIX)) storage.removeItem(key);
    }
    for (const [key, value] of Object.entries(keys)) {
      storage.setItem(key, value);
    }
    return true;
  } catch {
    return false;
  }
}

export interface BackupSummary {
  entries: number;
  favorites: number;
  progress: number;
  keys: number;
}

export function summarizeSnapshot(snapshot: BackupSnapshot): BackupSummary {
  const entriesRaw = snapshot.data[ENTRIES_KEY];
  const entries = entriesRaw ? parseEntriesPayload(entriesRaw).entries.length : 0;
  const favoritesRaw = snapshot.data['tepod:favorites'];
  let favorites = 0;
  if (favoritesRaw) {
    try {
      const parsed: unknown = JSON.parse(favoritesRaw);
      if (Array.isArray(parsed)) favorites = parsed.length;
    } catch {
      // 收藏字段损坏时按 0 展示，导入时由 favoritesStorage 自行降级
    }
  }
  const progress = Object.keys(snapshot.data).filter((key) => /^tepod:.+:t$/.test(key)).length;
  return {entries, favorites, progress, keys: Object.keys(snapshot.data).length};
}
