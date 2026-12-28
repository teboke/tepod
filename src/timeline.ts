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
      key?: string;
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

// 主页与搜索共用的最小渲染单元：主页按时间线组装，搜索只挑命中的单元渲染。
// 同一条内容在两处始终是同一个单元，不再另造一套结果结构。
export type TimelineUnit =
  | {kind: 'episode'; key?: string; date: string; timestamp: number; episode: Episode}
  | {
      kind: 'linked-group';
      key?: string;
      date: string;
      timestamp: number;
      episode: Episode;
      entryId: string;
      title: string;
      rows: TodoRow[];
    }
  | {kind: 'todo-row'; key?: string; date: string; timestamp: number; row: TodoRow}
  | {
      kind: 'linked-note';
      key?: string;
      date: string;
      timestamp: number;
      episode: Episode;
      entry: NoteEntry;
    }
  | {
      kind: 'todo-group';
      key?: string;
      date: string;
      timestamp: number;
      entryId: string;
      title: string;
      rows: TodoRow[];
    }
  | {kind: 'todo-empty'; key?: string; date: string; timestamp: number; entry: TodoEntry}
  | {kind: 'loose-note'; key?: string; date: string; timestamp: number; entry: NoteEntry};

export function buildTimelineUnits(timeline: TimelineItem[]): TimelineUnit[] {
  const units: TimelineUnit[] = [];
  for (const item of timeline) {
    const meta = {date: String(item.date), timestamp: item.timestamp};
    if (item.type === 'episode') {
      units.push({kind: 'episode', key: `episode:${item.episode.meta.id}`, episode: item.episode, ...meta});
      for (const group of item.todoGroups) {
        // 节目内待办组名与它的子项是一块：搜索命中组名时一并显示子项，不产出孤立标题
        units.push({
          kind: 'linked-group',
          key: `linked-group:${group.entryId}`,
          episode: item.episode,
          entryId: group.entryId,
          title: group.title,
          rows: group.rows,
          ...meta,
        });
      }
      for (const note of item.notes) {
        units.push({
          kind: 'linked-note',
          key: `linked-note:${note.id}`,
          episode: item.episode,
          entry: note,
          ...meta,
        });
      }
    } else if (item.type === 'todo-group') {
      // 散落待办组在主页整块渲染，子项不单独拆成单元；命中子项时搜索整块展示
      units.push({
        kind: 'todo-group',
        key: `todo-group:${item.entryId}`,
        entryId: item.entryId,
        title: item.title,
        rows: item.rows,
        ...meta,
      });
    } else if (item.type === 'todo-empty') {
      units.push({kind: 'todo-empty', key: `todo-empty:${item.entry.id}`, entry: item.entry, ...meta});
    } else {
      units.push({kind: 'loose-note', key: `loose-note:${item.entry.id}`, entry: item.entry, ...meta});
    }
  }
  return units;
}

export type NoteUnit = Extract<TimelineUnit, {kind: 'linked-note' | 'loose-note'}>;

// 生词本只是主页时间线中带「生词」标签的笔记单元，按点亮标签的时间倒序，不另造数据结构
export function buildVocabUnits(episodes: Episode[], entries: Entry[]): NoteUnit[] {
  return buildTimelineUnits(buildTimeline(episodes, entries))
    .filter(
      (unit): unit is NoteUnit =>
        (unit.kind === 'linked-note' || unit.kind === 'loose-note') &&
        unit.entry.tags?.includes('vocab') === true
    )
    .sort((a, b) => vocabOrderTime(b.entry) - vocabOrderTime(a.entry));
}

function vocabOrderTime(entry: NoteEntry): number {
  return entry.taggedAt ?? entry.createdAt;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export interface FocalAnchorInput {
  vh: number;
  scrollY: number;
  maxScroll: number;
  // 视口坐标下的首/末胶囊中心与相邻胶囊平均间距
  firstCenter: number;
  lastCenter: number;
  daySpan: number;
}

// 滚动焦点参考线：默认落在视口 35% 处；接近首尾时收敛到端胶囊下方，
// 让头尾各只有一天落在高亮过渡带内。纯滚动反馈，不代表已读。
export function focalAnchorY(input: FocalAnchorInput): number {
  const {vh, scrollY, maxScroll, firstCenter, lastCenter, daySpan} = input;
  const range = vh * 0.5;
  // 与 passedWeight 的过渡半宽一致：anchor - center = range * 0.125 时权重到达 1
  const halfBand = range * 0.125;
  // 偏移落在 [halfBand, daySpan - halfBand] 内，保证端头当天满亮、次日全暗
  const offset =
    daySpan > halfBand * 2
      ? Math.max(halfBand, Math.min(daySpan - halfBand, daySpan * 0.5))
      : 0;
  let anchor = vh * 0.35;
  const topMix = 1 - clamp01(scrollY / range);
  anchor = anchor * (1 - topMix) + (firstCenter + offset) * topMix;
  const bottomMix = 1 - clamp01((maxScroll - scrollY) / range);
  return anchor * (1 - bottomMix) + (lastCenter + offset) * bottomMix;
}

// 胶囊权重：距焦点线 range 内线性衰减，驱动边框/底色/缩放
export function capsuleWeight(centerY: number, anchorY: number, vh: number): number {
  return clamp01(1 - Math.abs(centerY - anchorY) / (vh * 0.5));
}

// 虚线推进权重：焦点线以上的胶囊满亮，附近 1/4 range 内平滑过渡
export function passedWeight(centerY: number, anchorY: number, vh: number): number {
  return clamp01((anchorY - centerY) / (vh * 0.5 * 0.25) + 0.5);
}
