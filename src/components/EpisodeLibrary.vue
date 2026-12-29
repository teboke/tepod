<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import type {Entry, Episode} from '../types';
import {useFavorites} from '../composables/useFavorites';
import {
  buildTimeline,
  capsuleWeight,
  focalAnchorY,
  passedWeight,
  type TimelineItem,
} from '../timeline';
import {formatMonthDay} from '../utils';
import {themeMode, toggleTheme} from '../platformColors';
import SearchSheet from './SearchSheet.vue';
import SignatureHeader from './SignatureHeader.vue';
import TimelineUnit from './TimelineUnit.vue';

// 收藏过滤与头部 tab、播放器书签共享同一份单例状态
const favorites = useFavorites();

const props = defineProps<{episodes: Episode[]; entries: Entry[]; libraryReady: boolean}>();
const emit = defineEmits<{
  select: [id: string, start?: number];
  toggle: [id: string, itemId: string];
  edit: [id: string, itemId?: string];
  vocab: [];
}>();

// 顶部只显示当前月日，与参考图 Feb 29 一致
const today = computed(() => {
  const now = new Date();
  const month = now.toLocaleString('en-US', {month: 'short'});
  return `${month} ${now.getDate()}`;
});

const timelineEl = ref<HTMLElement | null>(null);
const searchOpen = ref(false);

// 搜索基于全部数据：结果跳转前先关掉收藏过滤，否则返回后目标条目不可见
function onSearchSelect(id: string, start?: number): void {
  favorites.filterFavorites.value = false;
  emit('select', id, start);
}
function onSearchEdit(id: string, itemId?: string): void {
  favorites.filterFavorites.value = false;
  emit('edit', id, itemId);
}
function onSearchToggle(id: string, itemId: string): void {
  emit('toggle', id, itemId);
}

let loopId = 0;
let settled = true;
let unmounted = false;

// 弹簧参数：stiffness 越大越跟手，damping 越大越快停稳
const STIFFNESS = 0.14;
const DAMPING = 0.72;

interface Spring {
  value: number;
  velocity: number;
  target: number;
  passed: number;
  passedVelocity: number;
  passedTarget: number;
  el: HTMLElement;
}
let springs: Spring[] = [];
// 只在布局变化时读取几何：缓存胶囊文档坐标，滚动期间不触发布局回流
let centers: number[] = [];
let daySpan = 0;
let maxScroll = 0;

function anchorAt(scrollY: number, vh: number): number {
  return focalAnchorY({
    vh,
    scrollY,
    maxScroll,
    firstCenter: (centers[0] ?? 0) - scrollY,
    lastCenter: (centers[centers.length - 1] ?? 0) - scrollY,
    daySpan,
  });
}

function applyTargets(anchor: number, vh: number, scrollY: number): void {
  for (let i = 0; i < springs.length; i++) {
    const centerY = centers[i] - scrollY;
    springs[i].target = capsuleWeight(centerY, anchor, vh);
    springs[i].passedTarget = passedWeight(centerY, anchor, vh);
  }
}

// 布局变化后重新测量胶囊中心，保留已有弹簧状态
function measure(): void {
  const root = timelineEl.value;
  if (!root) return;
  const scrollY = window.scrollY;
  const vh = window.innerHeight;
  const dates = Array.from(root.querySelectorAll<HTMLElement>('.tl-date')).filter(
    (el) => el.isConnected
  );
  centers = dates.map((el) => {
    const rect = el.getBoundingClientRect();
    return rect.top + rect.height / 2 + scrollY;
  });
  daySpan =
    centers.length > 1 ? (centers[centers.length - 1] - centers[0]) / (centers.length - 1) : 0;
  maxScroll = Math.max(0, document.documentElement.scrollHeight - vh);

  const anchor = anchorAt(scrollY, vh);
  springs = dates.map((el, index) => {
    const item = el.closest<HTMLElement>('.tl-item') ?? el;
    const previous = springs[index];
    if (previous && previous.el === item) return previous;
    const centerY = centers[index] - scrollY;
    const target = capsuleWeight(centerY, anchor, vh);
    const passedTarget = passedWeight(centerY, anchor, vh);
    return {
      value: target,
      velocity: 0,
      target,
      passed: passedTarget,
      passedVelocity: 0,
      passedTarget,
      el: item,
    };
  });
  applyTargets(anchor, vh, scrollY);
}

// 滚动时只更新弹簧目标，不读 DOM 布局
function sample(): void {
  const vh = window.innerHeight;
  const scrollY = window.scrollY;
  applyTargets(anchorAt(scrollY, vh), vh, scrollY);
}

// 每帧推进弹簧，收敛后自动停止循环
function tick(): void {
  let moving = false;

  for (const spring of springs) {
    if (!spring.el.isConnected) continue;
    const force = (spring.target - spring.value) * STIFFNESS;
    spring.velocity = (spring.velocity + force) * DAMPING;
    spring.value += spring.velocity;
    if (Math.abs(spring.target - spring.value) < 0.001 && Math.abs(spring.velocity) < 0.001) {
      spring.value = spring.target;
      spring.velocity = 0;
    } else {
      moving = true;
    }
    spring.el.style.setProperty('--w', spring.value.toFixed(4));

    const passedForce = (spring.passedTarget - spring.passed) * STIFFNESS;
    spring.passedVelocity = (spring.passedVelocity + passedForce) * DAMPING;
    spring.passed += spring.passedVelocity;
    if (
      Math.abs(spring.passedTarget - spring.passed) < 0.001 &&
      Math.abs(spring.passedVelocity) < 0.001
    ) {
      spring.passed = spring.passedTarget;
      spring.passedVelocity = 0;
    } else {
      moving = true;
    }
    spring.el.style.setProperty('--passed', spring.passed.toFixed(4));
  }

  if (moving) {
    loopId = requestAnimationFrame(tick);
  } else {
    loopId = 0;
    settled = true;
  }
}

function scheduleUpdate(): void {
  if (unmounted) return;
  sample();
  if (settled) {
    settled = false;
    loopId = requestAnimationFrame(tick);
  }
}

function onLayoutChange(): void {
  measure();
  scheduleUpdate();
}

onMounted(async () => {
  // 等模板 ref 与布局就绪后再算；双重 rAF 确保在绘制帧之后
  await nextTick();
  if (unmounted) return;
  requestAnimationFrame(() => requestAnimationFrame(onLayoutChange));
  window.addEventListener('scroll', scheduleUpdate, {passive: true});
  window.addEventListener('resize', onLayoutChange);
});

// 剧集与新增条目都是异步到达的，数量或内容变化后必须重测几何
watch(
  () => [
    props.episodes.length,
    props.entries.length,
    props.entries.map((entry) => entry.updatedAt).join(','),
    favorites.filterFavorites.value,
    favorites.count.value,
    props.libraryReady,
  ],
  async () => {
    await nextTick();
    onLayoutChange();
  }
);

onBeforeUnmount(() => {
  unmounted = true;
  springs = [];
  if (loopId) cancelAnimationFrame(loopId);
  window.removeEventListener('scroll', scheduleUpdate);
  window.removeEventListener('resize', onLayoutChange);
});

// 时间线合成抽成纯函数（src/timeline.ts），组件只负责渲染，收藏过滤分支可独立测试
const items = computed(() =>
  buildTimeline(props.episodes, props.entries, {
    favoriteIds: favorites.filterFavorites.value ? favorites.ids.value : undefined,
  })
);

function meta(item: TimelineItem): {date: string; timestamp: number} {
  return {date: String(item.date), timestamp: item.timestamp};
}
</script>

<template>
  <section class="library">
    <header class="library-head">
      <p class="head-date">{{ today }} •</p>
      <SignatureHeader @search="searchOpen = true" />
    </header>

    <div class="sheet">
      <div ref="timelineEl" class="timeline">
        <div class="view-tabs">
          <button
            type="button"
            class="theme-toggle"
            :aria-label="themeMode === 'dark' ? '切换到浅色主题' : '切换到深色主题'"
            :title="themeMode === 'dark' ? '切换到浅色主题' : '切换到深色主题'"
            @click="toggleTheme"
          >
            <svg v-if="themeMode === 'dark'" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
            </svg>
            <svg v-else viewBox="0 0 24 24" aria-hidden="true">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
          </button>
          <div class="view-tabs-inner" :class="{'is-pending': !libraryReady}" role="tablist" aria-label="节目视图">
            <button
              type="button"
              role="tab"
              class="view-tab"
              :class="{active: !favorites.filterFavorites.value}"
              :aria-selected="!favorites.filterFavorites.value"
              @click="favorites.filterFavorites.value = false"
            >全部</button>
            <button
              type="button"
              role="tab"
              class="view-tab"
              :class="{active: favorites.filterFavorites.value}"
              :aria-selected="favorites.filterFavorites.value"
              @click="favorites.filterFavorites.value = true"
            >收藏</button>
          </div>
        </div>
        <p v-if="libraryReady && favorites.filterFavorites.value && !items.length" class="timeline-empty">
          还没有收藏的节目。<br />点节目卡片进入播放，再点标题旁书签收藏。
        </p>
        <article v-for="item in items" :key="item.key" class="tl-item">
          <span class="tl-date">{{ formatMonthDay(item.date) }}</span>
          <div class="tl-body">
            <template v-if="item.type === 'episode'">
              <TimelineUnit
                :unit="{kind: 'episode', ...meta(item), episode: item.episode}"
                @select="(id, start) => emit('select', id, start)"
                @toggle="(id, itemId) => emit('toggle', id, itemId)"
                @edit="(id, itemId) => emit('edit', id, itemId)"
              />

              <div v-if="item.todos.length || item.notes.length" class="tl-linked">
                <div v-if="item.todos.length" class="linked-group">
                  <p class="linked-group-head">待办 · {{ item.todos.length }}</p>
                  <TimelineUnit
                    v-for="group in item.todoGroups"
                    :key="group.entryId"
                    :unit="{kind: 'linked-group', ...meta(item), episode: item.episode, entryId: group.entryId, title: group.title, rows: group.rows}"
                    @toggle="(id, itemId) => emit('toggle', id, itemId)"
                    @edit="(id, itemId) => emit('edit', id, itemId)"
                  />
                </div>
                <div v-if="item.notes.length" class="linked-group">
                  <p class="linked-group-head">笔记 · {{ item.notes.length }}</p>
                  <TimelineUnit
                    v-for="note in item.notes"
                    :key="note.id"
                    :unit="{kind: 'linked-note', ...meta(item), episode: item.episode, entry: note}"
                    @select="(id, start) => emit('select', id, start)"
                    @edit="(id, itemId) => emit('edit', id, itemId)"
                  />
                </div>
              </div>
            </template>

            <TimelineUnit
              v-else-if="item.type === 'todo-group'"
              :unit="{kind: 'todo-group', ...meta(item), entryId: item.entryId, title: item.title, rows: item.rows}"
              @toggle="(id, itemId) => emit('toggle', id, itemId)"
              @edit="(id, itemId) => emit('edit', id, itemId)"
            />

            <TimelineUnit
              v-else-if="item.type === 'todo-empty'"
              :unit="{kind: 'todo-empty', ...meta(item), entry: item.entry}"
              @edit="(id, itemId) => emit('edit', id, itemId)"
            />

            <TimelineUnit
              v-else
              :unit="{kind: 'loose-note', ...meta(item), entry: item.entry}"
              @edit="(id, itemId) => emit('edit', id, itemId)"
            />
          </div>
        </article>
      </div>
    </div>

    <SearchSheet
      v-if="searchOpen"
      :episodes="episodes"
      :entries="entries"
      @close="searchOpen = false"
      @select="onSearchSelect"
      @toggle="onSearchToggle"
      @edit="onSearchEdit"
      @vocab="emit('vocab')"
    />
  </section>
</template>
