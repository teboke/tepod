<script setup lang="ts">
// 通用底部弹层外壳：遮罩、面板、标题、关闭按钮与入场动画，内容由插槽提供
import {nextTick, onBeforeUnmount, onMounted, ref, useId, watch} from 'vue';

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    // 关闭后优先把焦点还给调用方指定的触发元素；未提供时回退到打开前的焦点
    returnFocusTo?: HTMLElement | null;
  }>(),
  {returnFocusTo: null}
);
const emit = defineEmits<{
  close: [];
}>();

const titleId = useId();
const panel = ref<HTMLElement | null>(null);
const closeButton = ref<HTMLButtonElement | null>(null);
let opener: HTMLElement | null = null;

function focusableElements(): HTMLElement[] {
  if (!panel.value) return [];
  return Array.from(
    panel.value.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.getClientRects().length > 0);
}

function restoreFocus(): void {
  const target = props.returnFocusTo?.isConnected
    ? props.returnFocusTo
    : opener?.isConnected
      ? opener
      : null;
  target?.focus();
}

// 打开时把焦点移入弹层；关闭时还给触发元素，避免焦点停在背景或丢失
watch(
  () => props.open,
  async (open) => {
    if (open) {
      opener = document.activeElement as HTMLElement | null;
      await nextTick();
      closeButton.value?.focus();
      return;
    }
    await nextTick();
    restoreFocus();
  }
);

function onKeydown(event: KeyboardEvent): void {
  if (!props.open) return;

  // Esc 关闭：模态弹层的标准退出方式
  if (event.key === 'Escape') {
    event.preventDefault();
    emit('close');
    return;
  }

  // Tab 焦点陷阱：只允许在弹层内部循环，不能走到被遮罩挡住的背景控件
  if (event.key !== 'Tab') return;
  const items = focusableElements();
  if (!items.length) return;

  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement as HTMLElement | null;

  if (!panel.value?.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return;
  }
  if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

onMounted(() => document.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown);
  if (props.open) restoreFocus();
});
</script>

<template>
  <Teleport to="body">
    <Transition name="sheet">
      <div v-if="open" class="sheet-backdrop" @click.self="emit('close')">
        <div ref="panel" class="sheet-panel" role="dialog" aria-modal="true" :aria-labelledby="titleId">
          <div class="sheet-header">
            <span :id="titleId" class="sheet-title">{{ title }}</span>
            <button ref="closeButton" type="button" class="sheet-close" aria-label="关闭" @click="emit('close')">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          <div class="sheet-body">
            <slot />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
