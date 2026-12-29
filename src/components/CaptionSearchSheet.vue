<script setup lang="ts">
import {computed, ref} from 'vue';
import {useSearchModal} from '../composables/useSearchModal';
import {buildCaptionHits, type CaptionHit} from '../search';
import type {Caption, Chapter, Speaker} from '../types';
import {formatTime, renderHighlightHtml} from '../utils';

// 内容页字幕搜索：与主页共用 modal 外壳、输入行与交互行为，只替换结果列表。
// 结果按章节分组、预览 5 条并可展开，点击即跳播该句并关闭面板。
const props = defineProps<{
  query: string;
  captions: Caption[];
  chapters: Chapter[];
  speakers: Speaker[];
  loading: boolean;
}>();
const emit = defineEmits<{
  'update:query': [value: string];
  close: [];
  select: [time: number];
}>();

const PREVIEW_LIMIT = 5;
const SPEAKER_TONE_COUNT = 6;
const queryModel = computed({
  get: () => props.query,
  set: (value: string) => emit('update:query', value),
});

const inputEl = ref<HTMLInputElement | null>(null);
const panelEl = ref<HTMLElement | null>(null);
const allHits = computed(() => buildCaptionHits(props.query, props.captions));

function toneClass(name: string): string {
  const index = props.speakers.findIndex((speaker) => speaker.name === name);
  return index < 0 ? '' : `speaker-tone-${(index % SPEAKER_TONE_COUNT) + 1}`;
}

interface Group {
  key: string;
  label: string;
  hits: CaptionHit[];
  total: number;
}
const groups = computed<Group[]>(() => {
  const byChapter = new Map<string, CaptionHit[]>();
  for (const chapter of props.chapters) byChapter.set(chapter.id, []);
  const loose: CaptionHit[] = [];
  for (const hit of allHits.value) {
    const chapter = props.chapters.find(
      (item) => hit.caption.start >= item.start && hit.caption.start < item.end
    );
    if (chapter) byChapter.get(chapter.id)!.push(hit);
    else loose.push(hit);
  }
  const list = props.chapters.map((chapter) => ({
    key: chapter.id,
    label: chapter.title,
    hits: byChapter.get(chapter.id) ?? [],
    total: byChapter.get(chapter.id)?.length ?? 0,
  }));
  if (loose.length) list.push({key: 'loose', label: '其他', hits: loose, total: loose.length});
  return list
    .filter((group) => group.total > 0)
    .map((group): Group => ({
      key: group.key,
      label: group.label,
      total: group.total,
      hits: group.hits.slice(0, expanded.value.has(group.key) ? group.hits.length : PREVIEW_LIMIT),
    }));
});

const visibleHits = computed<CaptionHit[]>(() => groups.value.flatMap((group) => group.hits));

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
} = useSearchModal<CaptionHit>({
  query: queryModel,
  inputEl,
  panelEl,
  visibleHits,
  // 与主页同口径：顶部留白锚定在顶部标题区（内容页为吸顶章节头）下方
  anchorBottom: () => {
    const appEl = document.querySelector<HTMLElement>('.app');
    const appPadTop = appEl ? parseFloat(getComputedStyle(appEl).paddingTop) || 0 : 0;
    return appPadTop + (document.querySelector<HTMLElement>('.chapter-head')?.offsetHeight ?? 0);
  },
  onLeave: () => emit('close'),
  onCommit: (hit) => emit('select', hit.caption.start),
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
        aria-label="搜索本集字幕"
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
            v-model="queryModel"
            type="search"
            placeholder="搜本集字幕原文或译文"
            aria-label="搜索本集字幕"
            autocomplete="off"
            spellcheck="false"
            @compositionstart="onCompositionStart"
            @compositionend="onCompositionEnd"
          />
          <button
            v-if="queryModel"
            type="button"
            class="search-clear"
            aria-label="清除搜索词"
            @click="clearQuery"
          >清除</button>
        </div>

        <div class="search-results">
          <p class="sr-only" aria-live="polite">{{ trimmedQuery ? `找到 ${allHits.length} 条字幕` : '' }}</p>
          <p v-if="!trimmedQuery" class="search-hint search-hint--empty">
            <span class="search-hint-main">搜本集字幕原文与译文</span>
            <span class="search-hint-sub">空格分隔多个词 · 点结果即跳播</span>
          </p>
          <template v-else>
            <p v-if="loading" class="search-hint">正在加载字幕…</p>
            <p v-else-if="!allHits.length" class="search-hint">
              在本集字幕中没有找到“{{ trimmedQuery }}”
            </p>
            <section v-for="group in groups" :key="group.key" class="search-group">
              <p class="search-group-head">{{ group.label }} · {{ group.total }}</p>
              <div
                v-for="hit in group.hits"
                :key="hit.caption.id"
                class="search-hit caption-hit"
                :class="{active: visibleHits[activeIndex] === hit}"
              >
                <button type="button" class="caption-hit-main" @click="emit('select', hit.caption.start)">
                  <span class="caption-hit-head">
                    <span class="caption-hit-speaker" :class="toneClass(hit.caption.speaker)">
                      {{ hit.caption.speaker }}
                    </span>
                    <span class="caption-hit-stamp">{{ formatTime(hit.caption.start) }}</span>
                  </span>
                  <span class="caption-hit-text" v-html="renderHighlightHtml(hit.caption.text, hit.textHighlights)"></span>
                  <span
                    v-if="hit.caption.translation"
                    class="caption-hit-translation"
                    v-html="renderHighlightHtml(hit.caption.translation, hit.translationHighlights)"
                  ></span>
                </button>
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
      </div>
    </div>
    </Transition>
  </Teleport>
</template>
