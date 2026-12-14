<script setup lang="ts">
import {ref} from 'vue';
import {useOutsideClick} from '../composables/useOutsideClick';

const emit = defineEmits<{create: [kind: 'todo' | 'note']}>();

const root = ref<HTMLElement | null>(null);
const open = ref(false);

useOutsideClick(root, () => {
  open.value = false;
});

function toggle(): void {
  open.value = !open.value;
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
  <div ref="root" class="action-dock" @keydown="onKeydown">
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
