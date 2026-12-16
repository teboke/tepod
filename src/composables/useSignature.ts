import {computed, ref} from 'vue';
import type {EntryStorage} from '../utils';
import {
  markIntroSeen,
  normalizeSignatureName,
  readIntroSeen,
  readSignatureName,
  SIGNATURE_DEFAULT,
  writeSignatureName,
} from '../signatureStorage';

// 署名状态：名字 + 首启标记，独立于时间线数据，换名不影响任何条目
export function useSignature(storage?: EntryStorage) {
  const name = ref(readSignatureName(storage));
  const introSeen = ref(readIntroSeen(storage));
  const label = computed(() => `Clarity by ${name.value}.`);
  const isCustom = computed(() => name.value !== SIGNATURE_DEFAULT);

  // 保存新名字；失败时保留内存值让本次会话可用，归一化规则与存储层共用
  function saveName(next: string): boolean {
    const ok = writeSignatureName(next, storage);
    if (ok) name.value = normalizeSignatureName(next);
    return ok;
  }

  function finishIntro(): void {
    introSeen.value = true;
    markIntroSeen(storage);
  }

  return {name, label, isCustom, introSeen, saveName, finishIntro};
}
