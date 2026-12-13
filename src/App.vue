<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref} from 'vue';
import {useLibrary} from './composables/useLibrary';
import EpisodeLibrary from './components/EpisodeLibrary.vue';
import PlayerView from './components/PlayerView.vue';

const library = useLibrary();
const episodes = library.episodes;
const selectedEpisode = library.selectedEpisode;
const captions = library.captions;
const view = ref<'library' | 'player'>('library');
const captionsLoading = ref(false);

const audioSrc = computed(() =>
  selectedEpisode.value ? library.audioSrcOf(selectedEpisode.value) : ''
);

function hashTarget(): string | null {
  const match = window.location.hash.match(/^#\/episode\/(.+)$/);
  return match ? decodeURIComponent(match[1]) : null;
}

let detailToken = 0;

// 先切视图再取字幕（B 方案）：播放器立即可用，字幕到位后自动填入
function syncView(): void {
  const id = hashTarget();
  if (id && episodes.value.some((item) => item.meta.id === id)) {
    library.select(id);
    view.value = 'player';
    const token = ++detailToken;
    captionsLoading.value = true;
    void library
      .loadDetail(id)
      .catch(() => {
        // 字幕加载失败时保留空列表，播放器仍可用
      })
      .finally(() => {
        if (token === detailToken) captionsLoading.value = false;
      });
  } else {
    detailToken++;
    captionsLoading.value = false;
    library.select(null);
    view.value = 'library';
  }
}

function openEpisode(id: string, start?: number): void {
  try {
    const url = new URL(window.location.href);
    // 深链带来的 t 只属于被深链打开的那期，切换节目必须清掉，否则会串到别的进度
    if (start !== undefined && Number.isFinite(start)) {
      url.searchParams.set('t', String(Math.floor(start)));
    } else {
      url.searchParams.delete('t');
    }
    window.history.replaceState(null, '', url.toString());
  } catch {
    // file:// 页面可能拒绝 URL 更新，进度恢复仍可用
  }
  window.location.hash = `#/episode/${encodeURIComponent(id)}`;
}

function onHashChange(): void {
  syncView();
}

onMounted(async () => {
  window.addEventListener('hashchange', onHashChange);
  await library.load();
  syncView();
});

onBeforeUnmount(() => {
  window.removeEventListener('hashchange', onHashChange);
});
</script>

<template>
  <div class="app" :class="{'library-view': view === 'library'}">
    <EpisodeLibrary v-if="view === 'library'" :episodes="episodes" @select="openEpisode" />
    <PlayerView
      v-else-if="selectedEpisode"
      :key="selectedEpisode.meta.id"
      :episode="selectedEpisode"
      :captions="captions"
      :captions-loading="captionsLoading"
      :audio-src="audioSrc"
    />
  </div>
</template>
