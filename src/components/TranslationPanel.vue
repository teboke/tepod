<script setup lang="ts">
import {computed} from 'vue';
import type {Caption} from '../types';
import {formatTime} from '../utils';

const props = defineProps<{caption: Caption | null}>();

const time = computed(() => (props.caption ? formatTime(props.caption.start) : ''));

// 把译文里的括号夹注拆成普通文本与注释片段，用不同样式渲染
const parts = computed(() => {
  const text = props.caption?.translation ?? '';
  const result: {text: string; anno: boolean}[] = [];
  const pattern = /（[^）]+）/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) result.push({text: text.slice(last, match.index), anno: false});
    result.push({text: match[0], anno: true});
    last = match.index + match[0].length;
  }
  if (last < text.length) result.push({text: text.slice(last), anno: false});
  return result;
});
</script>

<template>
  <div class="translation-panel">
    <span v-if="caption" class="panel-time">{{ time }}</span>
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
