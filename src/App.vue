<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref} from 'vue';
import {useLibrary} from './composables/useLibrary';
import {useEntries} from './composables/useEntries';
import {useFavorites} from './composables/useFavorites';
import {FAVORITES_KEY} from './favoritesStorage';
import EpisodeLibrary from './components/EpisodeLibrary.vue';
import PlayerView from './components/PlayerView.vue';
import EntryEditor from './components/EntryEditor.vue';
import VocabView from './components/VocabView.vue';
import ActionDock from './components/ActionDock.vue';
import MenuOverlay from './components/MenuOverlay.vue';
import {menuOpen} from './menuState';
import {vibrate} from './haptics';
import type {Entry, NoteTag, TodoItem} from './types';

const library = useLibrary();
const entries = useEntries();
const favorites = useFavorites();
const episodes = library.episodes;
const selectedEpisode = library.selectedEpisode;
const captions = library.captions;

// 菜单覆盖层不占 hash 路由，这里只识别原有四个视图
const STATIC_VIEWS = ['library', 'vocab'] as const;
type StaticView = (typeof STATIC_VIEWS)[number];
type View = 'player' | 'editor' | StaticView;
const STATIC_ROUTES: Record<string, StaticView> = {
  '': 'library',
  '/vocab': 'vocab',
};

const view = ref<View>('library');
const libraryReady = ref(false);
const captionsLoading = ref(false);
const editorKind = ref<'todo' | 'note'>('todo');
const editorId = ref<string | null>(null);
const focusItemId = ref<string | null>(null);

const audioSrc = computed(() =>
  selectedEpisode.value ? library.audioSrcOf(selectedEpisode.value) : ''
);
const editorEntry = computed<Entry | null>(() =>
  editorId.value ? entries.byId(editorId.value) : null
);
// 模板里的嵌套 ref 不会自动解包，显式展开一层
const allEntries = computed(() => entries.entries.value);
// 当前节目已标记的字幕时间点，传给播放器点亮句尾标记
const markedTimes = computed<number[]>(() =>
  allEntries.value
    .filter(
      (entry) =>
        entry.kind === 'note' &&
        entry.at !== undefined &&
        entry.episodeId === selectedEpisode.value?.meta.id
    )
    .map((entry) => (entry as {at: number}).at)
);

interface Route {
  view: View;
  episodeId?: string;
  editorId?: string;
  focusItemId?: string;
}

function parseRoute(): Route {
  const raw = window.location.hash.replace(/^#/, '');
  const [path, query = ''] = raw.split('?');
  const params = new URLSearchParams(query);

  const playing = path.match(/^\/episode\/(.+)$/);
  if (playing) return {view: 'player', episodeId: decodeURIComponent(playing[1])};

  const edited = path.match(/^\/edit\/(.+)$/);
  if (edited) {
    return {
      view: 'editor',
      editorId: decodeURIComponent(edited[1]),
      focusItemId: params.get('item') ?? undefined,
    };
  }

  return {view: STATIC_ROUTES[path] ?? 'library'};
}

let detailToken = 0;

// 先切视图再取字幕（B 方案）：播放器立即可用，字幕到位后自动填入
function syncView(): void {
  const route = parseRoute();
  const leavingEditorId = editorId.value;

  if (
    route.view === 'player' &&
    route.episodeId &&
    episodes.value.some((item) => item.meta.id === route.episodeId)
  ) {
    if (leavingEditorId) entries.removeIfBlank(leavingEditorId);
    entries.flush();
    library.select(route.episodeId);
    view.value = 'player';
    editorId.value = null;
    const token = ++detailToken;
    captionsLoading.value = true;
    void library
      .loadDetail(route.episodeId)
      .catch(() => {
        // 字幕加载失败时保留空列表，播放器仍可用
      })
      .finally(() => {
        if (token === detailToken) captionsLoading.value = false;
      });
  } else if (route.view === 'editor' && route.editorId && entries.byId(route.editorId)) {
    detailToken++;
    captionsLoading.value = false;
    library.select(null);
    editorId.value = route.editorId;
    focusItemId.value = route.focusItemId ?? null;
    editorKind.value = entries.byId(route.editorId)?.kind ?? 'todo';
    view.value = 'editor';
  } else {
    // 离开编辑页时清掉没填内容的草稿，并立即写盘
    if (leavingEditorId) entries.removeIfBlank(leavingEditorId);
    entries.flush();
    detailToken++;
    captionsLoading.value = false;
    library.select(null);
    editorId.value = null;
    view.value = STATIC_VIEWS.includes(route.view as StaticView)
      ? (route.view as StaticView)
      : 'library';
  }
}

function openEpisode(id: string, start?: number): void {
  try {
    const url = new URL(window.location.href);
    // 深链带来的 t 只属于被深链打开的那期，切换节目必须清掉，否则会串到别的进度
    if (start !== undefined && Number.isFinite(start)) {
      url.searchParams.set('t', String(Math.floor(start)));
    } else {
      url.searchParams.delete('t');
    }
    window.history.replaceState(null, '', url.toString());
  } catch {
    // file:// 页面可能拒绝 URL 更新，进度恢复仍可用
  }
  window.location.hash = `#/episode/${encodeURIComponent(id)}`;
}

// 新建即落库拿 id，用 pushState 压一条历史，侧滑返回自然回到主页
function openEditor(kind: 'todo' | 'note'): void {
  // 新建的散落待办/笔记不属于任何节目，在收藏视图里会被过滤掉。
  // 切回"全部"，返回主页时用户能看到刚写的内容。
  favorites.filterFavorites.value = false;
  const created = kind === 'todo' ? entries.addTodo() : entries.addNote();
  editorKind.value = kind;
  window.history.pushState(null, '', `#/edit/${encodeURIComponent(created.id)}`);
  syncView();
}

// 搜索 modal 底栏通往生词本页：modal 随主页卸载，inert 与滚动锁一并清理
function openVocab(): void {
  window.location.hash = '#/vocab';
}

function editEntry(id: string, itemId?: string): void {
  const query = itemId ? `?item=${encodeURIComponent(itemId)}` : '';
  window.location.hash = `#/edit/${encodeURIComponent(id)}${query}`;
}

// 主页/搜索结果勾选待办：状态切换时给一次轻触确认
function onToggleItem(entryId: string, itemId: string): void {
  entries.toggleItem(entryId, itemId);
  vibrate('tick');
}

// 播放器标记：同一时间点复用已有笔记，否则新建；都打开编辑页让用户写内容
function markAt(at: number): void {
  if (!selectedEpisode.value) return;
  vibrate('confirm');
  const target = entries.findOrCreateMarker(selectedEpisode.value.meta.id, at);
  editEntry(target.id);
}

// 格式非法时导出损坏原文：外部备份，不声称已备份到本地
function downloadDamaged(): void {
  const text = entries.exportDamaged();
  if (!text) return;
  const blob = new Blob([text], {type: 'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'tepod-entries-damaged.json';
  a.click();
  URL.revokeObjectURL(url);
}

// 确认后清空损坏数据回到空列表
function resetDamaged(): void {
  if (window.confirm('本地数据格式损坏，清空后无法恢复。确定继续？')) entries.resetDamaged();
}

// 编辑页输入即保存，不跳转
function onEditorChange(fields: {
  title?: string;
  body?: string;
  items?: TodoItem[];
  episodeId?: string;
  tags?: NoteTag[];
}): void {
  if (editorId.value) entries.update(editorId.value, fields);
}

// 页面被关闭或切到后台时立即写盘：补上防抖定时器来不及触发的兜底。
// 格式非法时 flush 会被写保护 gate 拦截，不会覆盖损坏原文。
function onVisibilityChange(): void {
  if (document.visibilityState === 'hidden') entries.flush();
}
function onPageHide(): void {
  entries.flush();
}

// 删除后回主页，替换掉编辑页那条历史，侧滑不会弹回已删条目
function deleteEntry(): void {
  if (editorId.value) {
    vibrate('delete');
    entries.remove(editorId.value);
    editorId.value = null;
  }
  try {
    window.history.replaceState(null, '', `${location.pathname}${location.search}#/`);
  } catch {
    window.location.hash = '#/';
    return;
  }
  syncView();
}

function onHashChange(): void {
  syncView();
}

// 其他标签页改动收藏时同步内存镜像；storage 事件不会在当前写入页触发，无循环风险
function onStorage(event: StorageEvent): void {
  if (event.key === FAVORITES_KEY) favorites.syncFromStorage();
}

onMounted(async () => {
  window.addEventListener('hashchange', onHashChange);
  window.addEventListener('popstate', onHashChange);
  window.addEventListener('storage', onStorage);
  // 关页面/切后台兜底：防抖未触发时也要把最后输入写盘
  window.addEventListener('pagehide', onPageHide);
  document.addEventListener('visibilitychange', onVisibilityChange);
  await library.load();
  // 节目库就绪后清理已不存在的收藏 id，避免 count 虚高
  favorites.reconcile(new Set(episodes.value.map((item) => item.meta.id)));
  libraryReady.value = true;
  syncView();
});

onBeforeUnmount(() => {
  window.removeEventListener('hashchange', onHashChange);
  window.removeEventListener('popstate', onHashChange);
  window.removeEventListener('storage', onStorage);
  window.removeEventListener('pagehide', onPageHide);
  document.removeEventListener('visibilitychange', onVisibilityChange);
});
</script>

<template>
  <div
    class="app"
    :class="{
      'library-view': view === 'library',
      'menu-open': menuOpen,
      'is-player': view === 'player',
      'is-locked': entries.formatInvalid.value,
    }"
  >
    <div v-if="entries.formatInvalid.value" class="data-notice data-notice--danger" role="alert">
      <span>本地数据格式损坏，已暂停写入以保护原始内容。此时无法编辑或新增内容，写的内容不会保存。请先导出原文留存，或清空后重新开始。</span>
      <button type="button" @click="downloadDamaged">导出损坏原文</button>
      <button type="button" @click="resetDamaged">清空并重来</button>
    </div>
    <div v-else-if="entries.writeError.value" class="data-notice" role="status">
      <span>{{ entries.writeError.value }}</span>
      <button type="button" @click="entries.retryWrite()">重试保存</button>
    </div>
    <div v-else-if="favorites.writeError.value" class="data-notice" role="status">
      <span>{{ favorites.writeError.value }}</span>
      <button type="button" @click="favorites.retryWrite()">重试保存</button>
    </div>
    <template v-if="view === 'library'">
      <EpisodeLibrary
        :episodes="episodes"
        :entries="allEntries"
        :library-ready="libraryReady"
        @select="openEpisode"
        @toggle="onToggleItem"
        @edit="editEntry"
        @vocab="openVocab"
      />
      <ActionDock @create="openEditor" />
    </template>
    <VocabView
      v-else-if="view === 'vocab'"
      :episodes="episodes"
      :entries="allEntries"
      @select="openEpisode"
      @toggle="onToggleItem"
      @edit="editEntry"
    />
    <PlayerView
      v-else-if="view === 'player' && selectedEpisode"
      :key="selectedEpisode.meta.id"
      :episode="selectedEpisode"
      :captions="captions"
      :captions-loading="captionsLoading"
      :audio-src="audioSrc"
      :marked-times="markedTimes"
      @mark="markAt"
    />
    <EntryEditor
      v-else-if="view === 'editor'"
      :key="`${editorId ?? ''}:${focusItemId ?? ''}`"
      :kind="editorKind"
      :entry="editorEntry"
      :episodes="episodes"
      :make-item="entries.makeItem"
      :focus-item-id="focusItemId"
      @change="onEditorChange"
      @delete="deleteEntry"
    />
    <MenuOverlay />
  </div>
</template>
