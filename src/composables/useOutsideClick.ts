import {onBeforeUnmount, onMounted, type Ref} from 'vue';

// 点击目标区域外时触发回调；ignoreSelectors 中命中的区域视为内部
export function useOutsideClick(
  root: Ref<HTMLElement | null>,
  callback: () => void,
  ignoreSelectors: string[] = []
): void {
  function onClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (root.value?.contains(target)) return;
    if (ignoreSelectors.some((selector) => target.closest(selector))) return;
    callback();
  }

  onMounted(() => document.addEventListener('click', onClick));
  onBeforeUnmount(() => document.removeEventListener('click', onClick));
}
