import type {Caption, Entry, Episode} from './types';
import {ENTRIES_KEY, parseEntriesPayload, serializeEntries} from './entriesStorage';

// 字幕匹配：原文与译文任一命中即算命中，picker 与字幕搜索共用此规则
export function matchCaption(caption: Caption, term: string): boolean {
  const needle = term.trim().toLowerCase();
  if (!needle) return true;
  return (
    caption.text.toLowerCase().includes(needle) ||
    (caption.translation?.toLowerCase().includes(needle) ?? false)
  );
}

// 把译文里的全角/半角括号夹注拆成普通文本与注释片段，供面板分层渲染。
export function splitTranslationAnnotations(text: string): {text: string; anno: boolean}[] {
  const result: {text: string; anno: boolean}[] = [];
  const pattern = /（[^）]+）|\([^)]+\)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) result.push({text: text.slice(last, match.index), anno: false});
    result.push({text: match[0], anno: true});
    last = match.index + match[0].length;
  }
  if (last < text.length) result.push({text: text.slice(last), anno: false});
  return result;
}

// 按开始时间稳定排序：当前句定位依赖单调时间轴，原始对齐数据偶有重叠错位。
export function sortCaptionsByStart(captions: Caption[]): Caption[] {
  return captions
    .map((caption, index) => ({caption, index}))
    .sort((a, b) => a.caption.start - b.caption.start || a.index - b.index)
    .map(({caption}) => caption);
}

// 章节头吸顶后的下沿基准：搜索栏可见时，工具条连同间距一起占据顶部空间。
export function stickyCaptionTopInset(geometry: {
  topOffset: number;
  toolsHeight: number;
  searchGap: number;
  chapterHeadHeight: number;
  breathingSpace: number;
  searchVisible: boolean;
}): number {
  const {topOffset, toolsHeight, searchGap, chapterHeadHeight, breathingSpace, searchVisible} =
    geometry;
  return (
    topOffset +
    chapterHeadHeight +
    breathingSpace +
    (searchVisible ? toolsHeight + searchGap : 0)
  );
}

// 字幕越界时只算回到安全区所需的最小位移，避免把当前行重新锚定到固定位置。
export function scrollDeltaForCaption(
  rect: {top: number; bottom: number},
  topInset: number,
  bottomLimit: number,
  margin: number
): number {
  if (rect.top < topInset) return rect.top - topInset - margin;
  if (rect.bottom > bottomLimit) return rect.bottom - bottomLimit + margin;
  return 0;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = hours ? String(minutes).padStart(2, '0') : String(minutes);
  return `${hours ? `${hours}:` : ''}${mm}:${String(secs).padStart(2, '0')}`;
}

// 节目标签只取栏目前缀，去掉 "· The Economist"。主页与搜索共用，避免两处口径漂移
export function showName(episode: Episode): string {
  return episode.meta.show.split('·')[0].trim();
}

// 节目库标签的紧凑时长
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0分';
  const minutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest}分`;
  return rest ? `${hours}时${rest}分` : `${hours}时`;
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

// 时间轴胶囊只显示月日，与参考图 Feb 29 一致
export function formatMonthDay(value: string | number): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`;
}

const PROGRESS_PREFIX = 'tepod';

export function progressKey(episodeId: string): string {
  return `${PROGRESS_PREFIX}:${episodeId}:t`;
}

// localStorage 的最小接口：便于在测试中注入内存实现，验证读写与降级路径
export interface EntryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface EntriesReadResult {
  entries: Entry[];
  // 根结构非法：不把损坏数据当空列表静默吞掉，交给上层走恢复出口
  formatInvalid: boolean;
  raw: string;
}

function browserStorage(): EntryStorage {
  return localStorage;
}

// 读取条目：裸数组与 envelope 都能读入；根结构非法标记 formatInvalid 而非静默变空
export function readEntriesResult(storage: EntryStorage = browserStorage()): EntriesReadResult {
  let raw: string | null;
  try {
    raw = storage.getItem(ENTRIES_KEY);
  } catch {
    return {entries: [], formatInvalid: false, raw: ''};
  }
  const parsed = parseEntriesPayload(raw);
  return {entries: parsed.entries, formatInvalid: parsed.formatInvalid, raw: parsed.raw};
}

// 新增条目存本地：统一写 envelope；写失败返回 false，不再静默吞掉
export function readEntries(): Entry[] {
  return readEntriesResult().entries;
}

export function writeEntries(entries: Entry[], storage: EntryStorage = browserStorage()): boolean {
  try {
    storage.setItem(ENTRIES_KEY, serializeEntries(entries));
    return true;
  } catch {
    return false;
  }
}

export function readProgress(episodeId: string): number {
  try {
    return Number(localStorage.getItem(progressKey(episodeId))) || 0;
  } catch {
    return 0;
  }
}

export function progressPercent(current: number, duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return Math.min(100, Math.round((current / duration) * 100));
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function highlightHtml(text: string, query: string): string {
  const safe = escapeHtml(text);
  const term = query.trim();
  if (!term) return safe;
  const safeTerm = escapeHtml(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return safe.replace(new RegExp(safeTerm, 'gi'), (match) => `<mark>${match}</mark>`);
}

// 常见缩写还原为大写，让 slug 生成的标题更自然
const ACRONYMS: Record<string, string> = {
  ai: 'AI', api: 'API', url: 'URL', cpu: 'CPU', llm: 'LLM',
};

// 从 URL 最后一段 slug 还原标题：连字符转空格、首字母大写、修正常见缩写
function titleFromSlug(raw: string): string {
  try {
    const url = new URL(raw);
    const parts = url.pathname.split('/').filter(Boolean);
    const slug = parts[parts.length - 1] ?? '';
    let decoded = decodeURIComponent(slug).replace(/\.[a-z0-9]+$/i, '');
    if (!decoded || !/[a-z]/i.test(decoded)) return url.hostname;
    return decoded
      .split(/[-_]+/)
      .filter(Boolean)
      .map((word) => {
        const lower = word.toLowerCase();
        if (ACRONYMS[lower]) return ACRONYMS[lower];
        return word.charAt(0).toUpperCase() + word.slice(1);
      })
      .join(' ');
  } catch {
    return raw;
  }
}

// 把文本里的 URL 转成可点击链接；先转义全文防注入，再替换
export function linkifyHtml(text: string): string {
  const safe = escapeHtml(text);
  // 匹配转义后的 URL：& 变成 &amp;，需允许其作为查询串的一部分
  return safe.replace(/https?:\/\/[^\s<]+/g, (raw) => {
    // 去掉结尾可能粘上的标点
    const url = raw.replace(/[.,;:!?)\]]+$/, '');
    const tail = raw.slice(url.length);
    const label = escapeHtml(titleFromSlug(url.replace(/&amp;/g, '&')));
    return `<a class="tl-link" href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>${tail}`;
  });
}
