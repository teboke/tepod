<script setup lang="ts">
import {computed, ref} from 'vue';
import {useOutsideClick} from '../composables/useOutsideClick';
import CalendarIcon from './CalendarIcon.vue';
import ChevronIcon from './ChevronIcon.vue';

const props = defineProps<{
  modelValue: string;
  // 内嵌模式：面板在触发按钮下方就地展开，不向左弹独立浮窗
  inline?: boolean;
  // 受控开关，用于和关联菜单互斥
  open?: boolean;
  // 底部弹层模式：只渲染静态日历面板（无触发按钮），由外部负责关闭弹层
  sheetMode?: boolean;
}>();
const emit = defineEmits<{
  'update:modelValue': [value: string];
  'update:open': [value: boolean];
}>();

const root = ref<HTMLElement | null>(null);
const localOpen = ref(false);
const isOpen = computed(() => props.sheetMode || (props.open ?? localOpen.value));

function setOpen(value: boolean): void {
  if (props.open !== undefined) emit('update:open', value);
  else localOpen.value = value;
}

// 底部弹层由遮罩负责关闭；其余模式点击日历外部即收起面板
useOutsideClick(root, () => {
  if (!props.sheetMode) setOpen(false);
});

function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

const selected = computed(() => parseDate(props.modelValue));
const view = ref(
  selected.value
    ? {year: selected.value.getFullYear(), month: selected.value.getMonth()}
    : {year: new Date().getFullYear(), month: new Date().getMonth()}
);

const label = computed(() => {
  const date = selected.value;
  if (!date) return '未设置';
  const today = new Date();
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const days = Math.round((date.getTime() - t0) / 86400000);
  if (days === 0) return '今天';
  if (days === 1) return '明天';
  return `${date.getMonth() + 1}月${date.getDate()}日`;
});

const weekdays = ['日', '一', '二', '三', '四', '五', '六'];

// 日历网格：周一到周日按日排列，补齐前后空白
const cells = computed<(number | null)[]>(() => {
  const {year, month} = view.value;
  const first = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const list: (number | null)[] = Array(first).fill(null);
  for (let d = 1; d <= days; d++) list.push(d);
  while (list.length % 7 !== 0) list.push(null);
  return list;
});

const monthLabel = computed(() => `${view.value.year}年 ${view.value.month + 1}月`);
const todayKey = toKey(new Date());

function shiftMonth(delta: number): void {
  const date = new Date(view.value.year, view.value.month + delta, 1);
  view.value = {year: date.getFullYear(), month: date.getMonth()};
}

function pick(day: number | null): void {
  if (day === null) return;
  const key = toKey(new Date(view.value.year, view.value.month, day));
  emit('update:modelValue', key);
  setOpen(false);
}

function clear(): void {
  emit('update:modelValue', '');
  setOpen(false);
}

function toggle(): void {
  if (!isOpen.value) {
    const date = selected.value ?? new Date();
    view.value = {year: date.getFullYear(), month: date.getMonth()};
  }
  setOpen(!isOpen.value);
}
</script>

<template>
  <div ref="root" class="date-picker" :class="{'is-inline': inline, 'is-sheet': sheetMode}">
    <button v-if="!sheetMode" type="button" class="date-trigger" :class="{'has-value': !!modelValue}" @click="toggle">
      <CalendarIcon class="date-icon" />
      <span v-if="modelValue" class="date-value">{{ label }}</span>
    </button>

    <div class="panel-collapse" :class="{'is-open': isOpen}">
      <div class="panel-collapse-inner">
        <div class="date-panel" :class="{'date-panel-inline': inline, 'date-panel-sheet': sheetMode}">
          <div class="date-head">
            <button type="button" aria-label="上个月" @click="shiftMonth(-1)">
              <ChevronIcon direction="left" />
            </button>
            <span class="date-month">{{ monthLabel }}</span>
            <button type="button" aria-label="下个月" @click="shiftMonth(1)">
              <ChevronIcon direction="right" />
            </button>
          </div>
          <div class="date-grid">
            <span v-for="day in weekdays" :key="day" class="date-weekday">{{ day }}</span>
            <button
              v-for="(day, index) in cells"
              :key="index"
              type="button"
              class="date-cell"
              :class="{'is-today': day !== null && toKey(new Date(view.year, view.month, day)) === todayKey, 'is-selected': day !== null && toKey(new Date(view.year, view.month, day)) === modelValue}"
              :disabled="day === null"
              @click="pick(day)"
            >
              {{ day ?? '' }}
            </button>
          </div>
          <button type="button" class="date-clear" @click="clear">清除</button>
        </div>
      </div>
    </div>
  </div>
</template>
