<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, ref, watch} from 'vue';
import type {Caption, Chapter, Speaker} from '../types';
import {formatTime, highlightHtml} from '../utils';
import {useOutsideClick} from '../composables/useOutsideClick';

const props = defineProps<{
  chapters: Chapter[];
  captions: Caption[];
  loading: boolean;
  speakers: Speaker[];
  activeCaptionId: string | null;
  query: string;
  followEnabled: boolean;
  markedTimes: number[];
}>();
const emit = defineEmits<{seek: [time: number]; mark: [time: number]}>();
const markedSet = computed(() => new Set(props.markedTimes));

const container = ref<HTMLElement | null>(null);
const pickerOpen = ref(false);
const pickerStyle = ref({left: '0px', top: '0px', width: '0px'});
const openChapterId = ref<string | null>(null);

const SPEAKER_TONE_COUNT = 6;

// 话题颜色由主题调色板决定，数据里的 color 仅作兼容字段，不再直接注入样式
function toneClass(name: string): string {
  const index = props.speakers.findIndex((speaker) => speaker.name === name);
  return index < 0 ? '' : `speaker-tone-${(index % SPEAKER_TONE_COUNT) + 1}`;
}

const filtered = computed(() => {
  const term = props.query.trim().toLowerCase();
  return props.chapters
    .map((chapter) => ({
      ...chapter,
      items: props.captions.filter(
        (caption) =>
          caption.start >= chapter.start &&
          caption.start < chapter.end &&
          (!term || caption.text.toLowerCase().includes(term))
      ),
    }))
    .filter((chapter) => chapter.items.length > 0);
});

const activeChapterId = computed(() => {
  if (!props.activeCaptionId) return null;
  const caption = props.captions.find((item) => item.id === props.activeCaptionId);
  if (!caption) return null;
  return props.chapters.find(
    (chapter) => caption.start >= chapter.start && caption.start < chapter.end
  )?.id ?? null;
});

function openPicker(event: MouseEvent, chapterId: string) {
  if (pickerOpen.value && openChapterId.value === chapterId) {
    closePicker();
    return;
  }
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  pickerStyle.value = {
    left: `${rect.left}px`,
    top: `${rect.bottom + 6}px`,
    width: `${rect.width}px`,
  };
  openChapterId.value = chapterId;
  pickerOpen.value = true;
}

function closePicker() {
  pickerOpen.value = false;
  openChapterId.value = null;
}

function scrollToChapter(chapter: Chapter) {
  const element = container.value?.querySelector<HTMLElement>(
    `[data-chapter-id="${chapter.id}"]`
  );
  if (element) {
    const top = element.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({top, behavior: 'smooth'});
  }
  emit('seek', chapter.start);
  closePicker();
}

useOutsideClick(container, closePicker, ['.chapter-picker', '.chapter-head']);

let unmounted = false;

watch(
  () => props.activeCaptionId,
  async (id) => {
    if (!id || !props.followEnabled || unmounted) return;
    await nextTick();
    if (unmounted) return;
    const element = document.querySelector<HTMLElement>(`[data-caption-id="${id}"]`);
    if (!element) return;
    const offset = element.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.38;
    const behavior: ScrollBehavior = window.innerWidth <= 760 ? 'instant' : 'smooth';
    window.scrollTo({top: Math.max(0, offset), behavior});
  }
);

onBeforeUnmount(() => {
  unmounted = true;
});
</script>

<template>
  <div ref="container" class="transcript">
    <section v-for="chapter in filtered" :key="chapter.id" :data-chapter-id="chapter.id" class="chapter">
      <button
        class="chapter-head"
        :class="{open: pickerOpen && openChapterId === chapter.id}"
        @click="openPicker($event, chapter.id)"
      >
        <span class="chapter-number">{{ chapter.id.replace('ch', '') }}</span>
        <h2>{{ chapter.title }}</h2>
        <span class="chapter-time">{{ formatTime(chapter.start) }}</span>
        <svg class="chapter-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5" /></svg>
      </button>
      <div
        v-for="caption in chapter.items"
        :key="caption.id"
        class="caption"
        :class="{active: caption.id === activeCaptionId}"
        :data-caption-id="caption.id"
      >
        <button type="button" class="caption-main" @click="emit('seek', caption.start)">
          <span class="speaker" :class="toneClass(caption.speaker)">
            {{ caption.speaker }}
          </span>
          <span class="stamp">{{ formatTime(caption.start) }}</span>
          <span class="text" v-html="highlightHtml(caption.text, query)"></span>
        </button>
        <button
          type="button"
          class="caption-mark"
          :class="{'is-marked': markedSet.has(caption.start)}"
          :aria-label="markedSet.has(caption.start) ? `已标记 ${formatTime(caption.start)}，再点可新增标记` : `标记 ${formatTime(caption.start)}`"
          @click="emit('mark', caption.start)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1" />
            <circle cx="12" cy="12" r="3.5" />
          </svg>
        </button>
      </div>
    </section>
    <p v-if="props.loading" class="empty">正在加载字幕…</p>
    <p v-else-if="!filtered.length" class="empty">No captions match “{{ query }}”.</p>
  </div>

  <Teleport to="body">
    <div v-if="pickerOpen" class="chapter-picker" :style="pickerStyle">
      <button
        v-for="chapter in chapters"
        :key="chapter.id"
        class="chapter-picker-row"
        :class="{current: chapter.id === activeChapterId}"
        @click="scrollToChapter(chapter)"
      >
        <span class="num">{{ chapter.id.replace('ch', '') }}</span>
        <span class="name">{{ chapter.title }}</span>
        <span class="at">{{ formatTime(chapter.start) }}</span>
      </button>
    </div>
  </Teleport>
</template>
