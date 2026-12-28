<script setup lang="ts">
// 标签图标，供笔记标签开关与卡片 chip 共用；颜色继承 currentColor
withDefaults(
  defineProps<{
    size?: number;
  }>(),
  {size: 12}
);
</script>

<template>
  <svg
    class="tag-icon"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    stroke-linecap="round"
    stroke-linejoin="round"
    :style="{strokeWidth: 'var(--icon-stroke)'}"
  >
    <path d="M8 3h6l6 6-8 12-6-4V5a2 2 0 0 1 2-2Z" />
    <circle cx="9.5" cy="8" r="1.2" />
  </svg>
</template>
