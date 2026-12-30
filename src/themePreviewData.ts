import {fetchEpisodeDetail, fetchLibrary} from './composables/useLibrary';
import type {Caption, Episode} from './types';

export interface ThemePreviewEpisode {
  episode: Episode;
  captions: Caption[];
}

// 播放页预览固定取节目库里真实存在的国际象棋这一期，不编造内容
const PREVIEW_EPISODE_ID = 'think-like-a-chess-pro';
const HOME_EPISODE_COUNT = 5;
let cachedLibrary: Promise<Episode[]> | null = null;
let cachedEpisode: Promise<ThemePreviewEpisode | null> | null = null;

function loadLibrary(): Promise<Episode[]> {
  if (!cachedLibrary) cachedLibrary = fetchLibrary();
  return cachedLibrary;
}

// 标准主页固定展示前几期真实节目，与本机笔记、收藏、署名和日期无关
export function loadThemePreviewLibrary(): Promise<Episode[]> {
  return loadLibrary()
    .then((episodes) => episodes.slice(0, HOME_EPISODE_COUNT))
    .catch(() => []);
}

export function loadThemePreviewEpisode(): Promise<ThemePreviewEpisode | null> {
  if (!cachedEpisode) {
    cachedEpisode = Promise.all([loadLibrary(), fetchEpisodeDetail(PREVIEW_EPISODE_ID)])
      .then(([episodes, captions]) => {
        const episode = episodes.find((item) => item.meta.id === PREVIEW_EPISODE_ID);
        return episode ? {episode, captions} : null;
      })
      .catch(() => null);
  }
  return cachedEpisode;
}
