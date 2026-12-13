<script setup lang="ts">
import {computed, ref} from 'vue';
import {useOutsideClick} from '../composables/useOutsideClick';

const props = defineProps<{
  playing: boolean;
  loading: boolean;
  currentTime: number;
  duration: number;
  speed: number;
  sleepMinutes: number;
  title: string;
}>();

const emit = defineEmits<{
  toggle: [];
  seek: [time: number];
  'set:speed': [value: number];
  'set:sleep': [minutes: number];
}>();

type MenuName = 'speed' | 'sleep';

const speedOptions = [0.75, 1, 1.25, 1.5, 2];
const sleepOptions = [0, 15, 30, 60];

const root = ref<HTMLElement | null>(null);
const dragging = ref(false);
const previewTime = ref(0);
const openMenu = ref<MenuName | null>(null);

const displayTime = computed(() => (dragging.value ? previewTime.value : props.currentTime));
const progressPercent = computed(() =>
  props.duration ? (displayTime.value / props.duration) * 100 : 0
);

useOutsideClick(root, () => {
  openMenu.value = null;
});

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

function chooseSleep(minutes: number): void {
  emit('set:sleep', minutes);
  openMenu.value = null;
}

function sleepText(minutes: number): string {
  return minutes === 0 ? '关闭' : `${minutes}分`;
}
</script>

<template>
  <div class="player-stack" ref="root">
    <div class="progress-float" :class="{faded: playing && !dragging}">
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

    <div class="mini-player">
      <div class="mp-left">
        <div class="mp-anchor">
          <button
            class="mp-speed"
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
          <span class="mp-title">{{ title }}</span>
        </div>
        <button
          class="mp-play"
          :aria-label="loading ? 'Loading' : playing ? 'Pause' : 'Play'"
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
        <div class="mp-anchor">
          <button
            class="mp-icon"
            :class="{active: sleepMinutes > 0}"
            title="Sleep timer"
            :aria-label="sleepMinutes > 0 ? `Sleep ${sleepMinutes} min` : 'Sleep timer'"
            @click="toggleMenu('sleep')"
          >
            <svg class="ic" viewBox="0 0 24 24">
              <path d="M14 15.5A6 6 0 1 1 7 6.2a4.6 4.6 0 0 0 7 9.3z" />
              <path d="M16 5h3l-3 3h3" />
              <path d="M19 10h2l-2 2h2" />
            </svg>
          </button>
          <div v-if="openMenu === 'sleep'" class="mp-pop">
            <button
              v-for="option in sleepOptions"
              :key="option"
              :class="{on: sleepMinutes === option}"
              @click="chooseSleep(option)"
            >{{ sleepText(option) }}</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
