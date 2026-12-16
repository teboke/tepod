<script setup lang="ts">
// 垃圾桶图标，供子项删除与整组删除入口共用；颜色继承 currentColor
withDefaults(
  defineProps<{
    size?: number;
  }>(),
  {size: 15}
);
</script>

<template>
  <svg
    class="trash-icon"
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
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
  </svg>
</template>
