import {NOTE_TAGS, type Caption, type Entry, type Episode, type HighlightRange, type NoteTag} from './types';
import {ENTRIES_KEY, parseEntriesPayload, serializeEntries} from './entriesStorage';

// 标签的展示文本：chip 与搜索索引共用同一口径
export function tagLabel(tag: NoteTag): string {
  return NOTE_TAGS[tag];
}

// 搜索匹配内核：主页时间线检索与内容页字幕检索共用同一套分词、词边界与高亮口径。
// 空查询返回空 token 列表；AND 语义要求每个 token 都有命中。
export function tokenize(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

const BOUNDARY = /[\s\p{P}]/u;
const ASCII_WORD = /[a-z0-9]/i;
const ASCII_LETTER = /[a-z]/i;

export function isWordStart(text: string, index: number): boolean {
  if (index === 0) return true;
  return BOUNDARY.test(text[index - 1] ?? '');
}

// 含英文字母的 token 按完整单词匹配，挡掉 heck / bal 这类半截词；
// 纯中文、纯数字 token 保持子串包含，避免中文不分词带来的误伤。
export function isWordToken(token: string): boolean {
  return ASCII_LETTER.test(token);
}

export function hasWordBoundary(text: string, start: number, length: number): boolean {
  const before = text[start - 1];
  const after = text[start + length];
  return (
    (before === undefined || !ASCII_WORD.test(before)) &&
    (after === undefined || !ASCII_WORD.test(after))
  );
}

export function findOccurrences(lower: string, token: string): number[] {
  const word = isWordToken(token);
  const out: number[] = [];
  let from = 0;
  while (true) {
    const at = lower.indexOf(token, from);
    if (at === -1) break;
    if (!word || hasWordBoundary(lower, at, token.length)) out.push(at);
    from = at + (word ? 1 : token.length);
  }
  return out;
}

// 命中区间按起点排序并合并重叠部分，供纯文本高亮渲染使用
export function mergeRanges(ranges: HighlightRange[]): HighlightRange[] {
  const merged: HighlightRange[] = [];
  for (const piece of ranges
    .filter((r) => r.start < r.end && r.end > r.start)
    .sort((a, b) => a.start - b.start || a.end - b.end)) {
    const last = merged[merged.length - 1];
    if (last && piece.start <= last.end) last.end = Math.max(last.end, piece.end);
    else merged.push({...piece});
  }
  return merged;
}

// 纯文本按命中区间包 <mark>；字幕原文与译文共用此渲染器
export function renderHighlightHtml(text: string, ranges: HighlightRange[] = []): string {
  let html = '';
  let cursor = 0;
  for (const {start, end} of mergeRanges(ranges)) {
    const from = Math.max(cursor, Math.min(start, text.length));
    const to = Math.max(from, Math.min(end, text.length));
    html += escapeHtml(text.slice(cursor, from));
    html += `<mark>${escapeHtml(text.slice(from, to))}</mark>`;
    cursor = to;
  }
  return html + escapeHtml(text.slice(cursor));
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

// 章节头吸顶后的下沿基准：顶部偏移 + 章节头高度 + 呼吸间距
export function stickyCaptionTopInset(geometry: {
  topOffset: number;
  chapterHeadHeight: number;
  breathingSpace: number;
}): number {
  const {topOffset, chapterHeadHeight, breathingSpace} = geometry;
  return topOffset + chapterHeadHeight + breathingSpace;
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

// YYYY-MM-DD 按本地零点解析：直接传给 Date 会按 UTC 零点处理，在负时区会落到前一天
export function localDayTime(value: string): number {
  const parts = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!parts) return new Date(value).getTime();
  return new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])).getTime();
}

// 时间轴胶囊只显示月日，与参考图 Feb 29 一致
export function formatMonthDay(value: string | number): string {
  const date = new Date(typeof value === 'string' ? localDayTime(value) : value);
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

const URL_RE = /https?:\/\/[^\s<]+/g;

// 与 entryHtml 共用的可见文本口径：URL 段按等长空格屏蔽，下标仍对齐原文，
// 保证搜索不会命中一段被渲染成链接、无法打高亮的原始地址。
export function searchableText(text: string): string {
  return text.replace(URL_RE, (url) => ' '.repeat(url.length));
}

// 条目文本的唯一渲染管线：URL 转链接与命中高亮走同一次切分，互不破坏。
// ranges 相对原始 text；主页不传 ranges，行为与纯链接化完全一致。
export function entryHtml(text: string, ranges: HighlightRange[] = []): string {
  const urls = [...text.matchAll(URL_RE)].map((match) => ({
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
    raw: match[0],
  }));

  // 高亮裁掉落在 URL 内的部分，避免把标签插进 <a> 破坏链接
  let pieces = ranges.filter((r) => r.start < r.end && r.end > r.start);
  for (const url of urls) {
    pieces = pieces.flatMap((piece) => {
      if (piece.end <= url.start || piece.start >= url.end) return [piece];
      const cut: HighlightRange[] = [];
      if (piece.start < url.start) cut.push({start: piece.start, end: url.start});
      if (piece.end > url.end) cut.push({start: url.end, end: piece.end});
      return cut;
    });
  }
  const merged = mergeRanges(pieces);

  const cuts = new Set<number>([0, text.length]);
  for (const url of urls) {
    cuts.add(url.start);
    cuts.add(url.end);
  }
  for (const range of merged) {
    cuts.add(range.start);
    cuts.add(range.end);
  }
  const points = [...cuts].sort((a, b) => a - b);
  let html = '';
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i];
    const end = points[i + 1];
    if (start === end) continue;
    const url = urls.find((item) => item.start === start && item.end === end);
    if (url) {
      const clean = url.raw.replace(/[.,;:!?)\]]+$/, '');
      const tail = url.raw.slice(clean.length);
      const label = titleFromSlug(clean);
      html += `<a class="tl-link" href="${escapeHtml(clean)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>${escapeHtml(tail)}`;
      continue;
    }
    const safe = escapeHtml(text.slice(start, end));
    const hit = merged.some((range) => range.start <= start && range.end >= end);
    html += hit ? `<mark>${safe}</mark>` : safe;
  }
  return html;
}

export function linkifyHtml(text: string): string {
  return entryHtml(text);
}
