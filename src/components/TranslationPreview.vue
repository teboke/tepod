<script setup lang="ts">
// 译文位置预览：聚焦真实播放页的字幕区与底部译文，随当前译文模式实时切换
import {computed, onMounted, ref} from 'vue';
import {previewPaletteVars, type ThemePalette} from '../theme';
import {loadThemePreviewEpisode, type ThemePreviewEpisode} from '../themePreviewData';
import {translationMode} from '../translationMode';
import TranscriptView from './TranscriptView.vue';
import TranslationPanel from './TranslationPanel.vue';

const props = defineProps<{colors: ThemePalette['colors']}>();

const episode = ref<ThemePreviewEpisode | null>(null);
onMounted(async () => {
  episode.value = await loadThemePreviewEpisode();
});

// 截取国际象棋这一期里连续两句较短的真实字幕，让预览保持紧凑且可读
const PREVIEW_START = 14;
const PREVIEW_COUNT = 2;
const previewCaptions = computed(() => episode.value?.captions.slice(PREVIEW_START, PREVIEW_START + PREVIEW_COUNT) ?? []);

const isInline = computed(() => translationMode.value === 'inline');
const paletteVars = computed(() => previewPaletteVars(props.colors));
</script>

<template>
  <div class="preview-screen mobile-layout translation-preview" :style="paletteVars" aria-hidden="true">
    <template v-if="episode">
      <TranscriptView
        :chapters="episode.episode.chapters"
        :captions="previewCaptions"
        :loading="false"
        :speakers="episode.episode.meta.speakers"
        :active-caption-id="previewCaptions[0]?.id ?? null"
        :follow-enabled="false"
        :follow-resume-token="0"
        :marked-times="[]"
        :inline-translation="isInline"
      />
      <TranslationPanel v-if="!isInline" :caption="previewCaptions[0] ?? null" />
    </template>
  </div>
</template>
