<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref} from 'vue';
import {useLibrary} from './composables/useLibrary';
import EpisodeLibrary from './components/EpisodeLibrary.vue';
import PlayerView from './components/PlayerView.vue';

const library = useLibrary();
const episodes = library.episodes;
const selectedEpisode = library.selectedEpisode;
const view = ref<'library' | 'player'>('library');

const audioSrc = computed(() =>
  selectedEpisode.value ? library.audioSrcOf(selectedEpisode.value) : ''
);

function hashTarget(): string | null {
  const match = window.location.hash.match(/^#\/episode\/(.+)$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function syncView(): void {
  const id = hashTarget();
  if (id && episodes.value.some((item) => item.meta.id === id)) {
    library.select(id);
    view.value = 'player';
  } else {
    library.select(null);
    view.value = 'library';
  }
}

function openEpisode(id: string, start?: number): void {
  if (start !== undefined && Number.isFinite(start)) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('t', String(Math.floor(start)));
      window.history.replaceState(null, '', url.toString());
    } catch {
      // file:// 页面可能拒绝 URL 更新，进度恢复仍可用
    }
  }
  window.location.hash = `#/episode/${encodeURIComponent(id)}`;
}

function goLibrary(): void {
  window.location.hash = '#/library';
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
      :audio-src="audioSrc"
      @back="goLibrary"
    />
  </div>
</template>
