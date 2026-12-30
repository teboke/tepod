<script setup lang="ts">
import {computed, ref} from 'vue';
import {
  ACCENT_SWATCHES,
  PALETTES,
  PRESET_COLORS,
  applyTheme,
  effectiveAccent,
  nearestReadableFor,
  paletteOf,
  readAccent,
  readTheme,
  resolveTheme,
  writeAccent,
  writeTheme,
  type ThemeMode,
  type ThemePalette,
} from '../theme';
import {
  applySnapshot,
  browserBackupStorage,
  exportSnapshot,
  parseSnapshot,
  summarizeSnapshot,
  type BackupSnapshot,
  type BackupSummary,
} from '../backup';
import {formatDate} from '../utils';
import ThemePreview from './ThemePreview.vue';

interface PendingImport {
  snapshot: BackupSnapshot;
  summary: BackupSummary;
  dateText: string;
}

const mode = ref<ThemeMode>(readTheme());
const accent = ref(readAccent());

const dataError = ref('');
const pending = ref<PendingImport | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);

// 当前生效配色：system 按系统解析结果预览，强调色不可读时回落模式默认色
const activePalette = computed(() => paletteOf(mode.value, accent.value));
const previewColors = computed<ThemePalette['colors']>(() => ({
  ...PRESET_COLORS[resolveTheme(mode.value)],
  accent: effectiveAccent(mode.value, accent.value),
}));

function paletteVars(colors: ThemePalette['colors']) {
  return {
    '--pv-bg': colors.bg,
    '--pv-panel': colors.panel,
    '--pv-bright': colors.bright,
    '--pv-accent': colors.accent,
  };
}

function selectPalette(palette: ThemePalette): void {
  mode.value = palette.mode;
  accent.value = palette.accent;
  writeTheme(palette.mode);
  writeAccent(palette.accent);
  applyTheme(palette.mode, palette.accent);
}

// 强调色决定整页派生色；色相保留，亮度按当前背景自动校准
function selectAccent(hex: string): void {
  const fitted = nearestReadableFor(mode.value, hex);
  if (!fitted) return;
  accent.value = fitted;
  writeAccent(fitted);
  applyTheme(mode.value, fitted);
}

function onExport(): void {
  dataError.value = '';
  try {
    const text = exportSnapshot(browserBackupStorage());
    const blob = new Blob([text], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tepod-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  } catch {
    dataError.value = '导出失败，请检查浏览器存储权限。';
  }
}

async function onFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  dataError.value = '';
  pending.value = null;

  try {
    const result = parseSnapshot(await file.text());
    if (!result.ok) {
      dataError.value = result.error;
      return;
    }
    pending.value = {
      snapshot: result.snapshot,
      summary: summarizeSnapshot(result.snapshot),
      dateText: formatDate(result.snapshot.exportedAt) || result.snapshot.exportedAt,
    };
  } catch {
    dataError.value = '读取备份文件失败。';
  }
}

function confirmImport(): void {
  if (!pending.value) return;
  if (!applySnapshot(pending.value.snapshot, browserBackupStorage())) {
    dataError.value = '导入写入失败，请检查浏览器存储空间。';
    return;
  }
  // 内存中的 composables 不会自动重读 localStorage，刷新后全站统一到备份状态
  window.location.reload();
}
</script>

<template>
  <div class="menu-sheet">
    <section class="menu-section">
      <h2 class="menu-section-title">换个主题</h2>
      <div class="menu-section-body menu-section-body--theme">
        <!-- 预览与两组色点收进同一列，共用一条左对齐线与间距节奏 -->
        <div class="theme-controls">
          <ThemePreview :colors="previewColors" />

          <div class="theme-group">
            <p class="menu-subtitle">主题</p>
            <div class="theme-palette-row">
              <button
                v-for="palette in PALETTES"
                :key="palette.id"
                type="button"
                class="theme-palette"
                :class="{'is-selected': activePalette?.id === palette.id}"
                :aria-label="`使用${palette.label}主题`"
                :aria-pressed="activePalette?.id === palette.id"
                @click="selectPalette(palette)"
              >
                <span class="theme-palette-dot" :style="paletteVars(palette.colors)">
                  <svg
                    v-if="activePalette?.id === palette.id"
                    class="theme-palette-check"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path d="M6 12.5l4 4 8-8.5" />
                  </svg>
                </span>
              </button>
            </div>
          </div>

          <div class="theme-group">
            <p class="menu-subtitle">强调色</p>
            <div class="menu-swatches">
              <button
                v-for="swatch in ACCENT_SWATCHES"
                :key="swatch"
                type="button"
                class="menu-swatch"
                :class="{'is-selected': effectiveAccent(mode, accent) === nearestReadableFor(mode, swatch)}"
                :style="{background: nearestReadableFor(mode, swatch)}"
                :aria-label="`使用强调色 ${swatch}`"
                :aria-pressed="effectiveAccent(mode, accent) === nearestReadableFor(mode, swatch)"
                @click="selectAccent(swatch)"
              ></button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="menu-section">
      <h2 class="menu-section-title">数据导出</h2>
      <div class="menu-section-body">
        <div class="menu-action-row">
          <button type="button" class="menu-action" @click="onExport">导出备份</button>
          <button type="button" class="menu-action" @click="fileInput?.click()">导入恢复</button>
        </div>
        <input
          ref="fileInput"
          type="file"
          accept=".json,application/json"
          class="menu-file-input"
          aria-label="选择备份文件"
          @change="onFileChange"
        />
        <p v-if="pending" class="menu-summary">
          这份备份来自 {{ pending.dateText }}，含 {{ pending.summary.entries }} 条笔记与待办<template
            v-if="pending.summary.favorites"
          >、{{ pending.summary.favorites }} 个收藏</template>。现在的数据会被替换，建议先导出一份。<button
            type="button"
            class="menu-stat-link"
            @click="confirmImport"
          >确认恢复</button>，或<button
            type="button"
            class="menu-stat-link"
            @click="pending = null"
          >先不恢复</button>。
        </p>
        <p v-if="dataError" class="menu-hint">{{ dataError }}</p>
      </div>
    </section>
  </div>
</template>
