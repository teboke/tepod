import {onBeforeUnmount, watch, type Ref} from 'vue';

// 播放期间保持屏幕常亮；不支持的环境（如第三方 WebView）静默降级
export function useWakeLock(playing: Ref<boolean>) {
  let sentinel: WakeLockSentinel | null = null;

  async function acquire(): Promise<void> {
    if (!('wakeLock' in navigator)) return;
    if (sentinel && !sentinel.released) return;
    try {
      sentinel = await navigator.wakeLock.request('screen');
      sentinel.addEventListener('release', () => {
        sentinel = null;
      });
    } catch {
      // 页面不可见或宿主不支持时会被拒绝，忽略即可
      sentinel = null;
    }
  }

  function release(): void {
    const current = sentinel;
    sentinel = null;
    if (current && !current.released) void current.release();
  }

  function onVisibilityChange(): void {
    if (document.visibilityState === 'visible' && playing.value) void acquire();
  }

  watch(playing, (value) => {
    if (value) void acquire();
    else release();
  });

  document.addEventListener('visibilitychange', onVisibilityChange);

  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    release();
  });
}
