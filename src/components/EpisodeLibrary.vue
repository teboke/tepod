<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import type {Episode} from '../types';
import {formatDuration, formatMonthDay, progressPercent, readProgress} from '../utils';

const RING_RADIUS = 7;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const props = defineProps<{episodes: Episode[]}>();
const emit = defineEmits<{select: [id: string]}>();

// 顶部只显示当前月日，与参考图 Feb 29 一致
const today = computed(() => {
  const now = new Date();
  const month = now.toLocaleString('en-US', {month: 'short'});
  return `${month} ${now.getDate()}`;
});

const timelineEl = ref<HTMLElement | null>(null);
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

// 剧集是异步加载的，数据到达后条目才渲染，此时必须重算
watch(
  () => props.episodes.length,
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

function progress(episode: Episode): number {
  return progressPercent(readProgress(episode.meta.id), episode.meta.duration);
}

// 节目标签只取栏目前缀，去掉 "· The Economist"
function showName(episode: Episode): string {
  return episode.meta.show.split('·')[0].trim();
}

function ringDash(episode: Episode): string {
  const filled = RING_CIRCUMFERENCE * (progress(episode) / 100);
  return `${filled} ${RING_CIRCUMFERENCE - filled}`;
}

function open(episode: Episode): void {
  emit('select', episode.meta.id);
}
</script>

<template>
  <section class="library">
    <header class="library-head">
      <p class="head-date">{{ today }} •</p>
      <div class="head-title-row">
        <h1>Today</h1>
        <svg class="head-menu" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 7h16M4 12h11M4 17h7" />
        </svg>
      </div>
    </header>

    <div class="sheet">
      <div ref="timelineEl" class="timeline">
        <article
          v-for="episode in props.episodes"
          :key="episode.meta.id"
          class="tl-item"
        >
          <span class="tl-date">{{ formatMonthDay(episode.meta.date ?? '') }}</span>
          <div class="tl-body">
            <button class="tl-entry" type="button" @click="open(episode)">
              <p class="tl-show">
                <span>{{ showName(episode) }}</span>
                <span class="tl-dot">·</span>
                <span class="tl-time">
                  <span class="tl-duration">{{ formatDuration(episode.meta.duration) }}</span>
                  <svg
                    v-if="progress(episode) > 0"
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
                      :stroke-dasharray="ringDash(episode)"
                    />
                  </svg>
                </span>
              </p>
              <h2>{{ episode.meta.title }}</h2>
              <p v-if="episode.meta.summary" class="tl-summary">{{ episode.meta.summary }}</p>
            </button>
          </div>
        </article>
      </div>
    </div>
  </section>
</template>
