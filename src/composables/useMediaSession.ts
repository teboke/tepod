import {watch, type Ref} from 'vue';
import type {Episode} from '../types';

// 媒体封面从页面 Token 取色，避免锁屏界面与页面配色分离。
// CSS 在 main.ts 同步注入，setup 于 onMounted 调用，取色时样式必然就绪，无需硬编码兜底。
function artwork(): string {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240">' +
    `<rect width="240" height="240" fill="${token('--bg')}"/>` +
    `<circle cx="120" cy="120" r="54" fill="none" stroke="${token('--upcoming')}" stroke-width="8"/>` +
    `<circle cx="120" cy="120" r="14" fill="${token('--ember')}"/></svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

// 封装系统媒体控制：锁屏/通知栏的元数据与操作
export function useMediaSession(
  episode: Ref<Episode | null>,
  audioEl: Ref<HTMLAudioElement | null>,
  currentTime: Ref<number>,
  playing: Ref<boolean>,
  seek: (time: number) => void
) {
  function registerAction(action: MediaSessionAction, handler: MediaSessionActionHandler): void {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch {
      // 浏览器不支持该操作时忽略
    }
  }

  function syncPlaybackState(): void {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = playing.value ? 'playing' : 'paused';
    }
  }

  function setup(): void {
    if (!('mediaSession' in navigator) || !episode.value) return;

    navigator.mediaSession.metadata = new MediaMetadata({
      title: episode.value.meta.title,
      artist: episode.value.meta.show,
      album: 'TEPOD',
      artwork: [{src: artwork(), sizes: '240x240', type: 'image/svg+xml'}],
    });

    registerAction('play', () => {
      void audioEl.value?.play();
    });
    registerAction('pause', () => audioEl.value?.pause());
    registerAction('seekbackward', () => seek(currentTime.value - 10));
    registerAction('seekforward', () => seek(currentTime.value + 10));
    registerAction('seekto', (details) => {
      if (details.seekTime !== undefined) seek(details.seekTime);
    });
    registerAction('previoustrack', () => seek(0));
    syncPlaybackState();
  }

  watch(playing, syncPlaybackState);

  return {setup};
}
