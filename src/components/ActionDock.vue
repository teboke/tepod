<script setup lang="ts">
import {onBeforeUnmount, onMounted, ref} from 'vue';
import {useOutsideClick} from '../composables/useOutsideClick';

const emit = defineEmits<{create: [kind: 'todo' | 'note']}>();

const root = ref<HTMLElement | null>(null);
const open = ref(false);
const hidden = ref(false);

useOutsideClick(root, () => {
  open.value = false;
});

// 滚动方向控制显隐：往下浏览（手指上划/页面下滚）时淡出，只有主动往回划才出现。
// 不用定时器自动恢复——没有非交互时的动画，更跟手也不会掉帧。
const SWIPE_MIN = 8;
let lastTouchY = 0;
let lastScrollY = 0;

function onTouchStart(event: TouchEvent): void {
  lastTouchY = event.touches[0]?.clientY ?? 0;
}

function onTouchMove(event: TouchEvent): void {
  const y = event.touches[0]?.clientY ?? 0;
  const dy = lastTouchY - y;
  if (Math.abs(dy) < SWIPE_MIN) return;
  lastTouchY = y;
  if (open.value) return;
  hidden.value = dy > 0;
}

function onScroll(): void {
  const y = window.scrollY;
  const dy = y - lastScrollY;
  lastScrollY = y;
  if (y <= 1) {
    hidden.value = false;
    return;
  }
  if (Math.abs(dy) < 2 || open.value) return;
  hidden.value = dy > 0;
}

onMounted(() => {
  lastScrollY = window.scrollY;
  window.addEventListener('scroll', onScroll, {passive: true});
  window.addEventListener('touchstart', onTouchStart, {passive: true});
  window.addEventListener('touchmove', onTouchMove, {passive: true});
});

onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll);
  window.removeEventListener('touchstart', onTouchStart);
  window.removeEventListener('touchmove', onTouchMove);
});

function toggle(): void {
  open.value = !open.value;
  if (open.value) hidden.value = false;
}

function choose(kind: 'todo' | 'note'): void {
  open.value = false;
  emit('create', kind);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && open.value) {
    event.stopPropagation();
    open.value = false;
  }
}
</script>

<template>
  <div
    ref="root"
    class="action-dock"
    :class="{'is-hidden': hidden && !open}"
    @keydown="onKeydown"
  >
    <Transition name="dock-split" mode="out-in">
      <div v-if="open" key="split" class="dock-split" role="menu" aria-label="新增内容">
        <button type="button" class="dock-half" role="menuitem" @click="choose('todo')">
          <svg class="dock-half-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 6h11M9 12h11M9 18h11M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17" />
          </svg>
          <span>待办</span>
        </button>
        <button type="button" class="dock-half" role="menuitem" @click="choose('note')">
          <svg class="dock-half-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 4h14v16H5zM8 9h8M8 13h8M8 17h5" />
          </svg>
          <span>笔记</span>
        </button>
      </div>
      <button
        v-else
        key="pill"
        type="button"
        class="dock-pill"
        :aria-expanded="open"
        aria-haspopup="menu"
        aria-label="新增内容"
        @click="toggle"
      >
        <span class="dock-plus" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
        </span>
        <span class="dock-hint">Start adding</span>
      </button>
    </Transition>
  </div>
</template>
