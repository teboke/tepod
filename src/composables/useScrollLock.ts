import {onBeforeUnmount, onMounted} from 'vue';

// 锁背景滚动：桌面靠 body.scroll-locked 的 overflow:hidden，
// iOS Safari 的触摸滚动必须在 touchmove 阶段拦截；allowSelector 命中的浮层内部放行自身滚动。
export function useScrollLock(
  allowSelector: () => string | null = () => null,
  lockOnMount = false
): {lock: () => void; unlock: () => void} {
  let locked = false;

  function blockBackgroundScroll(event: TouchEvent): void {
    const target = event.target as HTMLElement | null;
    const allow = allowSelector();
    if (!target || (allow && target.closest(allow))) return;
    event.preventDefault();
  }

  function lock(): void {
    if (locked) return;
    locked = true;
    document.body.classList.add('scroll-locked');
    document.addEventListener('touchmove', blockBackgroundScroll, {passive: false});
  }

  function unlock(): void {
    if (!locked) return;
    locked = false;
    document.body.classList.remove('scroll-locked');
    document.removeEventListener('touchmove', blockBackgroundScroll);
  }

  onMounted(() => {
    if (lockOnMount) lock();
  });
  onBeforeUnmount(unlock);

  return {lock, unlock};
}
