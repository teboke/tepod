<script setup lang="ts">
import type {Episode} from '../types';
import BottomSheet from './BottomSheet.vue';

// 关联节目的底部弹层：待办子项与笔记整条共用，选中即写回并关闭
const props = defineProps<{
  open: boolean;
  episodes: Episode[];
  modelValue: string;
  returnFocusTo?: HTMLElement | null;
}>();
const emit = defineEmits<{
  'update:modelValue': [value: string];
  close: [];
}>();

function pick(id: string): void {
  emit('update:modelValue', id);
  emit('close');
}
</script>

<template>
  <BottomSheet
    :open="props.open"
    title="关联节目"
    :return-focus-to="props.returnFocusTo"
    @close="emit('close')"
  >
    <div class="sheet-option-list">
      <button
        type="button"
        class="sheet-option"
        :class="{'is-selected': !props.modelValue}"
        @click="pick('')"
      >
        不关联
      </button>
      <button
        v-for="episode in props.episodes"
        :key="episode.meta.id"
        type="button"
        class="sheet-option"
        :class="{'is-selected': props.modelValue === episode.meta.id}"
        @click="pick(episode.meta.id)"
      >
        {{ episode.meta.title }}
      </button>
    </div>
  </BottomSheet>
</template>
