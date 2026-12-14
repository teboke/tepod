<script setup lang="ts">
import {computed, nextTick, onMounted, ref, watch} from 'vue';
import type {Entry, Episode, TodoItem} from '../types';
import {useOutsideClick} from '../composables/useOutsideClick';
import DatePicker from './DatePicker.vue';

const props = defineProps<{
  kind: 'todo' | 'note';
  entry?: Entry | null;
  episodes: Episode[];
  makeItem: (text?: string, episodeId?: string) => TodoItem;
  focusItemId?: string | null;
}>();

const emit = defineEmits<{
  change: [fields: {title?: string; body?: string; items?: TodoItem[]; episodeId?: string}];
  delete: [];
}>();

const confirmingDelete = ref(false);

const title = ref(props.entry ? props.entry.title : '');
const body = ref(props.entry?.kind === 'note' ? props.entry.body : '');
const items = ref<TodoItem[]>(
  props.entry?.kind === 'todo' ? props.entry.items.map((item) => ({...item})) : []
);
// 笔记的关联仍在整条上
const linked = ref(props.entry?.kind === 'note' ? props.entry.episodeId ?? '' : '');
const titleEl = ref<HTMLInputElement | null>(null);
const bodyEl = ref<HTMLTextAreaElement | null>(null);

// 属性浮层：expandedId 控制哪行展开；dateFor/pickerFor 控制浮层内日历与关联，二者互斥
const expandedId = ref<string | null>(null);
const dateFor = ref<string | null>(null);
const pickerFor = ref<string | null>(null);
// 外部点击监听挂在浮层本身：点编辑区里浮层以外的任何地方都能关闭
const panelEl = ref<HTMLElement | null>(null);
function setPanelEl(el: unknown): void {
  panelEl.value = (el as HTMLElement | null) ?? null;
}
useOutsideClick(
  panelEl,
  () => {
    expandedId.value = null;
    dateFor.value = null;
    pickerFor.value = null;
  },
  ['.edit-item-more']
);

// 笔记关联菜单在标题行，不在子项浮层里，单独管理它的外部点击
const notePickerEl = ref<HTMLElement | null>(null);
useOutsideClick(notePickerEl, () => {
  if (pickerFor.value === 'note') pickerFor.value = null;
});

const linkedTitle = computed(
  () => props.episodes.find((episode) => episode.meta.id === linked.value)?.meta.title ?? '不关联'
);

function closeSubPanels(): void {
  dateFor.value = null;
  pickerFor.value = null;
}

function onDateOpen(item: TodoItem, open: boolean): void {
  if (open) {
    dateFor.value = item.id;
    pickerFor.value = null;
  } else if (dateFor.value === item.id) {
    dateFor.value = null;
  }
}

function toggleItemEpisode(item: TodoItem): void {
  if (pickerFor.value === item.id) {
    pickerFor.value = null;
  } else {
    pickerFor.value = item.id;
    dateFor.value = null;
  }
}

function pickItemEpisode(item: TodoItem, id: string): void {
  item.episodeId = id || undefined;
  pickerFor.value = null;
}

function togglePanel(item: TodoItem): void {
  if (expandedId.value === item.id) {
    expandedId.value = null;
    closeSubPanels();
  } else {
    expandedId.value = item.id;
    closeSubPanels();
  }
}

let applying = false;
// 输入即同步到内存（App 层再防抖写盘），保证离开时数据已在
watch(
  [title, body, items, linked],
  () => {
    if (applying) return;
    emit(
      'change',
      props.kind === 'todo'
        ? {title: title.value, items: items.value}
        : {title: title.value, body: body.value, episodeId: linked.value}
    );
  },
  {deep: true}
);

// 外部换条目时重置本地草稿
watch(
  () => props.entry?.id,
  () => {
    confirmingDelete.value = false;
    expandedId.value = null;
    closeSubPanels();
    applying = true;
    if (props.entry) title.value = props.entry.title;
    if (props.entry?.kind === 'todo') {
      items.value = props.entry.items.map((item) => ({...item}));
    } else if (props.entry?.kind === 'note') {
      body.value = props.entry.body;
      linked.value = props.entry.episodeId ?? '';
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
  if (expandedId.value === id) expandedId.value = null;
}

function itemLinkedTitle(item: TodoItem): string {
  return (
    props.episodes.find((episode) => episode.meta.id === item.episodeId)?.meta.title ?? '不关联'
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
      <div v-if="kind === 'note'" ref="notePickerEl" class="episode-picker">
        <button
          type="button"
          class="picker-trigger"
          :class="{'has-link': linked}"
          :aria-expanded="pickerFor === 'note'"
          :aria-label="`关联节目：${linkedTitle}`"
          @click="pickerFor = pickerFor === 'note' ? null : 'note'"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" /></svg>
        </button>
        <Transition name="picker">
          <div v-if="pickerFor === 'note'" class="picker-menu">
            <button type="button" class="picker-option" :class="{'is-selected': !linked}" @click="linked = ''; pickerFor = null">
              不关联
            </button>
            <button
              v-for="episode in episodes"
              :key="episode.meta.id"
              type="button"
              class="picker-option"
              :class="{'is-selected': linked === episode.meta.id}"
              @click="linked = episode.meta.id; pickerFor = null"
            >
              {{ episode.meta.title }}
            </button>
          </div>
        </Transition>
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
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4 4L19 7" /></svg>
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
              class="edit-item-more"
              :class="{'is-active': expandedId === item.id, 'has-attrs': !!item.episodeId || !!item.dueDate}"
              :aria-label="`设置第 ${index + 1} 项`"
              :aria-expanded="expandedId === item.id"
              @click="togglePanel(item)"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" /></svg>
            </button>
            <div class="edit-item-move">
              <button v-if="index > 0" type="button" aria-label="上移" @click="moveItem(index, -1)">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>
              </button>
              <button v-if="index < items.length - 1" type="button" aria-label="下移" @click="moveItem(index, 1)">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
              </button>
            </div>
          </div>
        </div>

        <Transition name="panel">
          <div v-if="expandedId === item.id" :ref="setPanelEl" class="edit-item-panel">
            <div class="panel-line">
              <span class="panel-label">截止</span>
              <DatePicker
                inline
                :model-value="item.dueDate ?? ''"
                :open="dateFor === item.id"
                @update:model-value="item.dueDate = $event || undefined"
                @update:open="onDateOpen(item, $event)"
              />
            </div>
            <div class="panel-line">
              <span class="panel-label">关联</span>
              <div class="episode-picker is-inline">
                <button
                  type="button"
                  class="panel-pill"
                  :class="{'has-link': item.episodeId}"
                  :aria-label="`关联节目：${itemLinkedTitle(item)}`"
                  :aria-expanded="pickerFor === item.id"
                  @click="toggleItemEpisode(item)"
                >
                  {{ itemLinkedTitle(item) }}
                </button>
                <div class="panel-collapse" :class="{'is-open': pickerFor === item.id}">
                  <div class="panel-collapse-inner">
                    <div class="picker-menu picker-menu-inline">
                      <button type="button" class="picker-option" :class="{'is-selected': !item.episodeId}" @click="pickItemEpisode(item, '')">
                        不关联
                      </button>
                      <button
                        v-for="episode in episodes"
                        :key="episode.meta.id"
                        type="button"
                        class="picker-option"
                        :class="{'is-selected': item.episodeId === episode.meta.id}"
                        @click="pickItemEpisode(item, episode.meta.id)"
                      >
                        {{ episode.meta.title }}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <button type="button" class="panel-remove" @click="removeItem(item.id)">删除此项</button>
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
      <template v-if="confirmingDelete">
        <button type="button" class="editor-delete is-confirming" @click="onDelete">确认删除整组</button>
        <button type="button" class="editor-delete-cancel" @click="confirmingDelete = false">取消</button>
      </template>
      <button v-else type="button" class="editor-delete" @click="confirmingDelete = true">
        删除整组
      </button>
    </div>
  </section>
</template>
