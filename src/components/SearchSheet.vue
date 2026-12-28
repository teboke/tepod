<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import {buildSearchHits, type SearchHit} from '../search';
import {searchQuery} from '../searchState';
import {isComposing, shouldCommitOnEnter, type CompositionLike} from '../signatureStorage';
import {buildVocabUnits, type TimelineUnit} from '../timeline';
import type {Entry, Episode} from '../types';
import TimelineUnitView from './TimelineUnit.vue';

// modal 只做筛选容器：展示的是主页时间线的同一批单元，
// 模板、样式与动作全部来自 TimelineUnit，不另造搜索结果视图。
const props = defineProps<{episodes: Episode[]; entries: Entry[]}>();
const emit = defineEmits<{
  close: [];
  select: [id: string, start?: number];
  toggle: [entryId: string, itemId: string];
  edit: [id: string, itemId?: string];
  vocab: [];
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

const allHits = computed(() => buildSearchHits(searchQuery.value, props.episodes, props.entries));
const trimmedQuery = computed(() => searchQuery.value.trim());
// 唯一的展示上限：每组预览条数；展开按钮与可见条数都由此推导
const PREVIEW_LIMIT = 5;

const SCOPE_FIELDS = '节目标题、摘要、来源、笔记和待办';

function groupOf(unit: TimelineUnit): GroupKey {
  if (unit.kind === 'episode') return 'episode';
  if (unit.kind === 'linked-note' || unit.kind === 'loose-note') return 'note';
  return 'todo';
}

interface Group {
  key: GroupKey;
  label: string;
  hits: SearchHit[];
  total: number;
}
const groups = computed<Group[]>(() => {
  const byKey = (key: GroupKey, label: string): Group => {
    const list = allHits.value.filter((hit) => groupOf(hit.unit) === key);
    return {
      key,
      label,
      hits: list.slice(0, expanded.value.has(key) ? list.length : PREVIEW_LIMIT),
      total: list.length,
    };
  };
  return [byKey('episode', '节目'), byKey('note', '笔记'), byKey('todo', '待办')].filter(
    (g) => g.total > 0
  );
});

// 键盘导航所见的扁平列表：与渲染顺序一致，只含展开后真正可见的条目
const visibleHits = computed(() => groups.value.flatMap((g) => g.hits));

// 底栏入口只显示计数，真正的列表由生词本页渲染
const vocabCount = computed(() => buildVocabUnits(props.episodes, props.entries).length);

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
  // 离场动画结束后清空：下次打开是干净状态，不残留上次的词
  searchQuery.value = '';
  emit('close');
}

// Enter 触发单元的主动作，与主页点击该单元的主入口一致
function primaryAction(unit: TimelineUnit): void {
  switch (unit.kind) {
    case 'episode':
      emit('select', unit.episode.meta.id);
      break;
    case 'linked-note':
    case 'loose-note':
      emit('edit', unit.entry.id);
      break;
    case 'todo-row':
      emit('edit', unit.row.entryId, unit.row.item.id);
      break;
    case 'todo-group':
    case 'linked-group':
      emit('edit', unit.entryId);
      break;
    case 'todo-empty':
      emit('edit', unit.entry.id);
      break;
  }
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
    if (!visibleHits.value.length) return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const current = activeIndex.value < 0 ? (step > 0 ? -1 : 0) : activeIndex.value;
    activeIndex.value = (current + step + visibleHits.value.length) % visibleHits.value.length;
    return;
  }
}

// Enter 只由搜索框持有：面板内按钮的 Enter 交还其原生激活，避免被导航 activeIndex 劫持
function onInputEnter(event: KeyboardEvent): void {
  const like = event as KeyboardEvent & CompositionLike;
  if (!shouldCommitOnEnter(like, composing, Date.now(), compositionEndedAt)) return;
  const target = visibleHits.value[activeIndex.value];
  if (!target) return;
  event.preventDefault();
  primaryAction(target.unit);
}

// 查询变化后旧的高亮下标与滚动位置失效，统一由查询这个唯一来源重置
watch(searchQuery, () => {
  activeIndex.value = -1;
  expanded.value = new Set();
  void nextTick(() => panelEl.value?.querySelector('.search-results')?.scrollTo({top: 0}));
});

// 键盘导航跟随可见区：只滚动结果容器，不牵动页面
watch(activeIndex, () => {
  void nextTick(() => {
    const results = panelEl.value?.querySelector<HTMLElement>('.search-results');
    const active = results?.querySelector<HTMLElement>('.search-hit.active');
    if (!results || !active) return;
    const r = results.getBoundingClientRect();
    const a = active.getBoundingClientRect();
    if (a.top < r.top) results.scrollTop -= r.top - a.top + 8;
    else if (a.bottom > r.bottom) results.scrollTop += a.bottom - r.bottom + 8;
  });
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

let background: HTMLElement | null = null;

onMounted(() => {
  // modal 打开时让背景整体 inert：焦点与读屏都留在面板内，兑现 aria-modal
  background = document.querySelector<HTMLElement>('.app');
  background?.setAttribute('inert', '');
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
  background?.removeAttribute('inert');
  background = null;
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
            @keydown.enter="onInputEnter"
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
          <p class="sr-only" aria-live="polite">{{ trimmedQuery ? `找到 ${allHits.length} 条结果` : '' }}</p>
          <p v-if="!trimmedQuery" class="search-hint search-hint--empty">
            <span class="search-hint-main">搜节目标题、摘要、来源、笔记、待办</span>
            <span class="search-hint-sub">空格分隔多个词</span>
          </p>
          <template v-else>
            <p v-if="!allHits.length" class="search-hint">
              在{{ SCOPE_FIELDS }}中没有找到“{{ trimmedQuery }}”
            </p>
            <section v-for="group in groups" :key="group.key" class="search-group">
              <p class="search-group-head">{{ group.label }} · {{ group.total }}</p>
              <div
                v-for="hit in group.hits"
                :key="hit.key"
                class="search-hit"
                :class="{active: visibleHits[activeIndex] === hit}"
              >
                <TimelineUnitView
                  :unit="hit.unit"
                  :highlights="hit.highlights"
                  show-source
                  @select="(id, start) => emit('select', id, start)"
                  @toggle="(id, itemId) => emit('toggle', id, itemId)"
                  @edit="(id, itemId) => emit('edit', id, itemId)"
                />
              </div>
              <button
                v-if="group.total > group.hits.length"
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
        <button type="button" class="search-vocab-entry" @click="emit('vocab')">
          <span>前往生词本</span>
          <span class="search-vocab-entry-count">{{ vocabCount }}</span>
        </button>
      </div>
    </div>
    </Transition>
  </Teleport>
</template>
