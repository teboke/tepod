<script lang="ts">
// 模块级：本次页面加载是否已播过逐字动画。冷启动（刷新/新标签）会重置为 false，
// 而路由切回主页只是组件重新 mount、模块不重载，标志保持 true —— 据此区分两者。
// 用对象持有，便于传给状态机；只有动画真正启动才把 value 置 true。
const typingFlag = {value: false};
</script>

<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onMounted, ref} from 'vue';

import {useSignature} from '../composables/useSignature';
import {useSignatureTyping} from '../composables/useSignatureTyping';
import {closeMenu, menuOpen, openMenu} from '../menuState';
import {LIBRARY_PHRASE, MENU_PHRASE} from '../signatureTyping';
import {
  filterDraft,
  isComposing,
  shouldCommitOnEnter,
  SIGNATURE_DEFAULT,
} from '../signatureStorage';

const signature = useSignature();
const emit = defineEmits<{search: []}>();

// 菜单视图只换 lead/by 文案，字号、字体、逐字进度、编辑与光标全部沿用同一套状态机
const phrase = computed(() => (menuOpen.value ? MENU_PHRASE : LIBRARY_PHRASE));

// 逐字动画：冷启动播一次；路由切回或 reduced-motion 直接跳过
const prefersReduced =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const typing = useSignatureTyping({
  name: signature.name,
  introSeen: signature.introSeen,
  playedThisPageLoad: typingFlag,
  prefersReducedMotion: prefersReduced,
  finishIntro: () => signature.finishIntro(),
  phrase,
});
const {editing, segments, showCursor} = typing;

const draft = ref('');
const inputEl = ref<HTMLInputElement | null>(null);
const rejecting = ref(false);
let pressTimer = 0;
let rejectTimer = 0;
let rejectRaf = 0;
let composing = false;
let compositionEndedAt: number | null = null;

onMounted(() => typing.mount());

function startEdit(): void {
  if (editing.value) return;
  typing.markEdited();
  composing = false;
  compositionEndedAt = null;
  rejecting.value = false;
  draft.value = signature.name.value === SIGNATURE_DEFAULT ? '' : signature.name.value;
  editing.value = true;
  void nextTick(() => {
    inputEl.value?.focus();
    inputEl.value?.select();
  });
}

// 组合期（拼音/候选词）完全不碰输入框，只让浏览器和输入法管理候选串
function onCompositionStart(): void {
  composing = true;
}

function onCompositionEnd(event: Event): void {
  composing = false;
  compositionEndedAt = Date.now();
  // Safari 的 compositionend 可能先于最后一次 input，这里主动收一次最终值
  applyDraft(event.target as HTMLInputElement);
}

// 非法字符被剔除时给一次瞬时拒绝反馈；重复触发先清旧定时器再重来
function flashReject(): void {
  rejecting.value = false;
  if (rejectTimer) window.clearTimeout(rejectTimer);
  if (rejectRaf) cancelAnimationFrame(rejectRaf);
  rejectRaf = requestAnimationFrame(() => {
    rejectRaf = 0;
    rejecting.value = true;
    rejectTimer = window.setTimeout(() => {
      rejecting.value = false;
      rejectTimer = 0;
    }, 420);
  });
}

function applyDraft(input: HTMLInputElement): void {
  const result = filterDraft(input.value);
  draft.value = result.value;
  if (input.value !== result.value) input.value = result.value;
  if (result.rejected) flashReject();
}

function onDraftInput(event: Event): void {
  const e = event as InputEvent;
  // 组合期不改写 DOM、不动 draft；Android 不发 composition 事件时靠 isComposing/inputType 兜底
  if (composing || isComposing(e)) return;
  applyDraft(e.target as HTMLInputElement);
}

// Enter 默认提交；组合中或紧邻 compositionend 的选字 Enter 让给输入法
function onKeydownEnter(event: KeyboardEvent): void {
  if (!shouldCommitOnEnter(event, composing, Date.now(), compositionEndedAt)) return;
  event.preventDefault();
  commit();
}

function commit(): void {
  if (!editing.value) return;
  editing.value = false;
  signature.saveName(draft.value);
}

// Esc 放弃：先关编辑态，随后触发的 blur 会因 editing 已 false 而跳过提交
function cancel(): void {
  editing.value = false;
}

// 长按兜底：点不中名字按钮时，长按名字也能进编辑（汉堡是独立入口，不参与）
function onPressStart(): void {
  if (pressTimer) window.clearTimeout(pressTimer);
  pressTimer = window.setTimeout(() => {
    pressTimer = 0;
    startEdit();
  }, 500);
}

function onPressEnd(): void {
  if (!pressTimer) return;
  window.clearTimeout(pressTimer);
  pressTimer = 0;
}

onBeforeUnmount(() => {
  typing.dispose();
  if (pressTimer) window.clearTimeout(pressTimer);
  if (rejectTimer) window.clearTimeout(rejectTimer);
  if (rejectRaf) cancelAnimationFrame(rejectRaf);
});
</script>

<template>
  <div class="head-title-row">
    <h1 class="head-title">
      <span class="sig-lead">{{ segments.typedLead }}</span><span
        v-if="segments.showByline"
        class="sig-byline"
      >{{ segments.typedBy }}<button
          v-if="!editing && segments.showName"
          type="button"
          class="sig-name"
          aria-label="修改署名"
          @click="startEdit"
          @touchstart.passive="onPressStart"
          @touchend="onPressEnd"
          @touchmove="onPressEnd"
          @touchcancel="onPressEnd"
          @contextmenu.prevent
        >{{ segments.typedName }}</button><input
          v-else-if="editing"
          ref="inputEl"
          :value="draft"
          class="sig-name sig-name-input"
          :class="{'sig-name-input--reject': rejecting}"
          type="text"
          inputmode="text"
          autocapitalize="off"
          autocomplete="off"
          spellcheck="false"
          @input="onDraftInput"
          @compositionstart="onCompositionStart"
          @compositionend="onCompositionEnd"
          placeholder="you"
          aria-label="输入署名名字"
          @keydown.enter="onKeydownEnter"
          @keydown.esc.prevent="cancel"
          @blur="commit"
        />{{ segments.typedDot }}<span v-if="showCursor" class="sig-cursor" aria-hidden="true"></span></span>
    </h1>
    <div class="head-actions">
      <button
        type="button"
        class="head-search"
        :class="{'is-hidden': menuOpen}"
        aria-label="搜索主页内容"
        :tabindex="menuOpen ? -1 : 0"
        @click="emit('search')"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M16.5 7A7 7 0 1 0 16.2 15.8" />
          <path d="M16.4 15.6l4.1 4.4" />
        </svg>
      </button>
      <button
        type="button"
        class="head-menu"
        :class="{'is-open': menuOpen}"
        :aria-label="menuOpen ? '关闭更多页面' : '打开更多页面'"
        :aria-expanded="menuOpen"
        @click="menuOpen ? closeMenu() : openMenu()"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <g class="menu-bars">
            <path d="M4.2 7.1q6.5-0.7 15.4 0.2" />
            <path d="M4.4 12.2q5.2 0.5 10.4-0.3" />
            <path d="M4.1 17.3q4.2-0.6 7.2 0.1" />
          </g>
          <g class="menu-cross">
            <path d="M5.4 5.6q6.6 6.2 13.2 12.8" />
            <path d="M18.6 5.8q-6.4 6.4-13 12.6" />
          </g>
        </svg>
      </button>
    </div>
  </div>
</template>
