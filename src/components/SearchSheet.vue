<script setup lang="ts">
import {computed, ref} from 'vue';
import {useSearchModal} from '../composables/useSearchModal';
import {buildSearchHits, type SearchHit} from '../search';
import {searchQuery} from '../searchState';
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
const PREVIEW_LIMIT = 5;
const SCOPE_FIELDS = '节目标题、摘要、来源、笔记和待办';

const inputEl = ref<HTMLInputElement | null>(null);
const panelEl = ref<HTMLElement | null>(null);

const allHits = computed(() => buildSearchHits(searchQuery.value, props.episodes, props.entries));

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

const {
  visible,
  settled,
  activeIndex,
  expanded,
  topGap,
  sheetHeight,
  trimmedQuery,
  onCompositionStart,
  onCompositionEnd,
  onKeydown,
  toggleGroup,
  clearQuery,
  focusInput,
  requestClose,
  onLeaveDone,
} = useSearchModal<SearchHit>({
  query: searchQuery,
  inputEl,
  panelEl,
  visibleHits,
  anchorBottom: () => {
    const appEl = document.querySelector<HTMLElement>('.app');
    const appPadTop = appEl ? parseFloat(getComputedStyle(appEl).paddingTop) || 0 : 0;
    return document.querySelector<HTMLElement>('.library-head')?.getBoundingClientRect().bottom ?? appPadTop;
  },
  onLeave: () => emit('close'),
  onCommit: (hit) => primaryAction(hit.unit),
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
