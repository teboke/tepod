<script setup lang="ts">
// 方向箭头，供日期切换、待办移动与章节折叠共用；尺寸/颜色/线宽由外部 CSS 控制
type Direction = 'left' | 'right' | 'up' | 'down';

const props = withDefaults(defineProps<{direction?: Direction}>(), {direction: 'right'});
const angles: Record<Direction, number> = {right: 0, down: 90, left: 180, up: -90};
</script>

<template>
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M9 6l6 6-6 6" :transform="`rotate(${angles[props.direction]} 12 12)`" />
  </svg>
</template>
