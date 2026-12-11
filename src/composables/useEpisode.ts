import {computed, ref} from 'vue';
import type {Caption, Chapter, Episode} from '../types';

// 负责剧集数据的加载与派生数据，不关心播放逻辑
export function useEpisode() {
  const episode = ref<Episode | null>(null);

  const chapters = computed<Chapter[]>(() => episode.value?.chapters ?? []);
  const captions = computed<Caption[]>(() => episode.value?.captions ?? []);

  async function load(): Promise<Episode> {
    // 单文件构建会把数据内联，优先读取；否则回退到 fetch（开发模式）
    const inline = document.getElementById('tepod-episode')?.textContent;
    let loaded: Episode;

    if (inline) {
      loaded = JSON.parse(inline) as Episode;
    } else {
      const response = await fetch('./data/episode.json');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      loaded = (await response.json()) as Episode;
    }

    episode.value = loaded;
    return loaded;
  }

  return {episode, chapters, captions, load};
}
