<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onMounted, ref} from 'vue';
import type {Caption} from './types';
import {useAudioPlayer} from './composables/useAudioPlayer';
import {useEpisode} from './composables/useEpisode';
import {useMediaSession} from './composables/useMediaSession';
import {useWakeLock} from './composables/useWakeLock';
import PlayerBar from './components/PlayerBar.vue';
import TranslationPanel from './components/TranslationPanel.vue';
import TranscriptView from './components/TranscriptView.vue';

const {episode, chapters, captions, load} = useEpisode();
const player = useAudioPlayer(episode);
// 模板中的 ref 必须是顶层绑定，嵌套路径不会被 Vue 解析
const audioEl = player.audioEl;
useWakeLock(player.playing);
const media = useMediaSession(
  episode,
  player.audioEl,
  player.currentTime,
  player.playing,
  player.seek
);

const query = ref('');
const searchVisible = ref(true);
const searchFocused = ref(false);
let lastScrollY = 0;

function onScroll(): void {
  const y = window.scrollY;
  const delta = y - lastScrollY;
  if (delta > 4 && !searchFocused.value) searchVisible.value = false;
  else if (delta < -4) searchVisible.value = true;
  lastScrollY = y;
}

// 二分查找定位当前播放的字幕，容差覆盖句尾的短暂间隙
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
  return found >= 0 && player.currentTime.value <= list[found].end + 0.4 ? found : -1;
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
    player.skip(-5);
  } else if (event.code === 'ArrowRight') {
    event.preventDefault();
    player.skip(5);
  }
}

onMounted(async () => {
  window.addEventListener('keydown', onKeydown);
  lastScrollY = window.scrollY;
  window.addEventListener('scroll', onScroll, {passive: true});
  const loaded = await load();
  player.duration.value = loaded.meta.duration;
  await nextTick();
  media.setup();
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  window.removeEventListener('scroll', onScroll);
});
</script>

<template>
  <div class="app" :class="{'search-off': !searchVisible}">
    <template v-if="episode">
      <div class="bottom-dock">
        <TranslationPanel :caption="activeCaption" />
        <PlayerBar
          :playing="player.playing.value"
          :current-time="player.currentTime.value"
          :duration="player.duration.value"
          :speed="player.speed.value"
          :sleep-minutes="player.sleepMinutes.value"
          :show="episode.meta.show"
          :title="episode.meta.title"
          @set:speed="player.applySpeed"
          @toggle="player.togglePlay"
          @seek="player.seek"
          @set:sleep="player.setSleep"
        />
      </div>

      <div class="tools">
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
          <span class="hint">点字幕即播 · 空格暂停 · 方向键前后 5 秒</span>
        </div>
      </div>

      <TranscriptView
        :chapters="chapters"
        :captions="captions"
        :speakers="episode.meta.speakers"
        :active-caption-id="activeCaption?.id ?? null"
        :query="query"
        :follow-enabled="!searchFocused"
        @seek="player.seekAndPlay"
      />

      <audio
        ref="audioEl"
        :src="episode.meta.audioSrc"
        preload="metadata"
        @timeupdate="player.onTimeUpdate"
        @play="player.onPlay"
        @pause="player.onPause"
        @loadedmetadata="player.onLoadedMetadata"
        @seeked="player.saveProgress"
        @ended="player.onPause"
      />
    </template>
  </div>
</template>
