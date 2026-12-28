import {ref} from 'vue';
import type {Entry, NoteEntry, NoteTag, TodoEntry, TodoItem} from '../types';
import {buildCommitSnapshot, ENTRIES_KEY} from '../entriesStorage';
import {readEntriesResult, writeEntries, type EntryStorage} from '../utils';

// 只负责新增条目的响应式状态与持久化，不关心路由和展示
export function useEntries(storage?: EntryStorage) {
  const loaded = readEntriesResult(storage);
  const entries = ref<Entry[]>(loaded.entries);
  // 新建但还没输入过的草稿：只在内存里，返回时丢弃，不写 localStorage
  const drafts = new Set<string>();

  // 根结构非法时不写盘，避免把损坏原文静默覆盖成空数组；写失败向上可见
  const formatInvalid = ref(loaded.formatInvalid);
  const damagedRaw = ref(loaded.raw);
  const writeError = ref<string | null>(null);

  let persistTimer: ReturnType<typeof setTimeout> | null = null;

  function makeId(prefix: string): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function makeItem(text = '', episodeId?: string): TodoItem {
    return {
      id: makeId('item'),
      text,
      done: false,
      ...(episodeId ? {episodeId} : {}),
    };
  }

  // 统一写盘入口：格式非法时不写盘（保住损坏原文等待用户处理）；草稿不入库
  function commitSnapshot(): boolean {
    if (formatInvalid.value) return false;
    const ok = writeEntries(buildCommitSnapshot(entries.value, drafts, makeItem), storage);
    writeError.value = ok ? null : '本地数据写入失败，当前改动仅在内存中';
    return ok;
  }

  // 恢复出口 1：导出损坏原文（外部备份，不声称已本地备份）
  function exportDamaged(): string {
    return damagedRaw.value;
  }

  // 恢复出口 2：确认后清空损坏数据，回到空列表并解除写保护
  function resetDamaged(): void {
    try {
      (storage ?? localStorage).removeItem(ENTRIES_KEY);
    } catch {
      // 删除失败也要解除内存写保护，让用户能继续编辑
    }
    entries.value = [];
    drafts.clear();
    formatInvalid.value = false;
    damagedRaw.value = '';
    writeError.value = null;
    commitSnapshot();
  }

  // 写盘防抖：输入时只更新内存，250ms 后再写盘，避免长文本逐字写盘
  function persist(): void {
    if (persistTimer !== null) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      persistTimer = null;
      commitSnapshot();
    }, 250);
  }

  // 离开编辑页时立即写盘，不丢最后输入
  function flush(): void {
    if (persistTimer === null) return;
    clearTimeout(persistTimer);
    persistTimer = null;
    commitSnapshot();
  }

  // 新建先进内存草稿，首次输入才会落库；关联落到第一个子项
  function addTodo(episodeId?: string): TodoEntry {
    const now = Date.now();
    const entry: TodoEntry = {
      kind: 'todo',
      id: makeId('todo'),
      title: '',
      items: [makeItem('', episodeId)],
      createdAt: now,
      updatedAt: now,
    };
    entries.value = [entry, ...entries.value];
    drafts.add(entry.id);
    return entry;
  }

  function addNote(): NoteEntry {
    const now = Date.now();
    const entry: NoteEntry = {
      kind: 'note',
      id: makeId('note'),
      title: '',
      body: '',
      createdAt: now,
      updatedAt: now,
    };
    entries.value = [entry, ...entries.value];
    drafts.add(entry.id);
    return entry;
  }

  // 播放器标记：带播放秒数的笔记，直接落库（用户明确按了标记）
  function addMarker(episodeId: string, at: number): NoteEntry {
    const now = Date.now();
    const entry: NoteEntry = {
      kind: 'note',
      id: makeId('note'),
      title: '',
      body: '',
      at,
      episodeId,
      createdAt: now,
      updatedAt: now,
    };
    entries.value = [entry, ...entries.value];
    persist();
    return entry;
  }

  // 播放器书签：同一期同一时间点复用已有笔记，避免重复点标记堆出多条
  function findOrCreateMarker(episodeId: string, at: number): NoteEntry {
    const existing = entries.value.find(
      (item): item is NoteEntry =>
        item.kind === 'note' && item.episodeId === episodeId && item.at === at
    );
    return existing ?? addMarker(episodeId, at);
  }

  function byId(id: string): Entry | null {
    return entries.value.find((item) => item.id === id) ?? null;
  }

  // 编辑页输入即保存：首次编辑让草稿转为正式条目
  function update(
    id: string,
    fields: {
      title?: string;
      body?: string;
      items?: TodoItem[];
      episodeId?: string;
      dueDate?: string;
      tags?: NoteTag[];
    }
  ): void {
    const target = byId(id);
    if (!target) return;
    if (fields.title !== undefined) target.title = fields.title;
    if (fields.items !== undefined && target.kind === 'todo') target.items = fields.items;
    if (fields.body !== undefined && target.kind === 'note') target.body = fields.body;
    if (target.kind === 'note' && fields.tags !== undefined) {
      const before = target.tags ?? [];
      if (fields.tags.length) {
        target.tags = fields.tags;
        // 只在新增标签时刷新标记时间；正文或标题编辑不会让生词本顺序漂移
        if (fields.tags.some((tag) => !before.includes(tag))) target.taggedAt = Date.now();
      } else {
        delete target.tags;
        delete target.taggedAt;
      }
    }
    // 关联：待办在子项上（随 items 整体写入），笔记仍在整条
    if (target.kind === 'note' && fields.episodeId !== undefined) {
      target.episodeId = fields.episodeId || undefined;
    }
    target.updatedAt = Date.now();
    drafts.delete(id);
    persist();
  }

  function toggleItem(id: string, itemId: string): void {
    const target = byId(id);
    if (!target || target.kind !== 'todo') return;
    const item = target.items.find((entry) => entry.id === itemId);
    if (!item) return;
    item.done = !item.done;
    if (item.done) item.completedAt = Date.now();
    else delete item.completedAt;
    target.updatedAt = Date.now();
    drafts.delete(id);
    persist();
  }

  // 显式删除整条
  function remove(id: string): void {
    drafts.delete(id);
    entries.value = entries.value.filter((entry) => entry.id !== id);
    persist();
  }

  // 返回时清掉草稿并裁掉空行。清理规则与写盘快照共用 buildCommitSnapshot，避免标题-only
  // 删除、todo 空组保留两套判断漂移。草稿一律丢弃；正式条目按快照里的形态回写。
  function removeIfBlank(id: string): void {
    const target = byId(id);
    if (!target) return;
    if (drafts.has(id)) {
      remove(id);
      return;
    }

    // 快照里该条目是否保留，完全由共用清理规则决定
    const snapshot = buildCommitSnapshot([target], new Set(), makeItem);
    if (snapshot.length === 0) {
      remove(id);
      return;
    }

    // 正式待办：用清理后的形态回写（裁空行、空组补一行）
    const normalized = snapshot[0];
    if (target.kind === 'todo') {
      const itemsChanged =
        normalized.kind === 'todo' &&
        (normalized.items.length !== target.items.length ||
          normalized.items.some((item, i) => item.id !== target.items[i].id));
      if (itemsChanged) {
        target.items = (normalized as TodoEntry).items;
        target.updatedAt = Date.now();
        persist();
      }
    }
  }

  return {
    entries,
    formatInvalid,
    damagedRaw,
    writeError,
    retryWrite: commitSnapshot,
    exportDamaged,
    resetDamaged,
    makeItem,
    addTodo,
    addNote,
    addMarker,
    findOrCreateMarker,
    byId,
    update,
    toggleItem,
    remove,
    removeIfBlank,
    flush,
  };
}
