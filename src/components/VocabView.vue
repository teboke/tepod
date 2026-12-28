<script setup lang="ts">
import {computed, onMounted} from 'vue';
import {buildVocabUnits} from '../timeline';
import type {Entry, Episode} from '../types';
import TimelineUnit from './TimelineUnit.vue';

// 生词本页：聚合主页时间线里带「生词」标签的笔记，卡片与动作全部复用 TimelineUnit
const props = defineProps<{episodes: Episode[]; entries: Entry[]}>();
const emit = defineEmits<{
  select: [id: string, start?: number];
  toggle: [entryId: string, itemId: string];
  edit: [id: string, itemId?: string];
}>();

const units = computed(() => buildVocabUnits(props.episodes, props.entries));

onMounted(() => {
  window.scrollTo({top: 0});
});
</script>

<template>
  <section class="vocab-view">
    <header class="search-field">
      <h1 class="search-vocab-count">生词本 · {{ units.length }}</h1>
    </header>
    <div v-if="units.length" class="vocab-list">
      <div v-for="unit in units" :key="unit.key" class="search-hit">
        <TimelineUnit
          :unit="unit"
          show-source
          @select="(id, start) => emit('select', id, start)"
          @toggle="(id, itemId) => emit('toggle', id, itemId)"
          @edit="(id, itemId) => emit('edit', id, itemId)"
        />
      </div>
    </div>
    <p v-else class="search-hint search-hint--empty">
      <span class="search-hint-main">还没有标为「生词」的笔记</span>
      <span class="search-hint-sub">在笔记编辑页点亮「生词」即可收进来</span>
    </p>
  </section>
</template>
