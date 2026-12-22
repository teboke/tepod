<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import {buildSearchResults, type SearchResult} from '../search';
import {searchQuery} from '../searchState';
import {isComposing, shouldCommitOnEnter, type CompositionLike} from '../signatureStorage';
import type {Entry, Episode} from '../types';
import CheckIcon from './CheckIcon.vue';

const props = defineProps<{episodes: Episode[]; entries: Entry[]}>();
const emit = defineEmits<{
  close: [];
  select: [id: string];
  edit: [id: string, itemId?: string];
}>();

type GroupKey = 'episode' | 'note' | 'todo';
const expanded = ref<Set<GroupKey>>(new Set());
const activeIndex = ref(-1);
const inputEl = ref<HTMLInputElement | null>(null);
const panelEl = ref<HTMLElement | null>(null);
const visible = ref(true);
const sheetHeight = ref(0);
const topGap = ref(72);
// blur 只在入场结束后才加：动画期间改带 blur 元素的 opacity 会每帧重合成，真机掉帧
const settled = ref(false);
let focusTimer = 0;

// 输入法组合态：选字期的方向键与 Enter 让给输入法，不触发跳转
let composing = false;
let compositionEndedAt: number | null = null;
function onCompositionStart(): void {
  composing = true;
}
function onCompositionEnd(): void {
  composing = false;
  compositionEndedAt = Date.now();
}

const allResults = computed(() => buildSearchResults(searchQuery.value, props.episodes, props.entries));
const trimmedQuery = computed(() => searchQuery.value.trim());
const overThreshold = computed(() => allResults.value.length > 50);

const SCOPE_FIELDS = '节目标题、栏目、摘要、笔记和待办';

interface Group {
  key: GroupKey;
  label: string;
  results: SearchResult[];
  total: number;
}
const groups = computed<Group[]>(() => {
  const byKey = (key: GroupKey, label: string, kinds: SearchResult['kind'][]): Group => {
    const list = allResults.value.filter((r) => kinds.includes(r.kind));
    return {key, label, results: list.slice(0, expanded.value.has(key) ? list.length : 5), total: list.length};
  };
  return [
    byKey('episode', '节目', ['episode']),
    byKey('note', '笔记', ['note']),
    byKey('todo', '待办', ['todo-group', 'todo-item']),
  ].filter((g) => g.total > 0);
});

// 键盘导航所见的扁平列表：与渲染顺序一致，只含展开后真正可见的条目
const visibleResults = computed(() => groups.value.flatMap((g) => g.results));

function segments(result: SearchResult): {text: string; hit: boolean}[] {
  const out: {text: string; hit: boolean}[] = [];
  let pos = 0;
  for (const range of result.ranges) {
    if (range.start > pos) out.push({text: result.snippet.slice(pos, range.start), hit: false});
    out.push({text: result.snippet.slice(range.start, range.end), hit: true});
    pos = range.end;
  }
  if (pos < result.snippet.length) out.push({text: result.snippet.slice(pos), hit: false});
  return out;
}

function toggleGroup(key: GroupKey): void {
  const next = new Set(expanded.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  expanded.value = next;
}

function clearQuery(): void {
  searchQuery.value = '';
  activeIndex.value = -1;
  // 清空是面板内操作，此时动画早已结束，可以立即聚焦
  void nextTick(() => inputEl.value?.focus());
}

// 进场动画结束后再聚焦：避开系统键盘动画与面板动画叠加的窗口
function focusInput(): void {
  if (focusTimer) window.clearTimeout(focusTimer);
  settled.value = true;
  void nextTick(() => inputEl.value?.focus());
}

// 先播离场动画，结束后再通知父组件卸载，避免硬切
function requestClose(): void {
  if (!visible.value) return;
  visible.value = false;
}
function onLeaveDone(): void {
  emit('close');
}

function openResult(result: SearchResult): void {
  if (result.kind === 'episode') emit('select', result.episode.meta.id);
  else if (result.kind === 'note') emit('edit', result.entry.id);
  else if (result.kind === 'todo-group') emit('edit', result.entryId);
  else emit('edit', result.entryId, result.itemId);
}

function onKeydown(event: KeyboardEvent): void {
  const like = event as KeyboardEvent & CompositionLike;
  if (event.key === 'Escape') {
    if (isComposing(like)) return;
    event.preventDefault();
    requestClose();
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (isComposing(like)) return;
    if (!visibleResults.value.length) return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const current = activeIndex.value < 0 ? (step > 0 ? -1 : 0) : activeIndex.value;
    activeIndex.value = (current + step + visibleResults.value.length) % visibleResults.value.length;
    return;
  }
  if (event.key === 'Enter') {
    if (!shouldCommitOnEnter(like, composing, Date.now(), compositionEndedAt)) return;
    const target = visibleResults.value[activeIndex.value];
    if (!target) return;
    event.preventDefault();
    openResult(target);
  }
}

// 查询变化后旧的高亮下标失效，重置导航位置
watch(searchQuery, () => {
  activeIndex.value = -1;
  expanded.value = new Set();
});

// 顶部留白锚定到 header 实际底部：按视口比例猜会压住标题，且安全区/机型一变就失准。
// 键盘弹起后 visualViewport 变矮，留白自动压缩，宁可让 header 露不全也要保住面板高度。
function syncViewport(): void {
  const vv = window.visualViewport;
  const viewportH = vv?.height ?? window.innerHeight;
  const appEl = document.querySelector<HTMLElement>('.app');
  const headEl = document.querySelector<HTMLElement>('.library-head');
  const appPadTop = appEl ? parseFloat(getComputedStyle(appEl).paddingTop) || 0 : 0;
  const headH = headEl?.getBoundingClientRect().height ?? 0;
  const desiredGap = appPadTop + headH + 12;
  // 面板保底 200px + 底部 16px：视口被键盘压矮时从这里反推留白上限
  const gap = Math.min(desiredGap, Math.max(12, viewportH - 216));
  topGap.value = Math.max(12, gap);
  sheetHeight.value = Math.max(160, Math.min(viewportH - topGap.value - 16, 560));
}

// iOS Safari 上 body{overflow:hidden} 挡不住触摸滚动，必须在 touchmove 阶段拦截。
// 搜索结果列表自身的滚动要放行，输入区内的触摸（移动光标）也不拦。
function blockBackgroundScroll(event: TouchEvent): void {
  const target = event.target as HTMLElement | null;
  const results = panelEl.value?.querySelector('.search-results');
  if (results?.contains(target) || target?.closest('.search-field')) return;
  event.preventDefault();
}

watch(
  () => allResults.value.length,
  () => nextTick(() => panelEl.value?.querySelector('.search-results')?.scrollTo({top: 0}))
);

onMounted(() => {
  syncViewport();
  window.visualViewport?.addEventListener('resize', syncViewport);
  window.visualViewport?.addEventListener('scroll', syncViewport);
  document.addEventListener('touchmove', blockBackgroundScroll, {passive: false});
  document.body.classList.add('search-open');
  // 兜底：入场动画未触发 transitionend 时也要聚焦
  focusTimer = window.setTimeout(focusInput, 360);
});

onBeforeUnmount(() => {
  if (focusTimer) window.clearTimeout(focusTimer);
  window.visualViewport?.removeEventListener('resize', syncViewport);
  window.visualViewport?.removeEventListener('scroll', syncViewport);
  document.removeEventListener('touchmove', blockBackgroundScroll);
  document.body.classList.remove('search-open');
});
</script>

<template>
  <Teleport to="body">
    <Transition name="search-pop" appear @after-enter="focusInput" @after-leave="onLeaveDone">
    <div
      v-if="visible"
      class="search-backdrop"
      :class="{'is-settled': settled}"
      :style="{'--search-top-gap': `${topGap}px`}"
      @click.self="requestClose"
    >
      <div
        ref="panelEl"
        class="search-panel"
        role="dialog"
        aria-modal="true"
        aria-label="搜索主页内容"
        :style="{maxHeight: `${sheetHeight}px`}"
        @keydown="onKeydown"
      >
        <div class="search-field">
          <svg class="search-field-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M16.5 7A7 7 0 1 0 16.2 15.8" />
            <path d="M16.4 15.6l4.1 4.4" />
          </svg>
          <input
            ref="inputEl"
            v-model="searchQuery"
            type="search"
            placeholder="试试「宜家」"
            aria-label="搜索主页内容"
            autocomplete="off"
            spellcheck="false"
            @compositionstart="onCompositionStart"
            @compositionend="onCompositionEnd"
          />
          <button
            v-if="searchQuery"
            type="button"
            class="search-clear"
            aria-label="清除搜索词"
            @click="clearQuery"
          >清除</button>
        </div>

        <div class="search-results">
          <p v-if="!trimmedQuery" class="search-hint search-hint--empty">
            <span class="search-hint-main">搜节目标题、摘要、笔记、待办</span>
            <span class="search-hint-sub">空格分隔多个词</span>
          </p>
          <template v-else>
            <p v-if="overThreshold" class="search-warning">结果太多，换个更具体的词</p>
            <p v-else-if="!allResults.length" class="search-hint">
              在{{ SCOPE_FIELDS }}中没有找到“{{ trimmedQuery }}”
            </p>
            <section v-for="group in groups" :key="group.key" class="search-group">
              <p class="search-group-head">{{ group.label }} · {{ group.total }}</p>
              <button
                v-for="(result, index) in group.results"
                :key="result.key"
                type="button"
                class="search-result"
                :class="{
                  active: visibleResults[index] && visibleResults.indexOf(result) === activeIndex,
                  'is-done': result.kind === 'todo-item' && result.done,
                }"
                @click="openResult(result)"
              >
                <!-- 待办子项的小字显示所属清单名；todo-group 的 snippet 本身就是清单名，不重复标注 -->
                <span
                  v-if="result.kind !== 'todo-group'"
                  class="search-result-field"
                >{{ result.kind === 'todo-item' ? result.groupTitle : result.field }}</span>
                <span class="search-result-line">
                  <!-- 待办沿用主页的勾选方框：只读展示完成态，勾选仍到编辑页操作 -->
                  <span
                    v-if="result.kind === 'todo-item'"
                    class="search-result-check"
                    :class="{'is-done': result.done}"
                    aria-hidden="true"
                  ><CheckIcon /></span>
                  <span class="search-result-snippet">
                    <template v-for="(seg, i) in segments(result)" :key="i">
                      <mark v-if="seg.hit">{{ seg.text }}</mark>
                      <template v-else>{{ seg.text }}</template>
                    </template>
                  </span>
                </span>
              </button>
              <button
                v-if="group.total > group.results.length"
                type="button"
                class="search-more"
                @click="toggleGroup(group.key)"
              >
                查看全部 {{ group.total }} 条
              </button>
              <button v-else-if="expanded.has(group.key)" type="button" class="search-more" @click="toggleGroup(group.key)">
                收起
              </button>
            </section>
          </template>
        </div>
      </div>
    </div>
    </Transition>
  </Teleport>
</template>
