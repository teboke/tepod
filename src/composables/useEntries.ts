import {ref} from 'vue';
import type {Entry, NoteEntry, TodoEntry, TodoItem} from '../types';
import {readEntries, writeEntries} from '../utils';

// 只负责新增条目的响应式状态与持久化，不关心路由和展示
export function useEntries() {
  const entries = ref<Entry[]>(readEntries());
  // 新建但还没输入过的草稿：只在内存里，返回时丢弃，不写 localStorage
  const drafts = new Set<string>();

  let persistTimer: ReturnType<typeof setTimeout> | null = null;

  // 写盘防抖：输入时只更新内存，250ms 后再序列化整个数组，避免长文本逐字写盘
  function persist(): void {
    if (persistTimer !== null) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      persistTimer = null;
      writeEntries(entries.value);
    }, 250);
  }

  // 离开编辑页时立即写盘，不丢最后输入
  function flush(): void {
    if (persistTimer === null) return;
    clearTimeout(persistTimer);
    persistTimer = null;
    writeEntries(entries.value);
  }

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
      at?: number;
      dueDate?: string;
    }
  ): void {
    const target = byId(id);
    if (!target) return;
    if (fields.title !== undefined) target.title = fields.title;
    if (fields.items !== undefined && target.kind === 'todo') target.items = fields.items;
    if (fields.body !== undefined && target.kind === 'note') target.body = fields.body;
    if (fields.at !== undefined && target.kind === 'note') target.at = fields.at;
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

  // 返回时清掉草稿并裁掉空行。标题即组名：有标题的待办即使子项删光也保留为空组占位。
  // 回车产生的空行不该留到下次编辑，裁完后至少补一个空行供继续输入。
  function removeIfBlank(id: string): void {
    const target = byId(id);
    if (!target) return;
    const blank =
      target.kind === 'todo'
        ? !target.title.trim() && target.items.every((item) => !item.text.trim())
        : !target.body.trim();
    if (!drafts.has(id) && !blank) {
      // 正式待办：删掉空行，至少留一行
      if (target.kind === 'todo') {
        const kept = target.items.filter((item) => item.text.trim());
        if (kept.length !== target.items.length || !kept.length) {
          target.items = kept.length ? kept : [makeItem()];
          target.updatedAt = Date.now();
          persist();
        }
      }
      return;
    }
    remove(id);
  }

  return {entries, makeItem, addTodo, addNote, addMarker, byId, update, toggleItem, remove, removeIfBlank, flush};
}
