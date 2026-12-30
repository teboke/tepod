<script setup lang="ts">
// 顶部区域下方的覆盖层：遮住主页内容，顶部不动，汉堡原地变 X，Esc / X 退出
import {nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import MenuView from './MenuView.vue';
import {useScrollLock} from '../composables/useScrollLock';
import {closeMenu, menuOpen} from '../menuState';

const top = ref(0);
const {lock, unlock} = useScrollLock(() => '.menu-overlay');
let headObserver: ResizeObserver | null = null;

// 覆盖层从吸顶后的顶部区域下沿开始，保证顶部零位移
function measureTop(): void {
  const head = document.querySelector('.library-head');
  if (head) top.value = head.getBoundingClientRect().bottom;
}

watch(menuOpen, async (open) => {
  if (open) {
    await nextTick();
    // 等吸顶布局落定后再测，并持续跟随 header 高度变化，避免覆盖层压住顶部区域
    requestAnimationFrame(() => {
      if (!menuOpen.value) return;
      measureTop();
      headObserver?.disconnect();
      const head = document.querySelector('.library-head');
      if (head) {
        headObserver = new ResizeObserver(measureTop);
        headObserver.observe(head);
      }
    });
    lock();
    return;
  }
  headObserver?.disconnect();
  headObserver = null;
  unlock();
});

function onKeydown(event: KeyboardEvent): void {
  if (menuOpen.value && event.key === 'Escape') {
    event.preventDefault();
    closeMenu();
  }
}

function onResize(): void {
  if (menuOpen.value) measureTop();
}

onMounted(() => {
  document.addEventListener('keydown', onKeydown);
  window.addEventListener('resize', onResize);
});
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown);
  window.removeEventListener('resize', onResize);
  unlock();
});
</script>

<template>
  <Teleport to="body">
    <Transition name="menu-overlay">
      <div v-if="menuOpen" class="menu-overlay-wrap">
        <!-- 盖住主页内容卡片在顶部区域上方与两侧透出的阴影，并多盖 2px 与覆盖层重叠，避免高分屏小数像素边界露出 1px 接缝 -->
        <div class="menu-top-cover" :style="{height: `${top + 2}px`}"></div>
        <div
          class="menu-overlay"
          :style="{top: `${top}px`}"
          role="dialog"
          aria-modal="true"
          aria-label="更多"
        >
          <div class="menu-overlay-inner">
            <MenuView />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
