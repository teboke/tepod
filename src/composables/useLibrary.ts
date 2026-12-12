import {computed, ref} from 'vue';
import type {Episode, Library} from '../types';

// 负责节目库加载与选中态，不关心播放与路由细节
export function useLibrary() {
  const episodes = ref<Episode[]>([]);
  const audioData = ref<Record<string, string>>({});
  const selectedId = ref<string | null>(null);

  const selectedEpisode = computed<Episode | null>(
    () => episodes.value.find((item) => item.meta.id === selectedId.value) ?? null
  );
  const chapters = computed(() => selectedEpisode.value?.chapters ?? []);
  const captions = computed(() => selectedEpisode.value?.captions ?? []);

  async function load(): Promise<Episode[]> {
    // 离线/单文件构建内联数据优先，否则回退到 fetch（开发模式）
    const inline = document.getElementById('tepod-library')?.textContent;
    let loaded: Library;

    if (inline) {
      loaded = JSON.parse(inline) as Library;
    } else {
      const response = await fetch('./data/library.json');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      loaded = (await response.json()) as Library;
    }

    episodes.value = loaded.episodes;
    audioData.value = loaded.audioData ?? {};
    return episodes.value;
  }

  function select(id: string | null): void {
    selectedId.value = episodes.value.some((item) => item.meta.id === id) ? id : null;
  }

  // 单文件构建中音频以内联数据提供，其余场景使用相对路径
  function audioSrcOf(episode: Episode): string {
    return audioData.value[episode.meta.audioSrc] ?? episode.meta.audioSrc;
  }

  return {episodes, selectedId, selectedEpisode, chapters, captions, load, select, audioSrcOf};
}
