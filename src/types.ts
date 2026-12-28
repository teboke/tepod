export interface HighlightRange {
  start: number; // 相对原始文本的字符下标（含起始）
  end: number; // 不含
}

// 单个渲染单元内的命中高亮，按字段名索引；
// rows 用于散落待办组，按子项 key 分别高亮，避免整组共用同一组区间。
export interface HighlightMap {
  title?: HighlightRange[];
  summary?: HighlightRange[];
  show?: HighlightRange[];
  body?: HighlightRange[];
  text?: HighlightRange[];
  tags?: HighlightRange[];
  rows?: Record<string, HighlightRange[]>;
}

export interface Speaker {
  name: string;
  // 兼容旧数据：对话生成脚本仍会写入该字段，但 UI 颜色已改由主题的说话人调色板决定
  color: string;
}

export interface Chapter {
  id: string;
  title: string;
  start: number;
  end: number;
}

export interface Caption {
  id: string;
  speaker: string;
  start: number;
  end: number;
  text: string;
  translation?: string;
}

// 睡眠定时：数字为分钟数，'end' 表示播完本集
export type SleepMode = number | 'end';

// 索引条目：主页只需这些字段，字幕按需从详情文件加载
export interface Episode {
  meta: {
    id: string;
    title: string;
    show: string;
    audioSrc: string;
    duration: number;
    speakers: Speaker[];
    date?: string;
    summary?: string;
  };
  chapters: Chapter[];
}

// 单集详情：进入内容页时按 id 加载
export interface EpisodeDetail {
  captions: Caption[];
}

export interface Library {
  episodes: Episode[];
}

// 时间线新增条目：待办可勾选完成，笔记是自由文本
interface EntryBase {
  id: string;
  createdAt: number;
  updatedAt: number;
}

// 待办子项是一等公民：每行独立决定关联节目与截止日期
export interface TodoItem {
  id: string;
  text: string;
  done: boolean;
  // 勾选完成的时刻，取消勾选时清除
  completedAt?: number;
  // 每项各自关联到某一期节目
  episodeId?: string;
  // 截止日期 'YYYY-MM-DD'，可空
  dueDate?: string;
}

// 标题只是分组名，容器本身不带关联与截止
export interface TodoEntry extends EntryBase {
  kind: 'todo';
  title: string;
  items: TodoItem[];
}

// 标签集合由产品侧封闭控制：新增标签只需在这里登记，写入时按白名单校验
export const NOTE_TAGS = {vocab: '生词'} as const;
export type NoteTag = keyof typeof NOTE_TAGS;

export interface NoteEntry extends EntryBase {
  kind: 'note';
  title: string;
  body: string;
  // 笔记的关联仍在整条上
  episodeId?: string;
  // 播放器标记：记下产生这条笔记时的播放秒数
  at?: number;
  // 封闭标签集，仅挂在笔记上
  tags?: NoteTag[];
  // 最近一次点亮标签的时间；生词本按此倒序，旧数据缺省时回退 createdAt
  taggedAt?: number;
}

export type Entry = TodoEntry | NoteEntry;
