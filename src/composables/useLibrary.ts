import {computed, ref} from 'vue';
import type {Caption, Episode, EpisodeDetail, Library} from '../types';
import {sortCaptionsByStart} from '../utils';

// 负责节目库索引、单集字幕的按需加载与选中态，不关心播放与路由细节
export function useLibrary() {
  const episodes = ref<Episode[]>([]);
  const selectedId = ref<string | null>(null);
  const details = ref<Record<string, Caption[]>>({});

  const selectedEpisode = computed<Episode | null>(
    () => episodes.value.find((item) => item.meta.id === selectedId.value) ?? null
  );
  const chapters = computed(() => selectedEpisode.value?.chapters ?? []);
  const captions = computed<Caption[]>(() =>
    selectedId.value ? details.value[selectedId.value] ?? [] : []
  );

  async function load(): Promise<Episode[]> {
    const response = await fetch('./data/library.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const loaded = (await response.json()) as Library;
    episodes.value = loaded.episodes;
    return episodes.value;
  }

  // 同一集只拉一次；详情按 id 存文件，进入内容页时调用
  async function loadDetail(id: string): Promise<void> {
    if (details.value[id]) return;
    const response = await fetch(`./data/episodes/${encodeURIComponent(id)}.json`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const loaded = (await response.json()) as EpisodeDetail;
    details.value[id] = sortCaptionsByStart(loaded.captions);
  }

  function select(id: string | null): void {
    selectedId.value = episodes.value.some((item) => item.meta.id === id) ? id : null;
  }

  function audioSrcOf(episode: Episode): string {
    return episode.meta.audioSrc;
  }

  return {
    episodes,
    selectedId,
    selectedEpisode,
    chapters,
    captions,
    load,
    loadDetail,
    select,
    audioSrcOf,
  };
}
