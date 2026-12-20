import {onBeforeUnmount, onMounted, type Ref} from 'vue';

// 点击目标区域外时触发回调；ignoreSelectors 中命中的区域视为内部。
// insideSelectors 提供时，root 内只有命中它的区域才算内部（菜单浮层场景：容器内空白也应关闭）。
export function useOutsideClick(
  root: Ref<HTMLElement | null>,
  callback: () => void,
  ignoreSelectors: string[] = [],
  insideSelectors: string[] = []
): void {
  function onClick(event: MouseEvent): void {
    // root 未挂载时（条件渲染的浮层尚未出现）不算“外部点击”，
    // 否则任意点击都会触发回调，误关同一状态里的其它弹层
    const el = root.value;
    if (!el) return;
    const target = event.target as HTMLElement;
    const inside = insideSelectors.length
      ? insideSelectors.some((selector) => target.closest(selector))
      : el.contains(target);
    if (inside) return;
    if (ignoreSelectors.some((selector) => target.closest(selector))) return;
    callback();
  }

  onMounted(() => document.addEventListener('click', onClick));
  onBeforeUnmount(() => document.removeEventListener('click', onClick));
}
