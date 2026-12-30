<script setup lang="ts">
// 主题预览：两张按 iPhone 17 Pro（393×852）固定比例缩小的真实画面，跨设备完全一致
import {computed, onMounted, ref} from 'vue';
import {deriveAccentColors, type ThemePalette} from '../theme';
import {loadThemePreviewEpisode, type ThemePreviewEpisode} from '../themePreviewData';
import PlayerBar from './PlayerBar.vue';
import ThemePreviewHome from './ThemePreviewHome.vue';
import TranscriptView from './TranscriptView.vue';
import TranslationPanel from './TranslationPanel.vue';

const props = defineProps<{colors: ThemePalette['colors']}>();

const episode = ref<ThemePreviewEpisode | null>(null);
onMounted(async () => {
  episode.value = await loadThemePreviewEpisode();
});

// 逻辑屏幕与固定缩略宽度：不随窗口或设备视口变化
const SCREEN_WIDTH = 393;
const PREVIEW_WIDTH = 155;
const SCALE = PREVIEW_WIDTH / SCREEN_WIDTH;

// 与主应用同一套派生逻辑，保证预览里的说话人色、链接色与主色同步
const derived = computed(() => deriveAccentColors(props.colors.accent, props.colors.bg));
const paletteVars = computed(() => ({
  '--pv-bg': props.colors.bg,
  '--pv-panel': props.colors.panel,
  '--pv-bright': props.colors.bright,
  '--pv-accent': props.colors.accent,
  '--pv-gold': derived.value.gold,
  '--pv-link': derived.value.link,
  ...Object.fromEntries(
    derived.value.speakers.map((color, index) => [`--pv-speaker-${index + 1}`, color]),
  ),
}));
</script>

<template>
  <div class="theme-preview-row" :style="paletteVars" aria-hidden="true">
    <div class="theme-preview">
      <span class="theme-preview-caption">主页</span>
      <div class="preview-shot">
        <div class="preview-screen mobile-layout" :style="{transform: `scale(${SCALE})`}">
          <ThemePreviewHome />
        </div>
      </div>
    </div>

    <div class="theme-preview">
      <span class="theme-preview-caption">播放页</span>
      <div class="preview-shot">
        <div class="preview-screen mobile-layout" :style="{transform: `scale(${SCALE})`}">
          <template v-if="episode">
            <TranscriptView
              :chapters="episode.episode.chapters"
              :captions="episode.captions"
              :loading="false"
              :speakers="episode.episode.meta.speakers"
              :active-caption-id="episode.captions[0]?.id ?? null"
              :follow-enabled="false"
              :follow-resume-token="0"
              :marked-times="[]"
            />
            <div class="bottom-dock">
              <TranslationPanel :caption="episode.captions[0] ?? null" />
              <PlayerBar
                :playing="false"
                :loading="false"
                :current-time="episode.captions[0]?.start ?? 0"
                :duration="episode.episode.meta.duration"
                :speed="1"
                :sleep-mode="0"
                :sleep-remaining="0"
                :title="episode.episode.meta.title"
                :episode-id="episode.episode.meta.id"
                :loop-active="false"
                :can-loop="true"
              />
            </div>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>
