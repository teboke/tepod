<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref} from 'vue';
import type {SleepMode} from '../types';
import {useOutsideClick} from '../composables/useOutsideClick';
import {useFavorites} from '../composables/useFavorites';
import {vibrate} from '../haptics';
import {formatTime} from '../utils';
import BookmarkIcon from './BookmarkIcon.vue';

const props = defineProps<{
  playing: boolean;
  loading: boolean;
  currentTime: number;
  duration: number;
  speed: number;
  sleepMode: SleepMode;
  sleepRemaining: number;
  title: string;
  episodeId: string;
  loopActive: boolean;
  canLoop: boolean;
}>();

// 收藏是模块级单例，播放器只读状态并切换；主页头部 tab 与列表即时同步
const favorites = useFavorites();

const emit = defineEmits<{
  toggle: [];
  'toggle:loop': [];
  search: [];
  seek: [time: number];
  'set:speed': [value: number];
  'set:sleep': [value: SleepMode];
}>();

type MenuName = 'speed' | 'sleep';

const speedOptions = [0.75, 1, 1.25, 1.5, 2];
const sleepOptions: {label: string; value: SleepMode}[] = [
  {label: '关闭', value: 0},
  {label: '15分', value: 15},
  {label: '30分', value: 30},
  {label: '60分', value: 60},
  {label: '播完本集', value: 'end'},
];

const root = ref<HTMLElement | null>(null);
const dragging = ref(false);
const previewTime = ref(0);
const openMenu = ref<MenuName | null>(null);

const displayTime = computed(() => (dragging.value ? previewTime.value : props.currentTime));
const progressPercent = computed(() =>
  props.duration ? (displayTime.value / props.duration) * 100 : 0
);
const previewLabel = computed(
  () => `${formatTime(previewTime.value)} / ${formatTime(props.duration)}`
);
const bubbleLeft = computed(() => `clamp(44px, ${progressPercent.value}%, calc(100% - 44px))`);
const sleepActive = computed(() => props.sleepMode !== 0);
const sleepLabel = computed(() => {
  if (props.sleepMode === 'end') return '播完';
  if (props.sleepMode === 0) return '';
  return `${Math.ceil(props.sleepRemaining / 60)}分`;
});

// 菜单浮层与触发按钮视为内部，其余位置（含播放器内空白）点击即关闭
useOutsideClick(
  root,
  () => {
    openMenu.value = null;
  },
  [],
  ['.mp-pop', '.mp-anchor > button']
);

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && openMenu.value) {
    event.stopPropagation();
    openMenu.value = null;
  }
}
onMounted(() => document.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));

function onProgressInput(event: Event): void {
  previewTime.value = Number((event.target as HTMLInputElement).value);
  dragging.value = true;
}

function onProgressChange(event: Event): void {
  emit('seek', Number((event.target as HTMLInputElement).value));
  dragging.value = false;
}

function toggleMenu(name: MenuName): void {
  openMenu.value = openMenu.value === name ? null : name;
}

function chooseSpeed(value: number): void {
  emit('set:speed', value);
  openMenu.value = null;
}

function chooseSleep(value: SleepMode): void {
  emit('set:sleep', value);
  openMenu.value = null;
}

function onToggleFavorite(): void {
  favorites.toggle(props.episodeId);
  vibrate('tick');
}
</script>

<template>
  <div class="player-stack" ref="root">
    <div class="progress-float" :class="{faded: playing && !dragging, dragging}">
      <div v-if="dragging" class="progress-bubble" :style="{left: bubbleLeft}">
        {{ previewLabel }}
      </div>
      <input
        class="mp-progress"
        type="range"
        min="0"
        :max="duration || 1"
        :value="displayTime"
        :style="{'--progress': `${progressPercent}%`}"
        aria-label="Playback progress"
        @input="onProgressInput"
        @change="onProgressChange"
      />
    </div>

    <div class="mini-player" :class="{'menu-open': openMenu !== null}">
      <div class="mp-left">
        <button
          type="button"
          class="mp-icon mp-loop"
          :class="{active: loopActive}"
          :disabled="!canLoop"
          :aria-label="loopActive ? '关闭单句循环' : '单句循环'"
          :aria-pressed="loopActive"
          title="单句循环"
          @click="emit('toggle:loop')"
        >单</button>
        <div class="mp-anchor">
          <button
            class="mp-speed"
            :class="{active: speed !== 1}"
            title="Playback speed"
            aria-label="Playback speed"
            @click="toggleMenu('speed')"
          >{{ speed }}×</button>
          <div v-if="openMenu === 'speed'" class="mp-pop mp-pop-left">
            <button
              v-for="option in speedOptions"
              :key="option"
              :class="{on: speed === option}"
              @click="chooseSpeed(option)"
            >{{ option.toFixed(2) }}×</button>
          </div>
        </div>
      </div>

      <div class="mp-center">
        <div class="mp-meta">
          <div class="mp-title-row">
            <span class="mp-title">{{ title }}</span>
            <button
              type="button"
              class="mp-fav"
              :class="{active: favorites.isFavorite(props.episodeId)}"
              :aria-label="favorites.isFavorite(props.episodeId) ? '取消收藏' : '收藏这期'"
              :aria-pressed="favorites.isFavorite(props.episodeId)"
              @click="onToggleFavorite"
            >
              <BookmarkIcon />
            </button>
          </div>
        </div>
        <button
          class="mp-play"
          :aria-label="loading ? 'Loading' : playing ? 'Pause' : 'Play'"
          :aria-busy="loading"
          :disabled="loading"
          @click="emit('toggle')"
        >
          <svg v-if="loading" class="ic-spinner" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
          </svg>
          <svg v-else-if="!playing" class="ic-fill" viewBox="0 0 24 24"><path d="M7 4l14 8-14 8z" /></svg>
          <svg v-else class="ic-fill" viewBox="0 0 24 24"><path d="M6 4h4v16H6zm8 0h4v16h-4z" /></svg>
        </button>
      </div>

      <div class="mp-right">
        <button
          type="button"
          class="mp-icon mp-search"
          title="搜索本集字幕"
          aria-label="搜索本集字幕"
          @click="emit('search')"
        >
          <svg class="ic" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M16.5 7A7 7 0 1 0 16.2 15.8" />
            <path d="M16.4 15.6l4.1 4.4" />
          </svg>
        </button>
        <div class="mp-anchor">
          <button
            class="mp-icon mp-sleep"
            :class="{active: sleepActive}"
            title="Sleep timer"
            :aria-label="sleepLabel ? `Sleep ${sleepLabel}` : 'Sleep timer'"
            @click="toggleMenu('sleep')"
          >
            <svg class="ic" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              <path d="M16 4h4l-4 4h4" />
            </svg>
            <span v-if="sleepLabel" class="mp-sleep-badge">{{ sleepLabel }}</span>
          </button>
          <div v-if="openMenu === 'sleep'" class="mp-pop">
            <button
              v-for="option in sleepOptions"
              :key="String(option.value)"
              :class="{on: sleepMode === option.value}"
              @click="chooseSleep(option.value)"
            >{{ option.label }}</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
