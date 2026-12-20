<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import type {Caption, Chapter, Speaker} from '../types';
import {
  formatTime,
  highlightHtml,
  matchCaption,
  scrollDeltaForCaption,
  stickyCaptionTopInset,
} from '../utils';
import {useOutsideClick} from '../composables/useOutsideClick';
import ChevronIcon from './ChevronIcon.vue';

const props = defineProps<{
  chapters: Chapter[];
  captions: Caption[];
  loading: boolean;
  speakers: Speaker[];
  activeCaptionId: string | null;
  query: string;
  followEnabled: boolean;
  followResumeToken: number;
  markedTimes: number[];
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
const pickerStyle = ref({left: '0px', top: '0px', width: '0px'});
const openChapterId = ref<string | null>(null);

const SPEAKER_TONE_COUNT = 6;

// 话题颜色由主题调色板决定，数据里的 color 仅作兼容字段，不再直接注入样式
function toneClass(name: string): string {
  const index = props.speakers.findIndex((speaker) => speaker.name === name);
  return index < 0 ? '' : `speaker-tone-${(index % SPEAKER_TONE_COUNT) + 1}`;
}

const filtered = computed(() => {
  return props.chapters
    .map((chapter) => ({
      ...chapter,
      items: props.captions.filter(
        (caption) =>
          caption.start >= chapter.start &&
          caption.start < chapter.end &&
          matchCaption(caption, props.query)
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
    programmaticScrollUntil = performance.now() + AUTO_SCROLL_LOCK_MS;
    window.scrollTo({top, behavior: 'smooth'});
  }
  emit('seek', chapter.start);
  closePicker();
}

useOutsideClick(container, closePicker, ['.chapter-picker', '.chapter-head']);

let unmounted = false;

const FOLLOW_PAUSE_MS = 4000;
const AUTO_SCROLL_LOCK_MS = 800;
const SCROLL_MARGIN = 24;
const STICKY_HEAD_GAP = 12;
const INSTANT_SCROLL_PX = 80;
const SCROLL_TWEEN_MS = 180;
let manualScrollUntil = 0;
let programmaticScrollUntil = 0;

function cssPixel(name: string): number {
  const value = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(value) ? value : 0;
}

// 当前行已在舒适可视区内时不滚动；用户手动滑动后短暂让出控制权。
// 顶部基准 = 章节头吸顶后的下沿。搜索栏收起时章节头上移补位，基准随之去掉
// 工具条与搜索间距；传入滚动结束后预期的搜索栏状态，避免滚动途中基准漂移。
function stickyTopInset(element: HTMLElement, searchVisibleAtRest: boolean): number {
  const tools = document.querySelector<HTMLElement>('.tools');
  const chapterHead = element.closest('.chapter')?.querySelector<HTMLElement>('.chapter-head');
  return stickyCaptionTopInset({
    topOffset: cssPixel('--safe-top') + cssPixel('--app-pad-top'),
    toolsHeight: tools?.offsetHeight ?? 0,
    searchGap: cssPixel('--search-gap'),
    chapterHeadHeight: chapterHead?.offsetHeight ?? 0,
    breathingSpace: STICKY_HEAD_GAP,
    searchVisible: searchVisibleAtRest,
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
  if (!id || !props.followEnabled || unmounted) return;
  if (performance.now() < manualScrollUntil || performance.now() < programmaticScrollUntil) return;
  const element = document.querySelector<HTMLElement>(`[data-caption-id="${id}"]`);
  if (!element) return;

  const rect = element.getBoundingClientRect();
  const bottomLimit = window.innerHeight - bottomInset();

  // 先按当前搜索栏状态判断是否越界：向上修正会让搜索栏展开，向下则收起。
  // 再用滚动结束后的基准计算实际位移，避免滚到一半基准变化。
  const searchVisibleNow = !document
    .querySelector('.player-view')
    ?.classList.contains('search-off');
  const probe = scrollDeltaForCaption(
    rect,
    stickyTopInset(element, searchVisibleNow),
    bottomLimit,
    SCROLL_MARGIN
  );
  if (probe === 0) return;
  const searchVisibleAtRest = probe < 0;
  const delta = scrollDeltaForCaption(
    rect,
    stickyTopInset(element, searchVisibleAtRest),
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
    if (!id || !props.followEnabled || unmounted) return;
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
});

onBeforeUnmount(() => {
  unmounted = true;
  window.removeEventListener('touchstart', onUserTouch);
  window.removeEventListener('scroll', onWindowScroll);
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
        <ChevronIcon class="chapter-caret" direction="down" />
      </button>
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
          <span class="text" v-html="highlightHtml(caption.text, query)"></span>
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
