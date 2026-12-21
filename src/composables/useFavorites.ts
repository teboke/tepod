import {computed, ref} from 'vue';
import type {EntryStorage} from '../utils';
import {readFavorites, writeFavorites} from '../favoritesStorage';

// 模块级单例：播放器书签、主页头部 tab、主页列表过滤共享同一份状态。
// 页面刷新会重置——收藏的持久来源是 localStorage，这里只是运行时的镜像。
const ids = ref<Set<string>>(new Set(readFavorites()));
const filterFavorites = ref(false);
const writeError = ref<string | null>(null);

// 用传入的存储重建内存状态，仅供测试注入；生产路径靠上面的初始化。
function load(storage?: EntryStorage): void {
  ids.value = new Set(readFavorites(storage));
  filterFavorites.value = false;
}

function persist(): void {
  const ok = writeFavorites([...ids.value]);
  writeError.value = ok ? null : '收藏写入失败，当前改动仅在内存中';
}

// 其他标签页写入 localStorage 后调用：重读内存镜像。
// 不写盘（避免与写入方来回打架），也不动 filterFavorites（视图状态属于本标签页）。
function syncFromStorage(storage?: EntryStorage): void {
  ids.value = new Set(readFavorites(storage));
}

// 节目库变化后清理失效 id：只保留仍存在于节目库里的收藏。
// 有变化才写盘，避免每次启动都无谓写入。
function reconcile(validIds: ReadonlySet<string>): void {
  const valid = new Set([...ids.value].filter((id) => validIds.has(id)));
  if (valid.size === ids.value.size) return;
  ids.value = valid;
  persist();
}

function isFavorite(id: string): boolean {
  return ids.value.has(id);
}

function toggle(id: string): boolean {
  const next = new Set(ids.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  ids.value = next;
  persist();
  return next.has(id);
}

const count = computed(() => ids.value.size);

export function useFavorites() {
  return {
    ids,
    filterFavorites,
    writeError,
    count,
    isFavorite,
    toggle,
    retryWrite: persist,
    reconcile,
    syncFromStorage,
    load,
  };
}
