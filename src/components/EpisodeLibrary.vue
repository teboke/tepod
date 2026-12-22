<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import type {Entry, Episode} from '../types';
import {useFavorites} from '../composables/useFavorites';
import {buildTimeline} from '../timeline';
import {formatDuration, formatMonthDay, formatTime, linkifyHtml, progressPercent, readProgress, showName} from '../utils';
import CheckIcon from './CheckIcon.vue';
import SearchSheet from './SearchSheet.vue';
import SignatureHeader from './SignatureHeader.vue';

// 收藏过滤与头部 tab、播放器书签共享同一份单例状态
const favorites = useFavorites();

const RING_RADIUS = 7;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const props = defineProps<{episodes: Episode[]; entries: Entry[]; libraryReady: boolean}>();
const emit = defineEmits<{
  select: [id: string, start?: number];
  toggle: [id: string, itemId: string];
  edit: [id: string, itemId?: string];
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

// 读取当前布局，更新每个弹簧的目标值
function sample(): void {
  const anchorY = window.innerHeight * 0.35;
  const range = window.innerHeight * 0.5;
  const vh = window.innerHeight;
  const root = timelineEl.value ?? document.querySelector<HTMLElement>('.timeline');
  const items = root
    ? Array.from(root.querySelectorAll<HTMLElement>('.tl-item')).filter((el) => el.isConnected)
    : [];

  springs = items.map((el, index) => {
    const previous = springs[index];
    const rect = el.getBoundingClientRect();
    let target = 0;
    let passedTarget = 0;
    if (rect.bottom >= -range && rect.top <= vh + range) {
      const dateEl = el.querySelector<HTMLElement>('.tl-date');
      if (dateEl) {
        const dateRect = dateEl.getBoundingClientRect();
        const centerY = dateRect.top + dateRect.height / 2;
        target = Math.max(0, Math.min(1, 1 - Math.abs(centerY - anchorY) / range));
        // 胶囊中心越过参考线即为已读，附近 1/4 range 内平滑过渡
        passedTarget = Math.max(0, Math.min(1, (anchorY - centerY) / (range * 0.25) + 0.5));
      }
    }
    if (previous) {
      return {...previous, el, target, passedTarget};
    }
    return {
      value: target,
      velocity: 0,
      target,
      passed: passedTarget,
      passedVelocity: 0,
      passedTarget,
      el,
    };
  });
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

    const readForce = (spring.passedTarget - spring.passed) * STIFFNESS;
    spring.passedVelocity = (spring.passedVelocity + readForce) * DAMPING;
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

onMounted(async () => {
  // 等模板 ref 与布局就绪后再算；双重 rAF 确保在绘制帧之后
  await nextTick();
  if (unmounted) return;
  requestAnimationFrame(() => requestAnimationFrame(scheduleUpdate));
  window.addEventListener('scroll', scheduleUpdate, {passive: true});
  window.addEventListener('resize', scheduleUpdate);
});

// 剧集与新增条目都是异步到达的，数量或内容变化后必须重算弹簧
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
    scheduleUpdate();
  }
);

onBeforeUnmount(() => {
  unmounted = true;
  springs = [];
  if (loopId) cancelAnimationFrame(loopId);
  window.removeEventListener('scroll', scheduleUpdate);
  window.removeEventListener('resize', scheduleUpdate);
});

// 时间线合成抽成纯函数（src/timeline.ts），组件只负责渲染，收藏过滤分支可独立测试
const items = computed(() =>
  buildTimeline(props.episodes, props.entries, {
    favoriteIds: favorites.filterFavorites.value ? favorites.ids.value : undefined,
  })
);

// 截止日期标签：今天/日期/已过期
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

function progress(episode: Episode): number {
  return progressPercent(readProgress(episode.meta.id), episode.meta.duration);
}

function ringDash(episode: Episode): string {
  const filled = RING_CIRCUMFERENCE * (progress(episode) / 100);
  return `${filled} ${RING_CIRCUMFERENCE - filled}`;
}

function open(episode: Episode): void {
  emit('select', episode.meta.id);
}

// 文字包在 button 里，链接点击要阻止冒泡，否则会同时触发进入编辑页
function onLinkClick(event: MouseEvent): void {
  const target = event.target as HTMLElement;
  if (target.closest('a.tl-link')) event.stopPropagation();
}
</script>

<template>
  <section class="library">
    <header class="library-head">
      <p class="head-date">{{ today }} •</p>
      <SignatureHeader @search="searchOpen = true" />
    </header>

    <div class="sheet">
      <div ref="timelineEl" class="timeline" @click.capture="onLinkClick">
        <div class="view-tabs" :class="{'is-pending': !libraryReady}">
          <div class="view-tabs-inner" role="tablist" aria-label="节目视图">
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
              <button class="tl-entry" type="button" @click="open(item.episode)">
                <p class="tl-show">
                  <span>{{ showName(item.episode) }}</span>
                  <span class="tl-dot">·</span>
                  <span class="tl-time">
                    <span class="tl-duration">{{ formatDuration(item.episode.meta.duration) }}</span>
                    <svg
                      v-if="progress(item.episode) > 0"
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
                        :stroke-dasharray="ringDash(item.episode)"
                      />
                    </svg>
                  </span>
                </p>
                <h2>{{ item.episode.meta.title }}</h2>
                <p v-if="item.episode.meta.summary" class="tl-summary">
                  {{ item.episode.meta.summary }}
                </p>
              </button>

              <div v-if="item.todos.length || item.notes.length" class="tl-linked">
                <div v-if="item.todos.length" class="linked-group">
                  <p class="linked-group-head">待办 · {{ item.todos.length }}</p>
                  <template v-for="group in item.todoGroups" :key="group.entryId">
                    <button
                      v-if="group.title.trim()"
                      type="button"
                      class="entry-title secondary-title"
                      @click="emit('edit', group.entryId)"
                    >
                      <h3 v-html="linkifyHtml(group.title)"></h3>
                    </button>
                    <div v-for="row in group.rows" :key="row.key" class="linked-todo">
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
                        <button type="button" class="linked-text entry-body" @click="emit('edit', row.entryId, row.item.id)">
                          <span :class="{'is-done': row.item.done}" v-html="linkifyHtml(row.item.text)"></span>
                        </button>
                      </div>
                    </div>
                  </template>
                </div>
                <div v-if="item.notes.length" class="linked-group">
                  <p class="linked-group-head">笔记 · {{ item.notes.length }}</p>
                <div v-for="note in item.notes" :key="note.id" class="linked-note-block">
                  <button
                    v-if="note.title.trim()"
                    type="button"
                    class="entry-title secondary-title"
                    @click="emit('edit', note.id)"
                  >
                    <h3 v-html="linkifyHtml(note.title)"></h3>
                  </button>
                  <button type="button" class="linked-note entry-body" @click="emit('edit', note.id)">
                    <span v-html="linkifyHtml(note.body)"></span>
                  </button>
                  <button
                    v-if="note.at !== undefined"
                    type="button"
                    class="note-timestamp"
                    @click="emit('select', item.episode.meta.id, note.at)"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6v6l4 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z" /></svg>
                    {{ formatTime(note.at) }} · 跳转播放
                  </button>
                </div>
                </div>
              </div>
            </template>

            <div v-else-if="item.type === 'todo-group'" class="tl-todo tl-todo-group">
              <button
                v-if="item.title.trim()"
                type="button"
                class="entry-title secondary-title"
                @click="emit('edit', item.entryId)"
              >
                <h2 v-html="linkifyHtml(item.title)"></h2>
              </button>
              <div class="tl-group-items">
                <div v-for="row in item.rows" :key="row.key" class="tl-group-row">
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
                    <button type="button" class="linked-text entry-body" @click="emit('edit', row.entryId, row.item.id)">
                      <span :class="{'is-done': row.item.done}" v-html="linkifyHtml(row.item.text)"></span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div v-else-if="item.type === 'todo-empty'" class="tl-todo">
              <button type="button" class="entry-title" @click="emit('edit', item.entry.id)">
                <h2 v-html="linkifyHtml(item.entry.title)"></h2>
              </button>
              <p class="linked-group-head">空清单 · 点此继续添加</p>
            </div>

            <div v-else class="tl-note">
              <button
                v-if="item.entry.title.trim()"
                type="button"
                class="entry-title secondary-title"
                @click="emit('edit', item.entry.id)"
              >
                <h2 v-html="linkifyHtml(item.entry.title)"></h2>
              </button>
              <button type="button" class="tl-entry" @click="emit('edit', item.entry.id)">
                <p class="tl-note-full entry-body" v-html="linkifyHtml(item.entry.body)"></p>
              </button>
            </div>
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
      @edit="onSearchEdit"
    />
  </section>
</template>
