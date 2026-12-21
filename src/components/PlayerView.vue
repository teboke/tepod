<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onMounted, ref} from 'vue';
import type {Caption, Episode} from '../types';
import {useAudioPlayer} from '../composables/useAudioPlayer';
import {useMediaSession} from '../composables/useMediaSession';
import {useWakeLock} from '../composables/useWakeLock';
import PlayerBar from './PlayerBar.vue';
import TranslationPanel from './TranslationPanel.vue';
import TranscriptView from './TranscriptView.vue';

const props = defineProps<{
  episode: Episode;
  audioSrc: string;
  captions: Caption[];
  captionsLoading: boolean;
  markedTimes: number[];
}>();

const emit = defineEmits<{mark: [at: number]}>();
function onMark(at: number): void {
  emit('mark', at);
}

const episodeRef = computed(() => props.episode);
const player = useAudioPlayer(episodeRef);
// 模板中的 ref 必须是顶层绑定，嵌套路径不会被 Vue 解析
const audioEl = player.audioEl;
useWakeLock(player.playing);

// 主动跳转即恢复跟随，不额外增加可见控件。
const followResumeToken = ref(0);
function onSeek(time: number): void {
  player.seek(time);
  followResumeToken.value++;
}
function onSeekAndPlay(time: number): void {
  player.seekAndPlay(time);
  followResumeToken.value++;
}
function onSkip(delta: number): void {
  player.skip(delta);
  followResumeToken.value++;
}

const media = useMediaSession(
  episodeRef,
  player.audioEl,
  player.currentTime,
  player.playing,
  onSeek
);

const query = ref('');
const searchVisible = ref(true);
const searchFocused = ref(false);
// 搜索栏收起意味着用户正在向下阅读字幕，播放器进入低干扰状态。
const readingFocus = computed(() => !searchVisible.value);
let lastScrollY = 0;

// 搜索栏随滚动方向显隐。定位基准已与搜索栏状态解耦（见 TranscriptView 的
// stickyTopInset），因此程序化字幕跟随同样能触发收起，且不会让定位失准。
function onScroll(): void {
  const y = window.scrollY;
  const delta = y - lastScrollY;
  if (delta > 4 && !searchFocused.value) searchVisible.value = false;
  else if (delta < -4) searchVisible.value = true;
  lastScrollY = y;
}

// .tools 的真实高度：章节头吸顶偏移与滑出位移都据此推导，避免手写常量与实际布局漂移
const toolsEl = ref<HTMLElement | null>(null);
const toolsStyle = ref<Record<string, string>>({});
let toolsObserver: ResizeObserver | null = null;
function syncToolsHeight(): void {
  const el = toolsEl.value;
  if (el) toolsStyle.value = {'--tools-h': `${el.getBoundingClientRect().height}px`};
}

const chapters = computed(() => props.episode.chapters);
const captions = computed(() => props.captions);

// 二分查找定位当前字幕：取 start 已过、且最靠近当前时间的一句。
// 不再用 end+容差判断——Whisper 真实对齐后句间有真实停顿（最长10秒），
// 停顿期间保持上一句，直到下一句开始才切换，避免译文面板闪回占位符。
const activeIndex = computed(() => {
  const list = captions.value;
  let low = 0;
  let high = list.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (list[middle].start <= player.currentTime.value + 0.02) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
});

const activeCaption = computed<Caption | null>(() =>
  activeIndex.value >= 0 ? captions.value[activeIndex.value] : null
);

function onKeydown(event: KeyboardEvent): void {
  const target = event.target as HTMLElement;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

  if (event.code === 'Space') {
    event.preventDefault();
    player.togglePlay();
  } else if (event.code === 'ArrowLeft') {
    event.preventDefault();
    onSkip(-5);
  } else if (event.code === 'ArrowRight') {
    event.preventDefault();
    onSkip(5);
  }
}

function saveOnLeave(): void {
  player.saveProgress();
}

// 移动端 PWA 切后台或被系统回收时 pagehide 不一定触发，visibilitychange 更可靠
function onVisibilityChange(): void {
  if (document.visibilityState === 'hidden') player.saveProgress();
  player.onVisibilityChange();
}

onMounted(async () => {
  player.duration.value = props.episode.meta.duration;
  window.scrollTo({top: 0});
  lastScrollY = 0;
  // 侧滑/系统返回等离开场景兜底保存进度
  window.addEventListener('pagehide', saveOnLeave);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('keydown', onKeydown);
  window.addEventListener('scroll', onScroll, {passive: true});
  await nextTick();
  syncToolsHeight();
  toolsObserver = new ResizeObserver(syncToolsHeight);
  if (toolsEl.value) toolsObserver.observe(toolsEl.value);
  media.setup();
});

onBeforeUnmount(() => {
  saveOnLeave();
  player.stopTicker();
  window.removeEventListener('pagehide', saveOnLeave);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  window.removeEventListener('keydown', onKeydown);
  window.removeEventListener('scroll', onScroll);
  toolsObserver?.disconnect();
});
</script>

<template>
  <div
    class="player-view"
    :class="{'search-off': !searchVisible, 'reading-focus': readingFocus}"
    :style="toolsStyle"
  >
    <div class="bottom-dock">
      <TranslationPanel :caption="activeCaption" />
      <PlayerBar
        :playing="player.playing.value"
        :loading="player.loading.value"
        :current-time="player.currentTime.value"
        :duration="player.duration.value"
        :speed="player.speed.value"
        :sleep-mode="player.sleepMode.value"
        :sleep-remaining="player.sleepRemaining.value"
        :title="episode.meta.title"
        :episode-id="episode.meta.id"
        @set:speed="player.applySpeed"
        @toggle="player.togglePlay"
        @seek="onSeek"
        @set:sleep="player.setSleep"
      />
    </div>

    <div class="tools" ref="toolsEl">
      <div class="search-wrap">
        <svg class="search-icon" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-4.5-4.5" />
        </svg>
        <input
          v-model="query"
          type="search"
          placeholder="搜索字幕…"
          @focus="searchFocused = true"
          @blur="searchFocused = false"
        />
        <span class="hint">点字幕即播 · 句尾标记 · 空格暂停 · 方向键前后 5 秒</span>
      </div>
    </div>

    <TranscriptView
      :chapters="chapters"
      :captions="captions"
      :loading="captionsLoading"
      :speakers="episode.meta.speakers"
      :active-caption-id="activeCaption?.id ?? null"
      :query="query"
      :follow-enabled="!searchFocused"
      :follow-resume-token="followResumeToken"
      :marked-times="markedTimes"
      @seek="onSeekAndPlay"
      @mark="onMark"
    />

    <audio
      ref="audioEl"
      :src="audioSrc"
      preload="metadata"
      @timeupdate="player.onTimeUpdate"
      @play="player.onPlay"
      @playing="player.onPlaying"
      @waiting="player.onWaiting"
      @pause="player.onPause"
      @loadedmetadata="player.onLoadedMetadata"
      @error="player.onError"
      @seeked="player.saveProgress"
      @ended="player.onEnded"
    />
  </div>
</template>
