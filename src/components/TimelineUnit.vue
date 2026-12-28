<script setup lang="ts">
import {computed} from 'vue';
import {NOTE_TAGS, type HighlightMap, type NoteEntry, type NoteTag} from '../types';
import {entryHtml, formatDuration, formatTime, progressPercent, readProgress, showName, tagLabel} from '../utils';
import type {TimelineUnit} from '../timeline';
import CheckIcon from './CheckIcon.vue';
import TagIcon from './TagIcon.vue';

// 主页时间线与搜索 modal 共用的最小渲染单元：同一份模板、同一套动作、同一套样式。
// highlights 是可选的命中高亮，主页不传，搜索按命中字段传入。
const props = defineProps<{unit: TimelineUnit; highlights?: HighlightMap; showSource?: boolean}>();
const emit = defineEmits<{
  select: [id: string, start?: number];
  toggle: [entryId: string, itemId: string];
  edit: [id: string, itemId?: string];
}>();

const RING_RADIUS = 7;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function progress(episodeId: string, duration: number): number {
  return progressPercent(readProgress(episodeId), duration);
}

function ringDash(episodeId: string, duration: number): string {
  const filled = RING_CIRCUMFERENCE * (progress(episodeId, duration) / 100);
  return `${filled} ${RING_CIRCUMFERENCE - filled}`;
}

function dueLabel(due: string): string {
  const today = new Date();
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const d = new Date(`${due}T00:00:00`);
  const days = Math.round((d.getTime() - t0) / 86400000);
  if (days === 0) return '今天截止';
  if (days === 1) return '明天截止';
  if (days < 0) return `已过期 ${Math.abs(days)} 天`;
  return `截止 ${d.getMonth() + 1}/${d.getDate()}`;
}

function dueOverdue(due: string): boolean {
  const today = new Date();
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return new Date(`${due}T00:00:00`).getTime() < t0;
}

function completedAtLabel(at?: number): string | undefined {
  return at ? `完成于 ${new Date(at).toLocaleDateString('zh-CN')}` : undefined;
}

function html(field: keyof Omit<HighlightMap, 'rows'>, text: string, rowKey?: string): string {
  const ranges = rowKey ? props.highlights?.rows?.[rowKey] : props.highlights?.[field];
  return entryHtml(text, ranges);
}

const tagEntries = Object.entries(NOTE_TAGS) as [NoteTag, string][];

function activeTags(entry: NoteEntry): [NoteTag, string][] {
  return tagEntries.filter(([tag]) => entry.tags?.includes(tag));
}

// 拍平展示时（搜索）补上主页靠节目卡嵌套提供的归属上下文
const source = computed(() => {
  if (!props.showSource || props.unit.kind === 'episode' || !('episode' in props.unit)) return '';
  return `${showName(props.unit.episode)} · ${props.unit.episode.meta.title}`;
});

function onLinkClick(event: MouseEvent): void {
  const target = event.target as HTMLElement;
  if (target.closest('a.tl-link')) event.stopPropagation();
}
</script>

<template>
  <p v-if="source" class="tl-source">
    <svg class="tl-source-arrow" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2.5 2C2.5 5.6 3.4 7 8 7M6 5l2 2-2 2" />
    </svg>
    <span v-html="entryHtml(source)"></span>
  </p>
  <!-- 节目卡头 -->
  <button
    v-if="unit.kind === 'episode'"
    type="button"
    class="tl-entry"
    @click="emit('select', unit.episode.meta.id)"
    @click.capture="onLinkClick"
  >
    <p class="tl-show">
      <span v-html="html('show', showName(unit.episode))"></span>
      <span class="tl-dot">·</span>
      <span class="tl-time">
        <span class="tl-duration">{{ formatDuration(unit.episode.meta.duration) }}</span>
        <svg
          v-if="progress(unit.episode.meta.id, unit.episode.meta.duration) > 0"
          class="progress-ring"
          viewBox="0 0 18 18"
          aria-hidden="true"
        >
          <circle class="ring-track" cx="9" cy="9" :r="RING_RADIUS" />
          <circle
            class="ring-fill"
            cx="9"
            cy="9"
            :r="RING_RADIUS"
            :stroke-dasharray="ringDash(unit.episode.meta.id, unit.episode.meta.duration)"
          />
        </svg>
      </span>
    </p>
    <h2 v-html="html('title', unit.episode.meta.title)"></h2>
    <p v-if="unit.episode.meta.summary" class="tl-summary" v-html="html('summary', unit.episode.meta.summary)"></p>
  </button>

  <!-- 节目内待办组：组名连同子项整块渲染，搜索命中组名时也能看到具体内容 -->
  <div v-else-if="unit.kind === 'linked-group'" class="linked-group-block">
    <button
      v-if="unit.title.trim()"
      type="button"
      class="entry-title secondary-title"
      @click="emit('edit', unit.entryId)"
      @click.capture="onLinkClick"
    >
      <h3 v-html="html('title', unit.title)"></h3>
    </button>
    <TimelineUnit
      v-for="row in unit.rows"
      :key="row.key"
      :unit="{kind: 'todo-row', date: unit.date, timestamp: unit.timestamp, row}"
      :highlights="{rows: highlights?.rows}"
      @toggle="(id, itemId) => emit('toggle', id, itemId)"
      @edit="(id, itemId) => emit('edit', id, itemId)"
    />
  </div>

  <!-- 待办子项：节目内与散落清单共用同一行 -->
  <div v-else-if="unit.kind === 'todo-row'" class="linked-todo">
    <span
      v-if="unit.row.item.dueDate && !unit.row.item.done"
      class="due-tag"
      :class="{'is-overdue': dueOverdue(unit.row.item.dueDate)}"
    >
      {{ dueLabel(unit.row.item.dueDate) }}
    </span>
    <div class="linked-row">
      <button
        type="button"
        class="tl-check"
        :class="{'is-done': unit.row.item.done}"
        :aria-label="unit.row.item.done ? '标记为未完成' : '标记为完成'"
        :title="completedAtLabel(unit.row.item.completedAt)"
        @click="emit('toggle', unit.row.entryId, unit.row.item.id)"
      >
        <CheckIcon />
      </button>
      <button
        type="button"
        class="linked-text entry-body"
        @click="emit('edit', unit.row.entryId, unit.row.item.id)"
        @click.capture="onLinkClick"
      >
        <span :class="{'is-done': unit.row.item.done}" v-html="html('text', unit.row.item.text, unit.row.key)"></span>
      </button>
    </div>
  </div>

  <!-- 节目内笔记：标题、正文、跳转播放 -->
  <div v-else-if="unit.kind === 'linked-note'" class="linked-note-block">
    <button
      v-if="unit.entry.title.trim()"
      type="button"
      class="entry-title secondary-title"
      @click="emit('edit', unit.entry.id)"
      @click.capture="onLinkClick"
    >
      <h3 v-html="html('title', unit.entry.title)"></h3>
    </button>
    <button
      type="button"
      class="linked-note entry-body"
      @click="emit('edit', unit.entry.id)"
      @click.capture="onLinkClick"
    >
      <span v-html="html('body', unit.entry.body)"></span>
    </button>
    <div v-if="activeTags(unit.entry).length || unit.entry.at !== undefined" class="note-meta">
      <span
        v-for="[tag, label] in activeTags(unit.entry)"
        :key="tag"
        class="tl-tag"
      ><TagIcon /><span v-html="html('tags', tagLabel(tag))"></span></span>
      <button
        v-if="unit.entry.at !== undefined"
        type="button"
        class="note-timestamp"
        @click="emit('select', unit.episode.meta.id, unit.entry.at)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6v6l4 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z" /></svg>
        {{ formatTime(unit.entry.at) }} · 跳转播放
      </button>
    </div>
  </div>

  <!-- 散落待办组 -->
  <div v-else-if="unit.kind === 'todo-group'" class="tl-todo tl-todo-group">
    <button
      v-if="unit.title.trim()"
      type="button"
      class="entry-title secondary-title"
      @click="emit('edit', unit.entryId)"
      @click.capture="onLinkClick"
    >
      <h2 v-html="html('title', unit.title)"></h2>
    </button>
    <div class="tl-group-items">
      <div v-for="row in unit.rows" :key="row.key" class="tl-group-row">
        <span
          v-if="row.item.dueDate && !row.item.done"
          class="due-tag"
          :class="{'is-overdue': dueOverdue(row.item.dueDate)}"
        >
          {{ dueLabel(row.item.dueDate) }}
        </span>
        <div class="linked-row">
          <button
            type="button"
            class="tl-check"
            :class="{'is-done': row.item.done}"
            :aria-label="row.item.done ? '标记为未完成' : '标记为完成'"
            :title="completedAtLabel(row.item.completedAt)"
            @click="emit('toggle', row.entryId, row.item.id)"
          >
            <CheckIcon />
          </button>
          <button
            type="button"
            class="linked-text entry-body"
            @click="emit('edit', row.entryId, row.item.id)"
            @click.capture="onLinkClick"
          >
            <span :class="{'is-done': row.item.done}" v-html="html('text', row.item.text, row.key)"></span>
          </button>
        </div>
      </div>
    </div>
  </div>

  <!-- 空清单 -->
  <div v-else-if="unit.kind === 'todo-empty'" class="tl-todo">
    <button type="button" class="entry-title" @click="emit('edit', unit.entry.id)">
      <h2 v-html="html('title', unit.entry.title)"></h2>
    </button>
    <p class="linked-group-head">空清单 · 点此继续添加</p>
  </div>

  <!-- 散落笔记 -->
  <div v-else-if="unit.kind === 'loose-note'" class="tl-note">
    <button
      v-if="unit.entry.title.trim()"
      type="button"
      class="entry-title secondary-title"
      @click="emit('edit', unit.entry.id)"
      @click.capture="onLinkClick"
    >
      <h2 v-html="html('title', unit.entry.title)"></h2>
    </button>
    <button type="button" class="tl-entry" @click="emit('edit', unit.entry.id)" @click.capture="onLinkClick">
      <p class="tl-note-full entry-body" v-html="html('body', unit.entry.body)"></p>
    </button>
    <div v-if="activeTags(unit.entry).length" class="note-meta">
      <span
        v-for="[tag, label] in activeTags(unit.entry)"
        :key="tag"
        class="tl-tag"
      ><TagIcon /><span v-html="html('tags', tagLabel(tag))"></span></span>
    </div>
  </div>
</template>
