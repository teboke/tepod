import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type ComputedRef, type Ref} from 'vue';
import {isComposing, shouldCommitOnEnter, type CompositionLike} from '../signatureStorage';

// 搜索 modal 的共享行为：进场/离场、视口同步、背景 inert 与滚动锁、
// IME 组合态、Esc/方向键/Enter 导航、清除与查询重置。
// 主页与内容页共用同一套输入行与面板结构，只各自提供查询、锚点与结果序列。

export interface UseSearchModalOptions<T> {
  query: Ref<string>;
  inputEl: Ref<HTMLInputElement | null>;
  panelEl: Ref<HTMLElement | null>;
  visibleHits: ComputedRef<T[]>;
  // 面板顶部参考位置的文档纵坐标；键盘弹起时随 visualViewport 重新测量
  anchorBottom: () => number;
  onLeave: () => void;
  onCommit: (hit: T) => void;
}

export function useSearchModal<T>(options: UseSearchModalOptions<T>) {
  const {query, inputEl, panelEl, visibleHits, anchorBottom, onLeave, onCommit} = options;

  const visible = ref(true);
  const settled = ref(false);
  const activeIndex = ref(-1);
  const expanded = ref(new Set<string>());
  const topGap = ref(72);
  const sheetHeight = ref(0);
  const trimmedQuery = computed(() => query.value.trim());
  let focusTimer = 0;

  // 输入法组合态：选字期的方向键与 Enter 让给输入法，不触发跳转
  let composing = false;
  let compositionEndedAt: number | null = null;
  function onCompositionStart(): void {
    composing = true;
  }
  function onCompositionEnd(): void {
    composing = false;
    compositionEndedAt = Date.now();
  }

  function toggleGroup(key: string): void {
    const next = new Set(expanded.value);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    expanded.value = next;
  }

  function clearQuery(): void {
    query.value = '';
    activeIndex.value = -1;
    // 清空是面板内操作，此时动画早已结束，可以立即聚焦
    void nextTick(() => inputEl.value?.focus());
  }

  // 进场动画结束后再聚焦：避开系统键盘动画与面板动画叠加的窗口
  function focusInput(): void {
    if (focusTimer) window.clearTimeout(focusTimer);
    settled.value = true;
    void nextTick(() => inputEl.value?.focus());
  }

  // 先播离场动画，结束后再通知父组件卸载，避免硬切
  function requestClose(): void {
    if (!visible.value) return;
    visible.value = false;
  }
  function onLeaveDone(): void {
    // 离场动画结束后清空：下次打开是干净状态，不残留上次的词
    query.value = '';
    onLeave();
  }

  function onKeydown(event: KeyboardEvent): void {
    const like = event as KeyboardEvent & CompositionLike;
    if (event.key === 'Escape') {
      if (isComposing(like)) return;
      event.preventDefault();
      requestClose();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (isComposing(like)) return;
      if (!visibleHits.value.length) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const current = activeIndex.value < 0 ? (step > 0 ? -1 : 0) : activeIndex.value;
      activeIndex.value = (current + step + visibleHits.value.length) % visibleHits.value.length;
      return;
    }
    // Enter 只由搜索框持有：面板内按钮的 Enter 交还其原生激活，避免被导航 activeIndex 劫持
    if (event.key === 'Enter' && event.target === inputEl.value) {
      if (!shouldCommitOnEnter(like, composing, Date.now(), compositionEndedAt)) return;
      const target = visibleHits.value[activeIndex.value];
      if (!target) return;
      event.preventDefault();
      onCommit(target);
    }
  }

  // 查询变化后旧的高亮下标与滚动位置失效，统一由查询这个唯一来源重置
  watch(query, () => {
    activeIndex.value = -1;
    expanded.value = new Set();
    void nextTick(() => panelEl.value?.querySelector('.search-results')?.scrollTo({top: 0}));
  });

  // 键盘导航跟随可见区：只滚动结果容器，不牵动页面
  watch(activeIndex, () => {
    void nextTick(() => {
      const results = panelEl.value?.querySelector<HTMLElement>('.search-results');
      const active = results?.querySelector<HTMLElement>('.search-hit.active');
      if (!results || !active) return;
      const r = results.getBoundingClientRect();
      const a = active.getBoundingClientRect();
      if (a.top < r.top) results.scrollTop -= r.top - a.top + 8;
      else if (a.bottom > r.bottom) results.scrollTop += a.bottom - r.bottom + 8;
    });
  });

  // 顶部留白锚定到参考位置：按视口比例猜会压住标题，且安全区/机型一变就失准。
  // 键盘弹起后 visualViewport 变矮，留白自动压缩，宁可让参考区露不全也要保住面板高度。
  function syncViewport(): void {
    const vv = window.visualViewport;
    const viewportH = vv?.height ?? window.innerHeight;
    const desiredGap = anchorBottom() + 12;
    // 面板保底 200px + 底部 16px：视口被键盘压矮时从这里反推留白上限
    const gap = Math.min(desiredGap, Math.max(12, viewportH - 216));
    topGap.value = Math.max(12, gap);
    sheetHeight.value = Math.max(160, Math.min(viewportH - topGap.value - 16, 560));
  }

  // iOS Safari 上 body{overflow:hidden} 挡不住触摸滚动，必须在 touchmove 阶段拦截。
  // 搜索结果列表自身的滚动要放行，输入区内的触摸（移动光标）也不拦。
  function blockBackgroundScroll(event: TouchEvent): void {
    const target = event.target as HTMLElement | null;
    const results = panelEl.value?.querySelector('.search-results');
    if (results?.contains(target) || target?.closest('.search-field')) return;
    event.preventDefault();
  }

  let background: HTMLElement | null = null;

  onMounted(() => {
    // modal 打开时让背景整体 inert：焦点与读屏都留在面板内，兑现 aria-modal
    background = document.querySelector<HTMLElement>('.app');
    background?.setAttribute('inert', '');
    syncViewport();
    window.visualViewport?.addEventListener('resize', syncViewport);
    window.visualViewport?.addEventListener('scroll', syncViewport);
    document.addEventListener('touchmove', blockBackgroundScroll, {passive: false});
    document.body.classList.add('search-open');
    // 兜底：入场动画未触发 transitionend 时也要聚焦
    focusTimer = window.setTimeout(focusInput, 360);
  });

  onBeforeUnmount(() => {
    if (focusTimer) window.clearTimeout(focusTimer);
    window.visualViewport?.removeEventListener('resize', syncViewport);
    window.visualViewport?.removeEventListener('scroll', syncViewport);
    document.removeEventListener('touchmove', blockBackgroundScroll);
    background?.removeAttribute('inert');
    background = null;
    document.body.classList.remove('search-open');
  });

  return {
    visible,
    settled,
    activeIndex,
    expanded,
    topGap,
    sheetHeight,
    trimmedQuery,
    onCompositionStart,
    onCompositionEnd,
    onKeydown,
    toggleGroup,
    clearQuery,
    focusInput,
    requestClose,
    onLeaveDone,
  };
}
