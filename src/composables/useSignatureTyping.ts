import {computed, ref, type Ref} from 'vue';
import {
  LIBRARY_PHRASE,
  segmentSignature,
  shouldTypeAnimation,
  signatureLength,
  type SignaturePhrase,
  type TypedSegments,
} from '../signatureTyping';

// 注入时钟，让状态机可在单测里精确推进，不依赖真实定时器
export interface TypingScheduler {
  setInterval(handler: () => void, timeout: number): number;
  clearInterval(id: number): void;
  raf(callback: () => void): void;
  fontsReady(callback: () => void): void;
}

const defaultScheduler: TypingScheduler = {
  setInterval: (handler, timeout) => window.setInterval(handler, timeout),
  clearInterval: (id) => window.clearInterval(id),
  raf: (callback) => window.requestAnimationFrame(callback),
  // 首屏字体未就绪时用 fallback 字体敲字会在字到位后跳变；等字体 ready 再开播。
  // 无 Font Loading API 的环境直接放行，不阻塞动画。
  fontsReady: (callback) => {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(callback);
    } else {
      callback();
    }
  },
};

export interface UseSignatureTypingOptions {
  name: Ref<string>;
  introSeen: Ref<boolean>;
  // 跨组件 remount 存活的标志持有者：只由动画真正启动时消耗
  playedThisPageLoad: {value: boolean};
  prefersReducedMotion: boolean;
  finishIntro: () => void;
  // 当前文案模板；切换模板不重置逐字进度，只换 lead/by/dot
  phrase?: Ref<SignaturePhrase>;
  scheduler?: TypingScheduler;
}

export interface SignatureTyping {
  editing: Ref<boolean>;
  segments: Ref<TypedSegments>;
  showCursor: Ref<boolean>;
  mount(): void;
  markEdited(): void;
  dispose(): void;
}

// 署名逐字动画的状态机：冷启动判定 + 逐字推进 + 首启光标邀请。
// DOM 相关（输入框、长按、草稿）留在组件；这里只管可被单测驱动的核心状态。
export function useSignatureTyping(options: UseSignatureTypingOptions): SignatureTyping {
  const {
    name,
    introSeen,
    playedThisPageLoad,
    prefersReducedMotion,
    finishIntro,
    phrase = computed(() => LIBRARY_PHRASE),
    scheduler = defaultScheduler,
  } = options;

  // setup 时据标志判定：路由切回或 reduced-motion 直接整句就位
  const willType = shouldTypeAnimation(playedThisPageLoad.value, prefersReducedMotion);
  const typingDone = ref(!willType);
  const typingCount = ref(0);
  const editing = ref(false);
  let timer = 0;
  let disposed = false;
  let edited = false;

  const totalLength = computed(() => signatureLength(name.value, phrase.value));
  const revealed = computed(() => (typingDone.value ? totalLength.value : typingCount.value));
  const segments = computed(() => segmentSignature(name.value, revealed.value, phrase.value));
  // 首启光标：整句就位、未在编辑、且用户还没点过名字落标记
  const showCursor = computed(
    () => typingDone.value && !editing.value && !introSeen.value,
  );

  function startTyping(): void {
    // 竞态关键：两帧等待期间若组件已卸载，这里直接返回，标志不被消耗。
    if (disposed || typingDone.value) return;
    playedThisPageLoad.value = true;
    timer = scheduler.setInterval(() => {
      typingCount.value += 1;
      if (typingCount.value >= totalLength.value) {
        typingCount.value = totalLength.value;
        scheduler.clearInterval(timer);
        timer = 0;
        typingDone.value = true;
      }
    }, 85);
  }

  function mount(): void {
    if (!willType) return;
    // 等字体就绪后再等两帧布局稳定才开播：既避开 fallback 字体跳变，
    // 又不依赖业务数据（慢网不空等、加载失败也不吞掉动画）。
    scheduler.fontsReady(() => {
      if (disposed) return;
      scheduler.raf(() => scheduler.raf(startTyping));
    });
  }

  // 只有进入编辑这一真实交互才收尾：停动画、整句就位、落首次标记
  function markEdited(): void {
    if (edited) return;
    edited = true;
    if (timer) {
      scheduler.clearInterval(timer);
      timer = 0;
    }
    typingDone.value = true;
    finishIntro();
  }

  function dispose(): void {
    disposed = true;
    if (timer) {
      scheduler.clearInterval(timer);
      timer = 0;
    }
  }

  return {editing, segments, showCursor, mount, markEdited, dispose};
}
