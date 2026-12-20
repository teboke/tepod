<script setup lang="ts">
import {computed} from 'vue';
import type {Caption} from '../types';
import {splitTranslationAnnotations} from '../utils';

const props = defineProps<{caption: Caption | null}>();

const parts = computed(() => splitTranslationAnnotations(props.caption?.translation ?? ''));
</script>

<template>
  <div class="translation-panel">
    <span class="panel-text">
      <template v-if="caption">
        <span v-for="(part, index) in parts" :key="index" :class="{anno: part.anno}">{{
          part.text
        }}</span>
      </template>
      <span v-else class="panel-placeholder">点字幕或播放，查看译文</span>
    </span>
  </div>
</template>
