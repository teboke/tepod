<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onMounted, ref} from 'vue';
import type {Caption, Episode} from '../types';
import {useAudioPlayer} from '../composables/useAudioPlayer';
import {useMediaSession} from '../composables/useMediaSession';
import {useWakeLock} from '../composables/useWakeLock';
import {translationMode} from '../translationMode';
import CaptionSearchSheet from './CaptionSearchSheet.vue';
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
  exitLoop();
  player.seek(time);
  followResumeToken.value++;
}
function onSeekAndPlay(time: number): void {
  exitLoop();
  player.seekAndPlay(time);
  followResumeToken.value++;
}
function onSkip(delta: number): void {
  exitLoop();
  player.skip(delta);
  followResumeToken.value++;
}

// 单句循环：锁住一句字幕的起止时间；点字幕可换句，拖动/快进则退出循环。
const loopIndex = ref<number | null>(null);
const loopActive = computed(() => loopIndex.value !== null);
function setLoopCaption(index: number | null): void {
  loopIndex.value = index;
  const caption = index === null ? null : props.captions[index];
  player.setLoop(caption ? {start: caption.start, end: caption.end} : null);
}
function exitLoop(): void {
  if (loopIndex.value !== null) setLoopCaption(null);
}
function onToggleLoop(): void {
  if (loopIndex.value !== null) {
    setLoopCaption(null);
    return;
  }
  const index = activeIndex.value;
  if (index < 0) return;
  setLoopCaption(index);
  player.seek(props.captions[index].start);
  followResumeToken.value++;
}
function onCaptionSeek(time: number): void {
  if (loopIndex.value !== null) {
    const index = findCaptionIndex(time);
    if (index >= 0) {
      setLoopCaption(index);
      player.seekAndPlay(props.captions[index].start);
      followResumeToken.value++;
      return;
    }
  }
  onSeekAndPlay(time);
}

const media = useMediaSession(
  episodeRef,
  player.audioEl,
  player.currentTime,
  player.playing,
  onSeek
);

// 搜索由播放器入口唤起，面板打开期间冻结字幕自动跟随，避免背景在遮罩下滚动。
const query = ref('');
const captionSearchOpen = ref(false);
function onCaptionSelect(time: number): void {
  captionSearchOpen.value = false;
  query.value = '';
  onCaptionSeek(time);
}

const chapters = computed(() => props.episode.chapters);
const captions = computed(() => props.captions);
const canLoop = computed(() => activeIndex.value >= 0);

// 二分查找定位当前字幕：取 start 已过、且最靠近当前时间的一句。
// 不再用 end+容差判断——Whisper 真实对齐后句间有真实停顿（最长10秒），
// 停顿期间保持上一句，直到下一句开始才切换，避免译文面板闪回占位符。
function findCaptionIndex(time: number): number {
  const list = captions.value;
  let low = 0;
  let high = list.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (list[middle].start <= time + 0.02) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}
const activeIndex = computed(() => findCaptionIndex(player.currentTime.value));

// 循环期间锁定译文与原文高亮，避免句尾停顿期间闪到下一句
const activeCaption = computed<Caption | null>(() => {
  if (loopIndex.value !== null) return captions.value[loopIndex.value] ?? null;
  return activeIndex.value >= 0 ? captions.value[activeIndex.value] : null;
});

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
  // 侧滑/系统返回等离开场景兜底保存进度
  window.addEventListener('pagehide', saveOnLeave);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('keydown', onKeydown);
  await nextTick();
  media.setup();
});

onBeforeUnmount(() => {
  saveOnLeave();
  player.stopTicker();
  window.removeEventListener('pagehide', saveOnLeave);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <div class="player-view">
    <div class="bottom-dock">
      <TranslationPanel v-if="translationMode === 'panel'" :caption="activeCaption" />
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
        :loop-active="loopActive"
        :can-loop="canLoop"
        @search="captionSearchOpen = true"
        @set:speed="player.applySpeed"
        @toggle:loop="onToggleLoop"
        @toggle="player.togglePlay"
        @seek="onSeek"
        @set:sleep="player.setSleep"
      />
    </div>

    <TranscriptView
      :chapters="chapters"
      :captions="captions"
      :loading="captionsLoading"
      :speakers="episode.meta.speakers"
      :active-caption-id="activeCaption?.id ?? null"
      :follow-enabled="!captionSearchOpen"
      :follow-resume-token="followResumeToken"
      :marked-times="markedTimes"
      :inline-translation="translationMode === 'inline'"
      @seek="onCaptionSeek"
      @mark="onMark"
    />

    <CaptionSearchSheet
      v-if="captionSearchOpen"
      v-model:query="query"
      :captions="captions"
      :chapters="chapters"
      :speakers="episode.meta.speakers"
      :loading="captionsLoading"
      @close="captionSearchOpen = false"
      @select="onCaptionSelect"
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
