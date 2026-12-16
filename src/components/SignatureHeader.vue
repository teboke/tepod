<script lang="ts">
// 模块级：本次页面加载是否已播过逐字动画。冷启动（刷新/新标签）会重置为 false，
// 而路由切回主页只是组件重新 mount、模块不重载，标志保持 true —— 据此区分两者。
// 用对象持有，便于传给状态机；只有动画真正启动才把 value 置 true。
const typingFlag = {value: false};
</script>

<script setup lang="ts">
import {nextTick, onBeforeUnmount, onMounted, ref} from 'vue';

import {useSignature} from '../composables/useSignature';
import {useSignatureTyping} from '../composables/useSignatureTyping';
import {SIGNATURE_DEFAULT, SIGNATURE_MAX_LENGTH, sanitizeSignature} from '../signatureStorage';

const signature = useSignature();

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
});
const {editing, segments, showCursor} = typing;

const draft = ref('');
const inputEl = ref<HTMLInputElement | null>(null);
let pressTimer = 0;

onMounted(() => typing.mount());

function startEdit(): void {
  if (editing.value) return;
  typing.markEdited();
  draft.value = signature.name.value === SIGNATURE_DEFAULT ? '' : signature.name.value;
  editing.value = true;
  void nextTick(() => {
    inputEl.value?.focus();
    inputEl.value?.select();
  });
}

// 输入即时过滤：只保留英文字母与空格，超长截断；保证屏上所见即最终所存
function onDraftInput(event: Event): void {
  const input = event.target as HTMLInputElement;
  const next = sanitizeSignature(input.value).slice(0, SIGNATURE_MAX_LENGTH);
  draft.value = next;
  if (input.value !== next) input.value = next;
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

// 长按兜底：点不中名字按钮时，长按名字也能进编辑（汉堡是装饰，不参与）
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
          type="text"
          inputmode="text"
          autocapitalize="off"
          autocomplete="off"
          spellcheck="false"
          @input="onDraftInput"
          placeholder="you"
          aria-label="输入署名名字"
          @keydown.enter.prevent="commit"
          @keydown.esc.prevent="cancel"
          @blur="commit"
        />{{ segments.typedDot }}<span v-if="showCursor" class="sig-cursor" aria-hidden="true"></span></span>
    </h1>
    <svg class="head-menu" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7h16M4 12h11M4 17h7" />
    </svg>
  </div>
</template>
