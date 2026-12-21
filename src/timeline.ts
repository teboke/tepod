import type {Entry, Episode, NoteEntry, TodoEntry, TodoItem} from './types';

// 待办子项是一等公民：节目内同组子项只显示一次组名，组名与笔记标题同级
export interface TodoRow {
  key: string;
  entryId: string;
  item: TodoItem;
  groupTitle: string;
  createdAt: number;
}

export interface TodoGroup {
  entryId: string;
  title: string;
  rows: TodoRow[];
}

export type TimelineItem =
  | {
      key: string;
      date: string;
      timestamp: number;
      type: 'episode';
      episode: Episode;
      todos: TodoRow[];
      todoGroups: TodoGroup[];
      notes: NoteEntry[];
    }
  | {key: string; date: number; timestamp: number; type: 'todo-group'; entryId: string; title: string; rows: TodoRow[]}
  | {key: string; date: number; timestamp: number; type: 'todo-empty'; entry: TodoEntry}
  | {key: string; date: number; timestamp: number; type: 'note'; entry: NoteEntry};

// 节目内的待办行按来源组聚合，保留首次出现顺序，组名只渲染一次
function groupRows(rows: TodoRow[]): TodoGroup[] {
  const groups: TodoGroup[] = [];
  const byEntry = new Map<string, TodoGroup>();
  for (const row of rows) {
    let group = byEntry.get(row.entryId);
    if (!group) {
      group = {entryId: row.entryId, title: row.groupTitle, rows: []};
      byEntry.set(row.entryId, group);
      groups.push(group);
    }
    group.rows.push(row);
  }
  return groups;
}

// 编辑页要留空行供输入，但主页不显示空清单项
function shownItems(entry: TodoEntry): TodoItem[] {
  return entry.items.filter((item) => item.text.trim() !== '');
}

export interface BuildTimelineOptions {
  // 收藏模式：只保留收藏的节目，散落的待办/笔记隐藏；节目卡片内的关联内容照常显示
  favoriteIds?: ReadonlySet<string>;
}

// 纯函数：把节目与条目合成为按时间降序的时间线。
// 收藏过滤在这里做，便于独立测试，组件只依赖返回值渲染。
export function buildTimeline(
  episodes: Episode[],
  entries: Entry[],
  options: BuildTimelineOptions = {}
): TimelineItem[] {
  const favoriteIds = options.favoriteIds;
  const buckets = new Map<string, TodoRow[]>();
  const looseGroups = new Map<string, TodoRow[]>();
  const looseOrder: string[] = [];
  const emptyGroups: TodoEntry[] = [];

  for (const entry of entries) {
    if (entry.kind === 'note') continue;
    const shown = shownItems(entry);
    if (!shown.length) {
      if (entry.title.trim()) emptyGroups.push(entry);
      continue;
    }
    for (const item of shown) {
      const row: TodoRow = {
        key: item.id,
        entryId: entry.id,
        item,
        groupTitle: entry.title,
        createdAt: entry.createdAt,
      };
      if (item.episodeId) {
        const list = buckets.get(item.episodeId) ?? [];
        list.push(row);
        buckets.set(item.episodeId, list);
      } else {
        const list = looseGroups.get(entry.id) ?? [];
        if (!list.length) looseOrder.push(entry.id);
        list.push(row);
        looseGroups.set(entry.id, list);
      }
    }
  }

  const visibleEpisodes = favoriteIds
    ? episodes.filter((episode) => favoriteIds.has(episode.meta.id))
    : episodes;

  const fromEpisodes: TimelineItem[] = visibleEpisodes.map((episode) => {
    const todos = buckets.get(episode.meta.id) ?? [];
    return {
      key: episode.meta.id,
      date: episode.meta.date ?? '',
      timestamp: episode.meta.date ? new Date(episode.meta.date).getTime() : 0,
      type: 'episode' as const,
      episode,
      todos,
      todoGroups: groupRows(todos),
      notes: entries
        .filter(
          (entry): entry is NoteEntry =>
            entry.kind === 'note' && entry.episodeId === episode.meta.id
        )
        .sort((a, b) => a.createdAt - b.createdAt),
    };
  });

  const looseItems: TimelineItem[] = favoriteIds
    ? []
    : looseOrder.map((entryId) => {
        const rows = looseGroups.get(entryId) ?? [];
        const createdAt = rows[0]?.createdAt ?? 0;
        return {
          key: `group-${entryId}`,
          date: createdAt,
          timestamp: createdAt,
          type: 'todo-group' as const,
          entryId,
          title: rows[0]?.groupTitle ?? '',
          rows,
        };
      });
  const emptyItems: TimelineItem[] = favoriteIds
    ? []
    : emptyGroups.map((entry) => ({
        key: `empty-${entry.id}`,
        date: entry.createdAt,
        timestamp: entry.createdAt,
        type: 'todo-empty' as const,
        entry,
      }));
  const looseNotes: TimelineItem[] = favoriteIds
    ? []
    : entries
        .filter((entry): entry is NoteEntry => entry.kind === 'note' && !entry.episodeId)
        .map((entry) => ({
          key: entry.id,
          date: entry.createdAt,
          timestamp: entry.createdAt,
          type: 'note' as const,
          entry,
        }));

  return [...fromEpisodes, ...looseItems, ...emptyItems, ...looseNotes].sort(
    (a, b) => b.timestamp - a.timestamp
  );
}
