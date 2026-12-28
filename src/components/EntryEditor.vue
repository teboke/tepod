<script setup lang="ts">
import {computed, nextTick, onMounted, ref, watch} from 'vue';
import {NOTE_TAGS, type Entry, type Episode, type NoteTag, type TodoItem} from '../types';
import {useOutsideClick} from '../composables/useOutsideClick';
import {vibrate} from '../haptics';
import DatePicker from './DatePicker.vue';
import BottomSheet from './BottomSheet.vue';
import EpisodePickerSheet from './EpisodePickerSheet.vue';
import TrashIcon from './TrashIcon.vue';
import TagIcon from './TagIcon.vue';
import CheckIcon from './CheckIcon.vue';
import LinkIcon from './LinkIcon.vue';
import CalendarIcon from './CalendarIcon.vue';
import ChevronIcon from './ChevronIcon.vue';

const props = defineProps<{
  kind: 'todo' | 'note';
  entry?: Entry | null;
  episodes: Episode[];
  makeItem: (text?: string, episodeId?: string) => TodoItem;
  focusItemId?: string | null;
}>();

const emit = defineEmits<{
  change: [fields: {title?: string; body?: string; items?: TodoItem[]; episodeId?: string; tags?: NoteTag[]}];
  delete: [];
}>();

const confirmingDelete = ref(false);

const title = ref(props.entry ? props.entry.title : '');
const body = ref(props.entry?.kind === 'note' ? props.entry.body : '');
const items = ref<TodoItem[]>(
  props.entry?.kind === 'todo' ? props.entry.items.map((item) => ({...item})) : []
);
// 笔记的关联与标签都在整条上
const linked = ref(props.entry?.kind === 'note' ? props.entry.episodeId ?? '' : '');
const tags = ref<NoteTag[]>(
  props.entry?.kind === 'note' ? [...(props.entry.tags ?? [])] : []
);
const tagEntries = Object.entries(NOTE_TAGS) as [NoteTag, string][];
const titleEl = ref<HTMLInputElement | null>(null);
const bodyEl = ref<HTMLTextAreaElement | null>(null);

// 三点小菜单：menuFor 指向展开菜单的子项；确认删除时收起菜单，二者互斥
const menuFor = ref<string | null>(null);
const confirmingRemoveId = ref<string | null>(null);
// 底部弹层目标：deadline/item-link 指向待办子项；note-link 指向笔记整条
type SheetTarget =
  | {kind: 'deadline'; itemId: string}
  | {kind: 'item-link'; itemId: string}
  | {kind: 'note-link'}
  | null;
const sheet = ref<SheetTarget>(null);
// 弹层关闭后的焦点落点：菜单项会随菜单卸载，记录它所在行稳定的三点按钮
const sheetTrigger = ref<HTMLElement | null>(null);

// 外部点击监听挂在三点菜单本身：点编辑区里菜单以外的任何地方都能关闭
const menuEl = ref<HTMLElement | null>(null);
function setMenuEl(el: unknown): void {
  menuEl.value = (el as HTMLElement | null) ?? null;
}
// 忽略三点按钮本身：从一项菜单直接点另一项的三点时，不能把这次点击当成"外部点击"
// 否则 toggleMenu 刚切到新项，外点回调立刻把 menuFor 清空，菜单闪一下就关（看起来像"点了没反应"）
useOutsideClick(menuEl, () => {
  menuFor.value = null;
}, ['.edit-item-more']);

const linkedTitle = computed(
  () => props.episodes.find((episode) => episode.meta.id === linked.value)?.meta.title ?? '不关联'
);

// 删除按钮文案按类型区分：待办删整组，笔记删笔记；确认态只加前缀
const deleteLabel = computed(() => (props.kind === 'todo' ? '删除整组' : '删除笔记'));
const confirmDeleteLabel = computed(() => `确认${deleteLabel.value}`);

// 当前底部弹层针对的待办子项；笔记关联的弹层不指向任何子项
const sheetItem = computed(() => {
  const target = sheet.value;
  if (!target || target.kind === 'note-link') return null;
  return items.value.find((item) => item.id === target.itemId) ?? null;
});
// 关联弹层的选中值：待办取子项，笔记取整条
const linkSheetValue = computed(() =>
  sheet.value?.kind === 'note-link' ? linked.value : sheetItem.value?.episodeId ?? ''
);

// 三点按钮：打开时收起删除确认
function toggleMenu(item: TodoItem): void {
  confirmingRemoveId.value = null;
  if (menuFor.value === item.id) menuFor.value = null;
  else menuFor.value = item.id;
}

// 删除入口：先收起三点菜单，再进入行内确认
function requestRemove(item: TodoItem): void {
  menuFor.value = null;
  confirmingRemoveId.value = item.id;
}

function confirmRemove(id: string): void {
  vibrate('delete');
  removeItem(id);
  confirmingRemoveId.value = null;
}

// 打开底部弹层：先收起三点菜单，避免两者叠加
function openSheet(target: SheetTarget, event?: MouseEvent): void {
  const clicked = event?.currentTarget as HTMLElement | null;
  const rowTrigger = clicked?.closest('.edit-item')?.querySelector<HTMLElement>('.edit-item-more');
  sheetTrigger.value = rowTrigger ?? clicked ?? null;
  menuFor.value = null;
  confirmingRemoveId.value = null;
  sheet.value = target;
}

function closeSheet(): void {
  sheet.value = null;
}

function onSheetDate(value: string): void {
  if (!sheetItem.value) return;
  sheetItem.value.dueDate = value || undefined;
  closeSheet();
}

// 关联写回：待办落到子项，笔记落到整条，二者共用同一弹层
function onSheetLink(id: string): void {
  if (sheet.value?.kind === 'note-link') linked.value = id;
  else if (sheetItem.value) sheetItem.value.episodeId = id || undefined;
  closeSheet();
}

// 菜单里展示当前截止日期，避免和 DatePicker 的"今天/明天"文案重复
function dueLabel(item: TodoItem): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(item.dueDate ?? '')) return '未设置';
  const date = new Date(`${item.dueDate}T00:00:00`);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

let applying = false;
// 输入即同步到内存（App 层再防抖写盘），保证离开时数据已在
watch(
  [title, body, items, linked, tags],
  () => {
    if (applying) return;
    emit(
      'change',
      props.kind === 'todo'
        ? {title: title.value, items: items.value}
        : {title: title.value, body: body.value, episodeId: linked.value, tags: tags.value}
    );
  },
  {deep: true}
);

// 外部换条目时重置本地草稿
watch(
  () => props.entry?.id,
  () => {
    confirmingDelete.value = false;
    menuFor.value = null;
    confirmingRemoveId.value = null;
    closeSheet();
    applying = true;
    if (props.entry) title.value = props.entry.title;
    if (props.entry?.kind === 'todo') {
      items.value = props.entry.items.map((item) => ({...item}));
    } else if (props.entry?.kind === 'note') {
      body.value = props.entry.body;
      linked.value = props.entry.episodeId ?? '';
      tags.value = [...(props.entry.tags ?? [])];
    }
    nextTick(() => {
      applying = false;
    });
  }
);

// 所有清单输入框（textarea），用于聚焦与自动撑高
function itemInputs(): HTMLTextAreaElement[] {
  return Array.from(document.querySelectorAll<HTMLTextAreaElement>('.edit-item-input'));
}

// textarea 随内容自动变高，长文本折行不被截断
function autoGrow(el: HTMLTextAreaElement): void {
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

function growAll(): void {
  itemInputs().forEach(autoGrow);
}

// 光标：指定了子项就落那一行，否则待办落首行、笔记落正文
onMounted(() => {
  nextTick(() => {
    growAll();
    if (props.focusItemId) {
      const el = document.querySelector<HTMLTextAreaElement>(
        `.edit-item-input[data-item-id="${CSS.escape(props.focusItemId)}"]`
      );
      el?.focus();
      return;
    }
    if (props.kind === 'todo') focusFirstItem();
    else bodyEl.value?.focus();
  });
});

function focusFirstItem(): void {
  itemInputs()[0]?.focus();
}

function addItem(): void {
  items.value.push(props.makeItem());
}

function removeItem(id: string): void {
  // 至少保留一行：删最后一项时清空它而非移除，否则编辑页没有输入框可恢复
  const target = items.value.find((item) => item.id === id);
  if (!target) return;
  if (items.value.length === 1) {
    target.text = '';
    target.dueDate = undefined;
    target.episodeId = undefined;
  } else {
    items.value = items.value.filter((item) => item.id !== id);
  }
  if (menuFor.value === id) menuFor.value = null;
  if (confirmingRemoveId.value === id) confirmingRemoveId.value = null;
}

function itemLinkedTitle(item: TodoItem): string {
  return (
    props.episodes.find((episode) => episode.meta.id === item.episodeId)?.meta.title ?? '未关联'
  );
}

// 上下箭头移动清单项，到顶/到底不动
function moveItem(index: number, delta: number): void {
  const next = index + delta;
  if (next < 0 || next >= items.value.length) return;
  const list = [...items.value];
  [list[index], list[next]] = [list[next], list[index]];
  items.value = list;
}

function toggleItemDone(item: TodoItem): void {
  vibrate('tick');
  item.done = !item.done;
  if (item.done) item.completedAt = Date.now();
  else delete item.completedAt;
}

// 标题回车进入内容区
function onTitleEnter(): void {
  if (props.kind === 'todo') focusFirstItem();
  else bodyEl.value?.focus();
}

// 清单回车新增一行并聚焦（不换行，长文本靠自动折行）
async function onItemEnter(event: KeyboardEvent): Promise<void> {
  event.preventDefault();
  addItem();
  await nextTick();
  growAll();
  const inputs = itemInputs();
  inputs[inputs.length - 1]?.focus();
}

function toggleTag(tag: NoteTag): void {
  tags.value = tags.value.includes(tag)
    ? tags.value.filter((item) => item !== tag)
    : [...tags.value, tag];
}

function onDelete(): void {
  confirmingDelete.value = false;
  emit('delete');
}

// 空行按退格删掉这一行并聚焦上一行；至少保留一行
async function onItemBackspace(index: number, event: KeyboardEvent): Promise<void> {
  if (items.value[index].text !== '' || items.value.length === 1) return;
  event.preventDefault();
  removeItem(items.value[index].id);
  await nextTick();
  growAll();
  const inputs = itemInputs();
  inputs[Math.max(0, index - 1)]?.focus();
}

function onItemInput(event: Event): void {
  autoGrow(event.target as HTMLTextAreaElement);
}
</script>

<template>
  <section class="editor">
    <!-- 标题行：标题输入；笔记的关联入口留在标题行 -->
    <div class="editor-title-row">
      <input
        ref="titleEl"
        v-model="title"
        class="editor-title-input"
        type="text"
        maxlength="60"
        placeholder="写标题?"
        aria-label="标题"
        @keydown.enter.prevent="onTitleEnter"
      />
      <div v-if="kind === 'note'" class="episode-picker">
        <button
          type="button"
          class="picker-trigger"
          :class="{'has-link': linked}"
          :aria-expanded="sheet?.kind === 'note-link'"
          :aria-label="`关联节目：${linkedTitle}`"
          @click="openSheet(sheet?.kind === 'note-link' ? null : {kind: 'note-link'}, $event)"
        >
          <LinkIcon />
        </button>
      </div>
    </div>

    <!-- 内容区：待办=清单，笔记=正文 -->
    <div v-if="kind === 'todo'" class="edit-list">
      <div v-for="(item, index) in items" :key="item.id" class="edit-item">
        <div class="edit-row">
          <button
            type="button"
            class="tl-check"
            :class="{'is-done': item.done}"
            :aria-label="item.done ? '标记为未完成' : '标记为完成'"
            @click="toggleItemDone(item)"
          >
            <CheckIcon />
          </button>
          <textarea
            v-model="item.text"
            class="edit-item-input"
            :class="{'is-done': item.done}"
            :data-item-id="item.id"
            rows="1"
            aria-label="待办项"
            @input="onItemInput"
            @keydown.enter="onItemEnter"
            @keydown.backspace="onItemBackspace(index, $event)"
          ></textarea>
          <div class="edit-item-tools">
            <button
              type="button"
              class="edit-item-remove"
              :aria-label="`删除第 ${index + 1} 项`"
              :aria-expanded="confirmingRemoveId === item.id"
              @click="requestRemove(item)"
            >
              <TrashIcon />
            </button>
            <button
              type="button"
              class="edit-item-more"
              :class="{'is-active': menuFor === item.id, 'has-attrs': !!item.episodeId || !!item.dueDate}"
              :aria-label="`设置第 ${index + 1} 项`"
              :aria-expanded="menuFor === item.id"
              @click="toggleMenu(item)"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" /></svg>
            </button>
            <div class="edit-item-move">
              <button v-if="index > 0" type="button" aria-label="上移" @click="moveItem(index, -1)">
                <ChevronIcon direction="up" />
              </button>
              <button v-if="index < items.length - 1" type="button" aria-label="下移" @click="moveItem(index, 1)">
                <ChevronIcon direction="down" />
              </button>
            </div>
          </div>
        </div>

        <!-- 三点小菜单：只有「截止」「关联」，点击后关菜单、开对应底部弹层 -->
        <Transition name="panel">
          <div v-if="menuFor === item.id" :ref="setMenuEl" class="item-action-menu">
            <button type="button" class="item-action-option" @click="openSheet({kind: 'deadline', itemId: item.id}, $event)">
              <CalendarIcon class="action-icon" :class="{'is-set': !!item.dueDate}" />
              <span class="action-text">截止</span>
              <span class="action-value" :class="{'is-set': item.dueDate}">{{ dueLabel(item) }}</span>
            </button>
            <button type="button" class="item-action-option" @click="openSheet({kind: 'item-link', itemId: item.id}, $event)">
              <LinkIcon class="action-icon" :class="{'is-set': !!item.episodeId}" />
              <span class="action-text">关联</span>
              <span class="action-value" :class="{'is-set': item.episodeId}">{{ itemLinkedTitle(item) }}</span>
            </button>
          </div>
        </Transition>

        <!-- 删除确认：由工具栏删除入口进入，与三点菜单互斥 -->
        <Transition name="panel">
          <div v-if="confirmingRemoveId === item.id" class="item-remove-confirm">
            <button type="button" class="remove-confirm-yes" @click="confirmRemove(item.id)">删除</button>
            <button type="button" class="remove-confirm-no" @click="confirmingRemoveId = null">取消</button>
          </div>
        </Transition>
      </div>
    </div>
    <textarea
      v-else
      ref="bodyEl"
      v-model="body"
      class="editor-note-area"
      placeholder="随便写点什么…"
      aria-label="笔记内容"
    />

    <div v-if="entry" class="editor-delete-row">
      <template v-if="kind === 'note'">
        <button
          v-for="[tag, label] in tagEntries"
          :key="tag"
          type="button"
          class="editor-tag"
          :class="{'is-on': tags.includes(tag)}"
          :aria-pressed="tags.includes(tag)"
          @click="toggleTag(tag)"
        ><TagIcon /><span>{{ label }}</span></button>
      </template>
      <template v-if="confirmingDelete">
        <button type="button" class="editor-delete is-confirming" @click="onDelete">{{ confirmDeleteLabel }}</button>
        <button type="button" class="editor-delete-cancel" @click="confirmingDelete = false">取消</button>
      </template>
      <button v-else type="button" class="editor-delete editor-delete-entry" @click="confirmingDelete = true">
        <TrashIcon />
        <span>{{ deleteLabel }}</span>
      </button>
    </div>

    <!-- 底部弹层：截止与关联复用通用外壳，关联又被待办与笔记共用，三者互斥 -->
    <BottomSheet
      :open="sheet?.kind === 'deadline' && !!sheetItem"
      title="设置截止日期"
      :return-focus-to="sheetTrigger"
      @close="closeSheet"
    >
      <DatePicker
        v-if="sheetItem"
        sheet-mode
        :model-value="sheetItem.dueDate ?? ''"
        @update:model-value="onSheetDate"
      />
    </BottomSheet>
    <EpisodePickerSheet
      :open="sheet?.kind === 'item-link' || sheet?.kind === 'note-link'"
      :episodes="episodes"
      :model-value="linkSheetValue"
      :return-focus-to="sheetTrigger"
      @update:model-value="onSheetLink"
      @close="closeSheet"
    />
  </section>
</template>
