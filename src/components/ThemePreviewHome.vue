<script setup lang="ts">
// 17 Pro 标准主页：用真实节目库数据渲染一份固定画面，不取本机署名、日期、笔记或收藏
import {computed, onMounted, ref} from 'vue';
import {loadThemePreviewLibrary} from '../themePreviewData';
import type {TimelineUnit} from '../timeline';
import type {Episode} from '../types';
import {formatMonthDay} from '../utils';
import TimelineUnitView from './TimelineUnit.vue';

const episodes = ref<Episode[]>([]);
onMounted(async () => {
  episodes.value = await loadThemePreviewLibrary();
});

// 顶部日期取自首期真实节目日期，跨设备与语言环境恒定
const headDate = computed(() => {
  const first = episodes.value[0]?.meta.date;
  if (!first) return '';
  const [year, month, day] = first.split('-').map(Number);
  const label = new Date(year, month - 1, day).toLocaleString('en-US', {month: 'short'});
  return `${label} ${day}`;
});

const units = computed(() =>
  episodes.value.flatMap((episode) => {
    const date = episode.meta.date;
    if (!date) return [];
    const unit: TimelineUnit = {
      kind: 'episode',
      date,
      timestamp: Date.parse(date) || 0,
      episode,
    };
    return [{id: episode.meta.id, date, unit}];
  }),
);
</script>

<template>
  <div class="library" inert>
    <header class="library-head">
      <p class="head-date">{{ headDate }} •</p>
      <div class="head-title-row">
        <h1 class="head-title">
          <span class="sig-lead">Clarity</span><span class="sig-byline">by <button
            type="button"
            class="sig-name"
            tabindex="-1"
          >you</button>.</span>
        </h1>
        <div class="head-actions">
          <button type="button" class="head-search" tabindex="-1" aria-hidden="true">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M16.5 7A7 7 0 1 0 16.2 15.8" />
              <path d="M16.4 15.6l4.1 4.4" />
            </svg>
          </button>
          <button type="button" class="head-menu" tabindex="-1" aria-hidden="true">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <g class="menu-bars">
                <path d="M4.2 7.1q6.5-0.7 15.4 0.2" />
                <path d="M4.4 12.2q5.2 0.5 10.4-0.3" />
                <path d="M4.1 17.3q4.2-0.6 7.2 0.1" />
              </g>
            </svg>
          </button>
        </div>
      </div>
    </header>

    <div class="sheet">
      <div class="timeline">
        <div class="view-tabs">
          <div class="view-tabs-inner">
            <button type="button" role="tab" class="view-tab active" :aria-selected="true">全部</button>
            <button type="button" role="tab" class="view-tab" :aria-selected="false">收藏</button>
          </div>
        </div>
        <article v-for="item in units" :key="item.id" class="tl-item">
          <span class="tl-date">{{ formatMonthDay(item.date) }}</span>
          <div class="tl-body">
            <TimelineUnitView :unit="item.unit" />
          </div>
        </article>
      </div>
    </div>

    <div class="action-dock">
      <button type="button" class="dock-pill" tabindex="-1" aria-hidden="true">
        <span class="dock-plus" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
        </span>
        <span class="dock-hint">Start adding</span>
      </button>
    </div>
  </div>
</template>
