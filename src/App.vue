<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref} from 'vue';
import {useLibrary} from './composables/useLibrary';
import {useEntries} from './composables/useEntries';
import EpisodeLibrary from './components/EpisodeLibrary.vue';
import PlayerView from './components/PlayerView.vue';
import EntryEditor from './components/EntryEditor.vue';
import ActionDock from './components/ActionDock.vue';
import type {Entry, TodoItem} from './types';

const library = useLibrary();
const entries = useEntries();
const episodes = library.episodes;
const selectedEpisode = library.selectedEpisode;
const captions = library.captions;
const view = ref<'library' | 'player' | 'editor'>('library');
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
  view: 'library' | 'player' | 'editor';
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

  return {view: 'library'};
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
    view.value = 'library';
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
  const created = kind === 'todo' ? entries.addTodo() : entries.addNote();
  editorKind.value = kind;
  window.history.pushState(null, '', `#/edit/${encodeURIComponent(created.id)}`);
  syncView();
}

function editEntry(id: string, itemId?: string): void {
  const query = itemId ? `?item=${encodeURIComponent(itemId)}` : '';
  window.location.hash = `#/edit/${encodeURIComponent(id)}${query}`;
}

// 播放器标记：记住时间点，打开编辑页让用户写内容
function markAt(at: number): void {
  if (!selectedEpisode.value) return;
  const created = entries.addMarker(selectedEpisode.value.meta.id, at);
  editorKind.value = 'note';
  window.history.pushState(null, '', `#/edit/${encodeURIComponent(created.id)}`);
  syncView();
}

// 编辑页输入即保存，不跳转
function onEditorChange(fields: {
  title?: string;
  body?: string;
  items?: TodoItem[];
  episodeId?: string;
}): void {
  if (editorId.value) entries.update(editorId.value, fields);
}

// 删除后回主页，替换掉编辑页那条历史，侧滑不会弹回已删条目
function deleteEntry(): void {
  if (editorId.value) {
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

onMounted(async () => {
  window.addEventListener('hashchange', onHashChange);
  window.addEventListener('popstate', onHashChange);
  await library.load();
  syncView();
});

onBeforeUnmount(() => {
  window.removeEventListener('hashchange', onHashChange);
  window.removeEventListener('popstate', onHashChange);
});
</script>

<template>
  <div class="app" :class="{'library-view': view === 'library'}">
    <template v-if="view === 'library'">
      <EpisodeLibrary
        :episodes="episodes"
        :entries="allEntries"
        @select="openEpisode"
        @toggle="entries.toggleItem"
        @edit="editEntry"
      />
      <ActionDock @create="openEditor" />
    </template>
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
  </div>
</template>
