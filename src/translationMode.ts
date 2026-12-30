import {ref} from 'vue';

// 译文呈现方式：底部独立面板，或跟在每句英文原文下方
export type TranslationMode = 'panel' | 'inline';

const TRANSLATION_MODE_KEY = 'tepod:translation-mode';

function readTranslationMode(): TranslationMode {
  try {
    return localStorage.getItem(TRANSLATION_MODE_KEY) === 'inline' ? 'inline' : 'panel';
  } catch {
    return 'panel';
  }
}

export const translationMode = ref<TranslationMode>(readTranslationMode());

export function setTranslationMode(mode: TranslationMode): void {
  translationMode.value = mode;
  try {
    localStorage.setItem(TRANSLATION_MODE_KEY, mode);
  } catch {
    // 存储不可用时只影响持久化，不阻断本次会话
  }
}
