import {computed, ref} from 'vue';
import type {Caption, Episode, EpisodeDetail, Library} from '../types';
import {sortCaptionsByStart} from '../utils';

// 节目库与单集字幕的纯加载函数，供主应用与主题预览共用
export async function fetchLibrary(): Promise<Episode[]> {
  const response = await fetch('./data/library.json');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return ((await response.json()) as Library).episodes;
}

export async function fetchEpisodeDetail(id: string): Promise<Caption[]> {
  const response = await fetch(`./data/episodes/${encodeURIComponent(id)}.json`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return sortCaptionsByStart(((await response.json()) as EpisodeDetail).captions);
}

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
    episodes.value = await fetchLibrary();
    return episodes.value;
  }

  // 同一集只拉一次；详情按 id 存文件，进入内容页时调用
  async function loadDetail(id: string): Promise<void> {
    if (details.value[id]) return;
    details.value[id] = await fetchEpisodeDetail(id);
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
