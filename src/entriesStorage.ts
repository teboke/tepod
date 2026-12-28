import {NOTE_TAGS, type Entry, type NoteEntry, type NoteTag, type TodoEntry, type TodoItem} from './types';

export const ENTRIES_KEY = 'tepod:entries';

// ---------------------------------------------------------------------------
// 解析与最小 guard
// ---------------------------------------------------------------------------

export interface EntriesEnvelope {
  version: 1;
  entries: Entry[];
}

export type ParsedEntries =
  | {
      format: 'envelope';
      formatInvalid: false;
      entries: Entry[];
      raw: string;
    }
  | {
      format: 'invalid';
      formatInvalid: true;
      entries: Entry[];
      raw: string;
    };

function isTodoItem(value: unknown): value is TodoItem {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Record<string, unknown>;
  // 最小 guard 只校验必需字段；可选字段的完整校验留给将来按真实需要补
  return typeof item.id === 'string' && typeof item.text === 'string' && typeof item.done === 'boolean';
}

// 标签只认封闭集合内的值：旧版自由标签与手工脏数据都在读盘时剥掉，不进内存
export function normalizeTags(value: unknown): NoteTag[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<NoteTag>();
  for (const item of value) {
    if (typeof item === 'string' && Object.hasOwn(NOTE_TAGS, item)) {
      seen.add(item as NoteTag);
    }
  }
  return seen.size ? [...seen] : undefined;
}

// 最小 type guard：根结构合法后逐条判定，坏条目在恢复出口统一处理
export function isEntry(value: unknown): value is Entry {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  if (typeof entry.id !== 'string') return false;
  if (typeof entry.createdAt !== 'number' || typeof entry.updatedAt !== 'number') return false;
  if (entry.kind === 'note') {
    return typeof entry.title === 'string' && typeof entry.body === 'string';
  }
  if (entry.kind === 'todo') {
    return typeof entry.title === 'string' && Array.isArray(entry.items) && entry.items.every(isTodoItem);
  }
  return false;
}

// 定稿格式只有 envelope；裸数组与空值兼容读入，根结构非法进入恢复出口
export function parseEntriesPayload(raw: string | null): ParsedEntries {
  const text = raw ?? '';
  if (!text) {
    return {format: 'envelope', formatInvalid: false, entries: [], raw: ''};
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {format: 'invalid', formatInvalid: true, entries: [], raw: text};
  }

  let candidates: unknown[];
  if (Array.isArray(parsed)) {
    candidates = parsed;
  } else if (
    typeof parsed === 'object' &&
    parsed !== null &&
    (parsed as Record<string, unknown>).version === 1 &&
    Array.isArray((parsed as Record<string, unknown>).entries)
  ) {
    candidates = (parsed as {entries: unknown[]}).entries;
  } else {
    return {format: 'invalid', formatInvalid: true, entries: [], raw: text};
  }

  // 标签按封闭白名单清洗：旧版自由标签与脏值剥掉，避免死数据留在内存并继续写盘
  // taggedAt 只在有合法标签时保留，且必须是有限数字，否则排序会产生 NaN
  const entries = candidates.filter(isEntry).map((entry) => {
    if (entry.kind !== 'note') return entry;
    const clean: NoteEntry = {...entry};
    clean.tags = normalizeTags(entry.tags);
    if (!clean.tags) {
      delete clean.tags;
      delete clean.taggedAt;
    } else if (typeof clean.taggedAt !== 'number' || !Number.isFinite(clean.taggedAt)) {
      delete clean.taggedAt;
    }
    return clean;
  });
  return {format: 'envelope', formatInvalid: false, entries, raw: text};
}

export function serializeEntries(entries: Entry[]): string {
  const envelope: EntriesEnvelope = {version: 1, entries};
  return JSON.stringify(envelope);
}

// ---------------------------------------------------------------------------
// 共用清理规则：buildCommitSnapshot 与 removeIfBlank 都必须调用本函数
// ---------------------------------------------------------------------------

export interface NormalizedEntry {
  keep: boolean;
  entry?: Entry;
}

// 笔记正文是内容，标题只是索引：只有标题没有正文视为未写，离开时清理。
// 但点亮了标签的笔记是用户主动留下的状态，不能连标签一起静默丢掉。
// todo 空组是有意的占位，标题存在即保留，并补一行空白供继续输入。
export function normalizeEntryForPersist(entry: Entry, makeItem: () => TodoItem): NormalizedEntry {
  if (entry.kind === 'note') {
    const note = entry as NoteEntry;
    return note.body.trim() || note.tags?.length ? {keep: true, entry} : {keep: false};
  }

  const todo = entry as TodoEntry;
  const items = todo.items.filter((item) => item.text.trim());

  if (!todo.title.trim()) {
    return items.length ? {keep: true, entry: {...todo, items}} : {keep: false};
  }

  return {keep: true, entry: {...todo, items: items.length ? items : [makeItem()]}};
}

// 写盘快照：草稿不入库，其余条目走同一套清理规则。
// buildCommitSnapshot 与 removeIfBlank 共用 normalizeEntryForPersist，避免规则漂移。
export function buildCommitSnapshot(
  entries: Entry[],
  drafts: ReadonlySet<string>,
  makeItem: () => TodoItem,
): Entry[] {
  const kept: Entry[] = [];
  for (const entry of entries) {
    if (drafts.has(entry.id)) continue;
    const result = normalizeEntryForPersist(entry, makeItem);
    if (result.keep && result.entry) kept.push(result.entry);
  }
  return kept;
}
