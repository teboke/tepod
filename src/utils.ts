import type {Entry} from './types';

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = hours ? String(minutes).padStart(2, '0') : String(minutes);
  return `${hours ? `${hours}:` : ''}${mm}:${String(secs).padStart(2, '0')}`;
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
const ENTRIES_KEY = `${PROGRESS_PREFIX}:entries`;

export function progressKey(episodeId: string): string {
  return `${PROGRESS_PREFIX}:${episodeId}:t`;
}

// 新增条目存本地：读取失败一律降级为空列表，不阻塞主页
export function readEntries(): Entry[] {
  try {
    const raw = localStorage.getItem(ENTRIES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Entry[]) : [];
  } catch {
    return [];
  }
}

export function writeEntries(entries: Entry[]): void {
  try {
    localStorage.setItem(ENTRIES_KEY, JSON.stringify(entries));
  } catch {
    // 隐私模式或配额超限时静默降级，内存状态仍然可用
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
