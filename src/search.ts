import type {Entry, Episode, NoteEntry} from './types';

// 主页搜索：只索引 UI 提示承诺的范围——节目标题/摘要、笔记、待办，不含栏目名。
// 纯函数，不碰 favorites、不发事件、不读 DOM；组件只负责渲染与跳转。

export interface HighlightRange {
  start: number; // 相对 snippet 的字符下标，含起始省略号计数
  end: number; // 不含
}

interface ResultBase {
  key: string;
  field: string; // 命中的字段标签，供 UI 显示
  snippet: string; // 纯文本，前后可能带 …
  ranges: HighlightRange[]; // 相对 snippet 的命中区间
  score: number;
  timestamp: number;
}

export type SearchResult =
  | (ResultBase & {kind: 'episode'; episode: Episode})
  | (ResultBase & {kind: 'note'; entry: NoteEntry})
  | (ResultBase & {kind: 'todo-group'; entryId: string; groupTitle: string})
  | (ResultBase & {
      kind: 'todo-item';
      entryId: string;
      itemId: string;
      groupTitle: string;
      done: boolean; // 与主页待办共用完成态视觉：结果里只读展示，不做原地勾选
    });

// 字段层级：0 最优，数值越小越靠前
interface Field {
  label: string;
  rank: number;
  text: string;
}

const BOUNDARY = /[\s\p{P}]/u;
const ASCII_WORD = /[a-z0-9]/i;
const ASCII_LETTER = /[a-z]/i;

// 空查询返回空 token 列表；AND 语义要求每个 token 都有命中
export function tokenize(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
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

interface Hit {
  field: Field;
  index: number;
  quality: number;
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

// 从主命中位置截取片段，并标出片段内所有 token 的出现区间
function makeSnippet(text: string, primaryIndex: number, tokens: string[]): {
  snippet: string;
  ranges: HighlightRange[];
} {
  const maxTokenLen = Math.max(...tokens.map((t) => t.length));
  const start = Math.max(0, primaryIndex - 16);
  const end = Math.min(text.length, primaryIndex + maxTokenLen + 40);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  const core = text.slice(start, end);
  const snippet = prefix + core + suffix;
  const lowerCore = core.toLowerCase();
  const ranges: HighlightRange[] = [];

  for (const token of tokens) {
    for (const at of findOccurrences(lowerCore, token)) {
      ranges.push({start: at + prefix.length, end: at + token.length + prefix.length});
    }
  }
  ranges.sort((a, b) => a.start - b.start || a.end - b.end);
  return {snippet, ranges};
}

// 对一个候选的所有字段完成 AND 匹配、打分、片段提取；失败返回 null
function evaluate(fields: Field[], tokens: string[]): {
  field: string;
  snippet: string;
  ranges: HighlightRange[];
  score: number;
} | null {
  let score = 0;
  const hits: Hit[] = [];
  for (const token of tokens) {
    const hit = bestHit(token, fields);
    if (!hit) return null;
    score += 100 - hit.field.rank * 30 + hit.quality;
    hits.push(hit);
  }
  // 主命中：rank 最小，同级取 quality 最高，再同级按 token 顺序（hits 已按 token 顺序）
  let primary = hits[0];
  for (const hit of hits) {
    if (
      hit.field.rank < primary.field.rank ||
      (hit.field.rank === primary.field.rank && hit.quality > primary.quality)
    ) {
      primary = hit;
    }
  }
  const {snippet, ranges} = makeSnippet(primary.field.text, primary.index, tokens);
  return {field: primary.field.label, snippet, ranges, score};
}

function episodeTimestamp(episode: Episode): number {
  return episode.meta.date ? new Date(episode.meta.date).getTime() || 0 : 0;
}

export function buildSearchResults(
  query: string,
  episodes: Episode[],
  entries: Entry[]
): SearchResult[] {
  const tokens = tokenize(query);
  if (!tokens.length) return [];

  const results: SearchResult[] = [];

  for (const episode of episodes) {
    const fields: Field[] = [
      {label: '标题', rank: 0, text: episode.meta.title},
      {label: '摘要', rank: 1, text: episode.meta.summary ?? ''},
    ];
    const found = evaluate(fields, tokens);
    if (found) {
      results.push({
        kind: 'episode',
        key: `ep:${episode.meta.id}`,
        episode,
        field: found.field,
        snippet: found.snippet,
        ranges: found.ranges,
        score: found.score,
        timestamp: episodeTimestamp(episode),
      });
    }
  }

  for (const entry of entries) {
    if (entry.kind === 'note') {
      const fields: Field[] = [
        {label: '笔记标题', rank: 0, text: entry.title},
        {label: '笔记正文', rank: 1, text: entry.body},
      ];
      const found = evaluate(fields, tokens);
      if (found) {
        results.push({
          kind: 'note',
          key: `note:${entry.id}`,
          entry,
          field: found.field,
          snippet: found.snippet,
          ranges: found.ranges,
          score: found.score,
          timestamp: entry.createdAt,
        });
      }
      continue;
    }

    // 待办分组名只索引非空标题；分组名命中与子项命中拆成不同变体
    if (entry.title.trim()) {
      const found = evaluate([{label: '待办分组', rank: 0, text: entry.title}], tokens);
      if (found) {
        results.push({
          kind: 'todo-group',
          key: `todo-group:${entry.id}`,
          entryId: entry.id,
          groupTitle: entry.title,
          field: found.field,
          snippet: found.snippet,
          ranges: found.ranges,
          score: found.score,
          timestamp: entry.createdAt,
        });
      }
    }
    // 子项是可搜索的一等公民：只索引非空文本，空行不进结果
    for (const item of entry.items) {
      if (!item.text.trim()) continue;
      const found = evaluate([{label: '待办', rank: 1, text: item.text}], tokens);
      if (found) {
        results.push({
          kind: 'todo-item',
          key: `todo-item:${item.id}`,
          entryId: entry.id,
          itemId: item.id,
          groupTitle: entry.title,
          done: item.done,
          field: found.field,
          snippet: found.snippet,
          ranges: found.ranges,
          score: found.score,
          timestamp: entry.createdAt,
        });
      }
    }
  }

  return results.sort(
    (a, b) => b.score - a.score || b.timestamp - a.timestamp || a.key.localeCompare(b.key)
  );
}
