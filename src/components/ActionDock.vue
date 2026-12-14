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

// 滚动时让胶囊淡出：往下浏览（手指上划/页面下滚）时消失，往回看时出现，停手后延迟恢复
const HIDDEN_DELAY = 600;
const SWIPE_MIN = 8;
let lastTouchY = 0;
let lastScrollY = 0;
let showTimer: ReturnType<typeof setTimeout> | null = null;

function clearShowTimer(): void {
  if (showTimer !== null) {
    clearTimeout(showTimer);
    showTimer = null;
  }
}

function scheduleShow(): void {
  clearShowTimer();
  showTimer = setTimeout(() => {
    hidden.value = false;
    showTimer = null;
  }, HIDDEN_DELAY);
}

function onTouchStart(event: TouchEvent): void {
  lastTouchY = event.touches[0]?.clientY ?? 0;
  clearShowTimer();
}

function onTouchMove(event: TouchEvent): void {
  const y = event.touches[0]?.clientY ?? 0;
  const dy = lastTouchY - y;
  if (Math.abs(dy) < SWIPE_MIN) return;
  lastTouchY = y;
  if (open.value) return;
  if (dy > 0) {
    hidden.value = true;
    scheduleShow();
  } else {
    hidden.value = false;
    clearShowTimer();
  }
}

function onTouchEnd(): void {
  scheduleShow();
}

function onScroll(): void {
  const y = window.scrollY;
  const dy = y - lastScrollY;
  lastScrollY = y;
  if (y <= 1) {
    hidden.value = false;
    clearShowTimer();
    return;
  }
  if (Math.abs(dy) < 2 || open.value) return;
  if (dy > 0) {
    hidden.value = true;
    scheduleShow();
  } else {
    hidden.value = false;
    clearShowTimer();
  }
}

onMounted(() => {
  lastScrollY = window.scrollY;
  window.addEventListener('scroll', onScroll, {passive: true});
  window.addEventListener('touchstart', onTouchStart, {passive: true});
  window.addEventListener('touchmove', onTouchMove, {passive: true});
  window.addEventListener('touchend', onTouchEnd, {passive: true});
});

onBeforeUnmount(() => {
  clearShowTimer();
  window.removeEventListener('scroll', onScroll);
  window.removeEventListener('touchstart', onTouchStart);
  window.removeEventListener('touchmove', onTouchMove);
  window.removeEventListener('touchend', onTouchEnd);
});

function toggle(): void {
  open.value = !open.value;
  if (open.value) {
    hidden.value = false;
    clearShowTimer();
  }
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
    <Transition name="dock-menu">
      <div v-if="open" class="dock-menu" role="menu" aria-label="新增内容">
        <button type="button" class="dock-menu-item" role="menuitem" @click="choose('todo')">
          <svg class="dock-menu-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 6h11M9 12h11M9 18h11M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17" />
          </svg>
          <span>增加待办</span>
        </button>
        <button type="button" class="dock-menu-item" role="menuitem" @click="choose('note')">
          <svg class="dock-menu-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 4h14v16H5zM8 9h8M8 13h8M8 17h5" />
          </svg>
          <span>增加笔记</span>
        </button>
      </div>
    </Transition>

    <button
      type="button"
      class="dock-pill"
      :aria-expanded="open"
      aria-haspopup="menu"
      aria-label="新增内容"
      @click="toggle"
    >
      <span class="dock-plus" :class="{'is-open': open}" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
      </span>
      <span class="dock-hint">Start typing...</span>
    </button>
  </div>
</template>
