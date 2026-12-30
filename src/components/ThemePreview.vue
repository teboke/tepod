<script setup lang="ts">
// 主题预览：两张按 iPhone 17 Pro（393×852）比例缩放的真实画面，铺满卡片内宽
import {computed, onBeforeUnmount, onMounted, ref} from 'vue';
import {previewPaletteVars, type ThemePalette} from '../theme';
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

// 逻辑屏幕固定 393×852；按容器实测宽度等比缩放，手机端回到线上 155px，宽屏铺满卡片
const SCREEN_WIDTH = 393;
const DEFAULT_SCALE = 155 / SCREEN_WIDTH;
const scales = ref<number[]>([DEFAULT_SCALE, DEFAULT_SCALE]);
const shotEls: (HTMLElement | null)[] = [null, null];
let observer: ResizeObserver | null = null;

function setShotRef(index: number, el: unknown): void {
  const node = el instanceof HTMLElement ? el : null;
  shotEls[index] = node;
  if (node) observer?.observe(node);
}

onMounted(() => {
  observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const index = shotEls.indexOf(entry.target as HTMLElement);
      if (index >= 0) scales.value[index] = (entry.contentRect.width || 155) / SCREEN_WIDTH;
    }
  });
  shotEls.forEach((el) => el && observer?.observe(el));
});

onBeforeUnmount(() => observer?.disconnect());

// 与主应用同一套派生逻辑，保证预览里的说话人色、链接色与主色同步
const paletteVars = computed(() => previewPaletteVars(props.colors));
</script>

<template>
  <div class="theme-preview-row" :style="paletteVars" aria-hidden="true">
    <div class="theme-preview">
      <span class="theme-preview-caption">主页</span>
      <div class="preview-shot" :ref="(el) => setShotRef(0, el)">
        <div class="preview-screen mobile-layout" :style="{transform: `scale(${scales[0]})`}">
          <ThemePreviewHome />
        </div>
      </div>
    </div>

    <div class="theme-preview">
      <span class="theme-preview-caption">播放页</span>
      <div class="preview-shot" :ref="(el) => setShotRef(1, el)">
        <div class="preview-screen mobile-layout" :style="{transform: `scale(${scales[1]})`}">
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
              :inline-translation="false"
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
