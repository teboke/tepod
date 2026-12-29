import {computed, ref, watch, type Ref} from 'vue';
import type {Episode, SleepMode} from '../types';
import {progressKey} from '../utils';

const SAVE_INTERVAL = 8;
const SPEED_KEY = 'tepod:speed';
const SLEEP_KEY = 'tepod:sleep';

// 封装音频元素、播放状态、进度持久化与睡眠定时
export function useAudioPlayer(episode: Ref<Episode | null>) {
  const audioEl = ref<HTMLAudioElement | null>(null);
  const currentTime = ref(0);
  const duration = ref(0);
  const playing = ref(false);
  const loading = ref(false);
  const speed = ref(1);
  // 单句循环区间：由内容页在按下「单」时锁定一句字幕的起止时间
  const loopRange = ref<{start: number; end: number} | null>(null);

  // audio 元素挂载晚于偏好恢复，挂载后同步已保存的倍速
  watch(audioEl, (el) => {
    if (el) el.playbackRate = speed.value;
  });

  let playToken = 0;
  let playIntent = false;
  let tickerId = 0;

  const sleepMinutes = ref(0);
  const sleepRemaining = ref(0);
  const sleepEndsAt = ref(0);
  const sleepUntilEnd = ref(false);
  // UI 只认一个模式值：'end' 或分钟数，避免多处判断布尔与数字的组合
  const sleepMode = computed<SleepMode>(() => (sleepUntilEnd.value ? 'end' : sleepMinutes.value));
  let saveTick = 0;

  function storageKey(): string {
    return progressKey(episode.value?.meta.id ?? '');
  }

  function saveProgress(): void {
    try {
      localStorage.setItem(storageKey(), String(Math.floor(currentTime.value)));
    } catch {
      // 某些 file:// 环境禁用存储，此时回退到 URL 深链
    }
  }

  // ?t= 只用于一次性跳播，消费后清掉，避免刷新/重试重复跳到同一时间点
  function clearDeepLinkTime(): void {
    try {
      const url = new URL(window.location.href);
      if (!url.searchParams.has('t')) return;
      url.searchParams.delete('t');
      window.history.replaceState(null, '', url.toString());
    } catch {
      // file:// 下 replaceState 可能被拒绝，忽略即可，不影响播放
    }
  }

  // 统一的播放入口：置 loading，真正开始播放或失败时清除。
  // play() 的 promise 只兜底失败，不负责清除成功态；真正起播由 playing 事件确认。
  // token 保证过期的失败回调不会误清新一次的加载状态。
  function startPlay(audio: HTMLAudioElement): void {
    if (loading.value || !audio.paused) return;
    const token = ++playToken;
    playIntent = true;
    loading.value = true;
    try {
      void audio.play().catch(() => {
        if (token === playToken) {
          playIntent = false;
          loading.value = false;
        }
      });
    } catch {
      if (token === playToken) {
        playIntent = false;
        loading.value = false;
      }
    }
  }

  // 暂停/出错时取消在途播放：递增 token 让旧的失败回调失效
  function cancelPlay(): void {
    playToken++;
    playIntent = false;
    loading.value = false;
  }

  function stopTicker(): void {
    if (tickerId) cancelAnimationFrame(tickerId);
    tickerId = 0;
  }

  function setLoop(range: {start: number; end: number} | null): void {
    loopRange.value = range && range.end > range.start ? {start: range.start, end: range.end} : null;
  }

  // 单句循环到句尾即跳回句首，保持播放态；rAF 与 timeupdate 共用，
  // 保证前台跟手、切后台时也不会顺着往下播。
  function applyLoop(audio: HTMLAudioElement): void {
    const range = loopRange.value;
    if (!range || audio.currentTime < range.end) return;
    audio.currentTime = range.start;
    currentTime.value = range.start;
  }

  // timeupdate 只有约 4Hz，播放中用 rAF 跟住音频时钟，切句不再慢半拍。
  function tick(): void {
    const audio = audioEl.value;
    if (!audio || !playing.value || document.hidden) {
      stopTicker();
      return;
    }
    currentTime.value = audio.currentTime;
    applyLoop(audio);
    tickerId = requestAnimationFrame(tick);
  }

  function startTicker(): void {
    if (tickerId || document.hidden) return;
    tickerId = requestAnimationFrame(tick);
  }

  function onVisibilityChange(): void {
    if (document.hidden) stopTicker();
    else if (playing.value) startTicker();
  }

  function seek(time: number, play = false): void {
    const audio = audioEl.value;
    if (!audio || !Number.isFinite(audio.duration)) return;
    const target = Math.min(audio.duration, Math.max(0, time));
    audio.currentTime = target;
    currentTime.value = target;
    if (play) startPlay(audio);
  }

  function seekAndPlay(time: number): void {
    seek(time, true);
  }

  function togglePlay(): void {
    const audio = audioEl.value;
    if (!audio || loading.value) return;
    if (audio.paused) startPlay(audio);
    else {
      cancelPlay();
      audio.pause();
    }
  }

  function skip(delta: number): void {
    seek(currentTime.value + delta);
  }

  function applySpeed(value: number): void {
    speed.value = value;
    if (audioEl.value) audioEl.value.playbackRate = value;
    try {
      localStorage.setItem(SPEED_KEY, String(value));
    } catch {
      // 某些 file:// 环境禁用存储，忽略即可
    }
  }

  function saveSleepPref(): void {
    try {
      localStorage.setItem(SLEEP_KEY, String(sleepMode.value));
    } catch {
      // 某些 file:// 环境禁用存储，忽略即可
    }
  }

  function setSleep(value: SleepMode): void {
    sleepUntilEnd.value = value === 'end';
    sleepMinutes.value = value === 'end' ? 0 : value;
    sleepRemaining.value = value === 'end' ? 0 : value * 60;
    // 'end' 模式不设计时器，交给 onEnded 在播完时收尾
    sleepEndsAt.value =
      playing.value && typeof value === 'number' && value > 0
        ? Date.now() + value * 60 * 1000
        : 0;
    saveSleepPref();
  }

  // 播完本集：先复用 onPause 同步播放状态，再清除一次性定时偏好
  function onEnded(): void {
    setLoop(null);
    onPause();
    if (sleepUntilEnd.value) {
      sleepUntilEnd.value = false;
      saveSleepPref();
    }
  }

  function onPlay(): void {
    playIntent = true;
    playing.value = true;
    startTicker();
    if (sleepMinutes.value > 0 && sleepEndsAt.value === 0) {
      sleepEndsAt.value = Date.now() + sleepRemaining.value * 1000;
    }
  }

  // playing 才代表音频真正起播或从缓冲中恢复，spinner 到这里才收起。
  function onPlaying(): void {
    loading.value = false;
    playing.value = true;
    startTicker();
  }

  // waiting 表示播放中因缺数据暂停等待，恢复时仍由 playing 事件收起 spinner。
  function onWaiting(): void {
    if (playIntent) loading.value = true;
  }

  function onPause(): void {
    cancelPlay();
    playing.value = false;
    stopTicker();
    if (sleepEndsAt.value > 0) {
      sleepRemaining.value = Math.max(0, Math.ceil((sleepEndsAt.value - Date.now()) / 1000));
      sleepEndsAt.value = 0;
    }
    saveProgress();
  }

  // <audio> 加载/解码失败：静默复原，让转圈停下、播放图标复原
  function onError(): void {
    cancelPlay();
    stopTicker();
    clearDeepLinkTime();
  }

  function onTimeUpdate(): void {
    const audio = audioEl.value;
    if (!audio) return;
    currentTime.value = audio.currentTime;
    applyLoop(audio);

    if (sleepEndsAt.value > 0) {
      sleepRemaining.value = Math.max(0, Math.ceil((sleepEndsAt.value - Date.now()) / 1000));
      if (sleepRemaining.value <= 0) {
        sleepEndsAt.value = 0;
        sleepMinutes.value = 0;
        audio.pause();
      }
    }

    // 每若干次 timeupdate 才写一次存储，避免频繁 I/O
    if (++saveTick % SAVE_INTERVAL === 0) {
      saveProgress();
    }
  }

  function onLoadedMetadata(): void {
    const audio = audioEl.value;
    if (!audio) return;
    duration.value = audio.duration;

    const raw = new URL(window.location.href).searchParams.get('t');
    const requested = Number(raw);
    const fromMark = raw !== null && Number.isFinite(requested) && requested > 0;
    let target = fromMark ? requested : 0;
    if (target === 0) {
      try {
        target = Number(localStorage.getItem(storageKey())) || 0;
      } catch {
        target = 0;
      }
    }
    // 标记跳转带 ?t=：定位后直接开始播放；仅恢复上次进度时保持暂停
    if (target > 0) seek(Math.min(target, audio.duration), fromMark);
    if (fromMark) clearDeepLinkTime();
  }

  // 恢复上次播放偏好：倍速跨集保留；睡眠只恢复模式，倒计时从下次播放重新开始
  function restorePrefs(): void {
    try {
      const savedSpeed = Number(localStorage.getItem(SPEED_KEY));
      if (Number.isFinite(savedSpeed) && savedSpeed > 0) applySpeed(savedSpeed);
      const savedSleep = localStorage.getItem(SLEEP_KEY);
      if (savedSleep === 'end') {
        sleepUntilEnd.value = true;
      } else if (savedSleep !== null) {
        const minutes = Number(savedSleep);
        if (Number.isFinite(minutes) && minutes > 0) {
          sleepMinutes.value = minutes;
          sleepRemaining.value = minutes * 60;
        }
      }
    } catch {
      // file:// 下存储可能被拒绝，忽略即可，使用默认值
    }
  }
  restorePrefs();

  return {
    audioEl,
    currentTime,
    duration,
    playing,
    loading,
    speed,
    sleepMinutes,
    sleepRemaining,
    sleepMode,
    loopRange,
    setLoop,
    seek,
    seekAndPlay,
    togglePlay,
    skip,
    applySpeed,
    setSleep,
    onPlay,
    onPlaying,
    onWaiting,
    onPause,
    onEnded,
    onError,
    onVisibilityChange,
    stopTicker,
    onTimeUpdate,
    onLoadedMetadata,
    saveProgress,
  };
}
