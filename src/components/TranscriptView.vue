<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import type {Caption, Chapter, Speaker} from '../types';
import {formatTime, scrollDeltaForCaption, splitTranslationAnnotations, stickyCaptionTopInset} from '../utils';
import {useScrollLock} from '../composables/useScrollLock';
import ChevronIcon from './ChevronIcon.vue';

const props = defineProps<{
  chapters: Chapter[];
  captions: Caption[];
  loading: boolean;
  speakers: Speaker[];
  activeCaptionId: string | null;
  followEnabled: boolean;
  followResumeToken: number;
  markedTimes: number[];
  inlineTranslation?: boolean;
}>();
const emit = defineEmits<{seek: [time: number]; mark: [time: number]}>();
const markedSet = computed(() => new Set(props.markedTimes));

const activeIndex = computed(() =>
  props.activeCaptionId
    ? props.captions.findIndex((caption) => caption.id === props.activeCaptionId)
    : -1
);
const activeStart = computed(() =>
  activeIndex.value >= 0 ? props.captions[activeIndex.value].start : null
);

const container = ref<HTMLElement | null>(null);
const pickerOpen = ref(false);
const openChapterId = ref<string | null>(null);

const SPEAKER_TONE_COUNT = 6;

// 话题颜色由主题调色板决定，数据里的 color 仅作兼容字段，不再直接注入样式
function toneClass(name: string): string {
  const index = props.speakers.findIndex((speaker) => speaker.name === name);
  return index < 0 ? '' : `speaker-tone-${(index % SPEAKER_TONE_COUNT) + 1}`;
}

// 正文始终展示全量字幕；搜索由顶部输入框驱动的 modal 承载，不再就地过滤
const filtered = computed(() => {
  return props.chapters
    .map((chapter) => ({
      ...chapter,
      items: props.captions.filter(
        (caption) => caption.start >= chapter.start && caption.start < chapter.end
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

function openPicker(chapterId: string) {
  if (pickerOpen.value && openChapterId.value === chapterId) {
    closePicker();
    return;
  }
  openChapterId.value = chapterId;
  pickerOpen.value = true;
}

function closePicker() {
  pickerOpen.value = false;
  openChapterId.value = null;
}

// 章节菜单打开时锁住背景滚动，避免下拉菜单脱离吸顶章节头悬在正文上
const {lock: lockScroll, unlock: unlockScroll} = useScrollLock(() => '.chapter-picker');
watch(pickerOpen, (open) => (open ? lockScroll() : unlockScroll()));

function scrollToChapter(chapter: Chapter) {
  const element = container.value?.querySelector<HTMLElement>(
    `[data-chapter-id="${chapter.id}"]`
  );
  if (element) {
    const top = element.getBoundingClientRect().top + window.scrollY;
    programmaticScrollUntil = performance.now() + AUTO_SCROLL_LOCK_MS;
    window.scrollTo({top, behavior: 'smooth'});
  }
  emit('seek', chapter.start);
  closePicker();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && pickerOpen.value) {
    event.stopPropagation();
    closePicker();
  }
}

let unmounted = false;

const FOLLOW_PAUSE_MS = 4000;
const AUTO_SCROLL_LOCK_MS = 800;
const SCROLL_MARGIN = 24;
const STICKY_HEAD_GAP = 12;
const INSTANT_SCROLL_PX = 80;
const SCROLL_TWEEN_MS = 180;
let manualScrollUntil = 0;
let programmaticScrollUntil = 0;

// 当前行已在舒适可视区内时不滚动；用户手动滑动后短暂让出控制权。
// 顶部基准 = 章节栏吸顶后的下沿；静止位与吸顶位一致，直接取实测 top 避免重复写死安全区常量。
function stickyTopInset(element: HTMLElement): number {
  const chapter = element.closest('.chapter');
  const chapterBar = chapter?.querySelector<HTMLElement>('.chapter-bar');
  const chapterHead = chapter?.querySelector<HTMLElement>('.chapter-head');
  return stickyCaptionTopInset({
    topOffset: chapterBar?.getBoundingClientRect().top ?? 0,
    chapterHeadHeight: chapterHead?.offsetHeight ?? 0,
    breathingSpace: STICKY_HEAD_GAP,
  });
}

function bottomInset(): number {
  const dock = document.querySelector<HTMLElement>('.bottom-dock');
  return (dock?.offsetHeight ?? 0) + 12;
}

function onUserTouch(): void {
  manualScrollUntil = performance.now() + FOLLOW_PAUSE_MS;
}

function onWindowScroll(): void {
  if (performance.now() < programmaticScrollUntil) return;
  manualScrollUntil = performance.now() + FOLLOW_PAUSE_MS;
}

function scrollByWithTween(delta: number): void {
  const distance = Math.abs(delta);
  if (distance < INSTANT_SCROLL_PX || distance > window.innerHeight) {
    window.scrollBy({top: delta, behavior: 'instant'});
    return;
  }
  const startY = window.scrollY;
  const startedAt = performance.now();
  const step = (now: number) => {
    if (unmounted) return;
    const progress = Math.min(1, (now - startedAt) / SCROLL_TWEEN_MS);
    const eased = 1 - Math.pow(1 - progress, 3);
    window.scrollTo({top: startY + delta * eased, behavior: 'instant'});
    if (progress < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function followActiveCaption(id = props.activeCaptionId): void {
  if (!id || !props.followEnabled || pickerOpen.value || unmounted) return;
  if (performance.now() < manualScrollUntil || performance.now() < programmaticScrollUntil) return;
  const element = document.querySelector<HTMLElement>(`[data-caption-id="${id}"]`);
  if (!element) return;

  const rect = element.getBoundingClientRect();
  const bottomLimit = window.innerHeight - bottomInset();

  const delta = scrollDeltaForCaption(
    rect,
    stickyTopInset(element),
    bottomLimit,
    SCROLL_MARGIN
  );
  if (delta === 0) return;

  programmaticScrollUntil = performance.now() + AUTO_SCROLL_LOCK_MS;
  scrollByWithTween(delta);
}

watch(
  () => props.activeCaptionId,
  async (id) => {
    if (!id || !props.followEnabled || pickerOpen.value || unmounted) return;
    if (performance.now() < manualScrollUntil) return;
    await nextTick();
    followActiveCaption(id);
  }
);

watch(
  () => props.followResumeToken,
  async () => {
    manualScrollUntil = 0;
    await nextTick();
    followActiveCaption();
  }
);

onMounted(() => {
  // 内容页挂载时会滚回顶部，不能把这次程序化滚动误判成用户接管。
  programmaticScrollUntil = performance.now() + AUTO_SCROLL_LOCK_MS;
  window.addEventListener('touchstart', onUserTouch, {passive: true});
  window.addEventListener('scroll', onWindowScroll, {passive: true});
  window.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
  unmounted = true;
  window.removeEventListener('touchstart', onUserTouch);
  window.removeEventListener('scroll', onWindowScroll);
  window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <div ref="container" class="transcript">
    <section v-for="chapter in filtered" :key="chapter.id" :data-chapter-id="chapter.id" class="chapter">
      <div class="chapter-bar" :class="{open: pickerOpen && openChapterId === chapter.id}">
        <button class="chapter-head" @click="openPicker(chapter.id)">
          <span class="chapter-number">{{ chapter.id.replace('ch', '') }}</span>
          <h2>{{ chapter.title }}</h2>
          <span class="chapter-time">{{ formatTime(chapter.start) }}</span>
          <ChevronIcon class="chapter-caret" direction="down" />
        </button>
        <div v-if="pickerOpen && openChapterId === chapter.id" class="chapter-picker">
          <button
            v-for="item in chapters"
            :key="item.id"
            class="chapter-picker-row"
            :class="{current: item.id === activeChapterId}"
            @click="scrollToChapter(item)"
          >
            <span class="num">{{ item.id.replace('ch', '') }}</span>
            <span class="name">{{ item.title }}</span>
            <span class="at">{{ formatTime(item.start) }}</span>
          </button>
        </div>
      </div>
      <div
        v-for="caption in chapter.items"
        :key="caption.id"
        class="caption"
        :class="{
          active: caption.id === activeCaptionId,
          past: activeStart !== null && caption.start < activeStart,
        }"
        :data-caption-id="caption.id"
      >
        <button type="button" class="caption-main" @click="emit('seek', caption.start)">
          <span class="speaker" :class="toneClass(caption.speaker)">
            {{ caption.speaker }}
          </span>
          <span class="stamp">{{ formatTime(caption.start) }}</span>
          <span class="text">{{ caption.text }}</span>
          <span v-if="props.inlineTranslation && caption.translation" class="inline-translation">
            <template v-for="(part, index) in splitTranslationAnnotations(caption.translation)" :key="index"><span :class="{anno: part.anno}">{{ part.text }}</span></template>
          </span>
        </button>
        <button
          type="button"
          class="caption-mark"
          :class="{'is-marked': markedSet.has(caption.start)}"
          :aria-label="markedSet.has(caption.start) ? `已标记 ${formatTime(caption.start)}，再点可查看笔记` : `标记 ${formatTime(caption.start)}`"
          @click="emit('mark', caption.start)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 4h8v16l-4-3-4 3z" />
          </svg>
        </button>
      </div>
    </section>
    <p v-if="props.loading" class="empty">正在加载字幕…</p>
    <p v-else-if="!filtered.length" class="empty">暂无字幕</p>
  </div>

  <Teleport to="body">
    <div v-if="pickerOpen" class="picker-backdrop" @click="closePicker" />
  </Teleport>
</template>
