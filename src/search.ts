import {buildTimeline, buildTimelineUnits, type TimelineUnit} from './timeline';
import type {Entry, Episode, HighlightMap, HighlightRange} from './types';
import {searchableText, showName, tagLabel} from './utils';

// 搜索不再自造结果视图：直接对时间线的最小渲染单元做筛选与高亮。
// 命中条目交给 TimelineUnit 渲染，主页与 modal 因此始终是同一份模板、同一套动作。
// 纯函数，不碰 favorites、不发事件、不读 DOM；组件只负责渲染与跳转。

export interface SearchHit {
  key: string;
  unit: TimelineUnit;
  highlights: HighlightMap;
  score: number;
  timestamp: number;
}

type FieldKey = 'title' | 'summary' | 'show' | 'body' | 'text' | 'tags';

interface Field {
  key: FieldKey;
  rank: 0 | 1; // 0 标题类，1 正文/摘要/子项
  text: string;
  rowKey?: string; // 散落待办组内按子项分别高亮
}

interface Hit {
  field: Field;
  index: number;
  quality: number;
}

// 字段层级：0 最优，数值越小越靠前
const BOUNDARY = /[\s\p{P}]/u;
const ASCII_WORD = /[a-z0-9]/i;
const ASCII_LETTER = /[a-z]/i;

// 空查询返回空 token 列表；AND 语义要求每个 token 都有命中
export function tokenize(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function fieldsOf(unit: TimelineUnit): Field[] {
  switch (unit.kind) {
    case 'episode':
      // 只索引节目卡上实际渲染的 showName，避免命中外层 "· The Economist" 却没有高亮可见
      return [
        {key: 'title', rank: 0, text: unit.episode.meta.title},
        {key: 'summary', rank: 1, text: unit.episode.meta.summary ?? ''},
        {key: 'show', rank: 1, text: showName(unit.episode)},
      ];
    case 'linked-note':
    case 'loose-note':
      return [
        {key: 'title', rank: 0, text: unit.entry.title},
        {key: 'body', rank: 1, text: unit.entry.body},
        {
          key: 'tags',
          rank: 1,
          text: unit.entry.tags?.map(tagLabel).join(' ') ?? '',
        },
      ];
    case 'todo-row':
      return [{key: 'text', rank: 1, text: unit.row.item.text}];
    case 'todo-group':
      return [
        {key: 'title', rank: 0, text: unit.title},
        ...unit.rows.map((row) => ({key: 'text' as const, rank: 1 as const, text: row.item.text, rowKey: row.key})),
      ];
    case 'todo-empty':
      return [{key: 'title', rank: 0, text: unit.entry.title}];
    case 'linked-group':
      return [
        {key: 'title', rank: 0, text: unit.title},
        ...unit.rows.map((row) => ({key: 'text' as const, rank: 1 as const, text: row.item.text, rowKey: row.key})),
      ];
  }
}

function isWordStart(text: string, index: number): boolean {
  if (index === 0) return true;
  return BOUNDARY.test(text[index - 1] ?? '');
}

// 含英文字母的 token 按完整单词匹配，挡掉 heck / bal 这类半截词；
// 纯中文、纯数字 token 保持子串包含，避免中文不分词带来的误伤。
function isWordToken(token: string): boolean {
  return ASCII_LETTER.test(token);
}

function hasWordBoundary(text: string, start: number, length: number): boolean {
  const before = text[start - 1];
  const after = text[start + length];
  return (
    (before === undefined || !ASCII_WORD.test(before)) &&
    (after === undefined || !ASCII_WORD.test(after))
  );
}

function findOccurrences(lower: string, token: string): number[] {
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

// 单 token 对所有字段逐一尝试，取 rank 最小、quality 最高者；都不命中返回 null
function bestHit(token: string, fields: Field[]): Hit | null {
  let best: Hit | null = null;
  for (const field of fields) {
    const lower = field.text.toLowerCase();
    const occurrences = findOccurrences(lower, token);
    if (!occurrences.length) continue;
    const index = occurrences[0];
    let quality = 0;
    if (lower === token) quality = 20;
    else if (isWordToken(token) || isWordStart(lower, index)) quality = 10;
    if (
      !best ||
      field.rank < best.field.rank ||
      (field.rank === best.field.rank && quality > best.quality)
    ) {
      best = {field, index, quality};
    }
  }
  return best;
}

function matchUnit(unit: TimelineUnit, tokens: string[]): {score: number; highlights: HighlightMap} | null {
  // 索引可见文本而非原始串：URL 段与 entryHtml 的渲染口径一致
  const fields = fieldsOf(unit).map((field) => ({...field, text: searchableText(field.text)}));
  let score = 0;
  const highlights: HighlightMap = {};
  for (const token of tokens) {
    const hit = bestHit(token, fields);
    if (!hit) return null;
    score += 100 - hit.field.rank * 30 + hit.quality;
    let list: HighlightRange[];
    if (hit.field.rowKey) {
      const rows = (highlights.rows ??= {});
      list = rows[hit.field.rowKey] ??= [];
    } else {
      list = highlights[hit.field.key] ??= [];
    }
    for (const at of findOccurrences(hit.field.text.toLowerCase(), token)) {
      list.push({start: at, end: at + token.length});
    }
  }
  const sortRanges = (list?: HighlightRange[]): void => {
    list?.sort((a, b) => a.start - b.start || a.end - b.end);
  };
  for (const key of ['title', 'summary', 'show', 'body', 'text', 'tags'] as const) sortRanges(highlights[key]);
  for (const list of Object.values(highlights.rows ?? {})) sortRanges(list);
  return {score, highlights};
}

export function buildSearchHits(
  query: string,
  episodes: Episode[],
  entries: Entry[]
): SearchHit[] {
  const tokens = tokenize(query);
  if (!tokens.length) return [];

  const units = buildTimelineUnits(buildTimeline(episodes, entries));
  const hits: SearchHit[] = [];
  for (const unit of units) {
    const match = matchUnit(unit, tokens);
    if (!match) continue;
    hits.push({
      key: unit.key ?? `${unit.kind}:${unit.timestamp}`,
      unit,
      highlights: match.highlights,
      score: match.score,
      timestamp: unit.timestamp,
    });
  }
  return hits.sort(
    (a, b) => b.score - a.score || b.timestamp - a.timestamp || a.key.localeCompare(b.key)
  );
}
