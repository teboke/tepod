<script setup lang="ts">
import {computed, onMounted, ref} from 'vue';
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
import {hasSupport, support} from '../supportConfig';
import {loadThemePreviewEpisode, loadThemePreviewLibrary} from '../themePreviewData';
import {setTranslationMode, translationMode} from '../translationMode';
import {formatDate} from '../utils';
import ThemePreview from './ThemePreview.vue';
import TranslationPreview from './TranslationPreview.vue';

interface PendingImport {
  snapshot: BackupSnapshot;
  summary: BackupSummary;
  dateText: string;
}

const mode = ref<ThemeMode>(readTheme());
const accent = ref(readAccent());

// 四行各自独立展开，打开菜单时默认全折叠；MenuView 随覆盖层重建，状态自然重置
const themeOpen = ref(false);
const themeMounted = ref(false);
const backupOpen = ref(false);
const translationOpen = ref(false);
const translationMounted = ref(false);
const aboutOpen = ref(false);

// 首次打开菜单给四行入口一次轻推，之后不再打扰；存储不可用时按首次处理
const MENU_HINT_KEY = 'tepod:menu-hint-seen';
const firstHint = ref(true);

// 折叠态不渲染预览 DOM，但后台预取真实节目数据，首次展开即有内容
onMounted(() => {
  void loadThemePreviewLibrary();
  void loadThemePreviewEpisode();
  try {
    firstHint.value = localStorage.getItem(MENU_HINT_KEY) !== '1';
    localStorage.setItem(MENU_HINT_KEY, '1');
  } catch {
    firstHint.value = true;
  }
});

const dataError = ref('');
const pending = ref<PendingImport | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);

// 当前生效配色：system 按系统解析结果预览，强调色不可读时回落模式默认色
const activePalette = computed(() => paletteOf(mode.value, accent.value));
const previewColors = computed<ThemePalette['colors']>(() => ({
  ...PRESET_COLORS[resolveTheme(mode.value)],
  accent: effectiveAccent(mode.value, accent.value),
}));

function onToggleTheme(): void {
  themeOpen.value = !themeOpen.value;
  if (themeOpen.value) themeMounted.value = true;
}

function onToggleTranslation(): void {
  translationOpen.value = !translationOpen.value;
  if (translationOpen.value) translationMounted.value = true;
}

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
  <div class="menu-sheet" :class="{'menu-hint-first': firstHint}">
    <section class="menu-section">
      <button
        type="button"
        class="menu-section-title"
        :aria-expanded="themeOpen"
        aria-controls="menu-theme-body"
        @click="onToggleTheme"
      ><span>换个主题</span><svg class="menu-section-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7" /></svg></button>
      <div
        id="menu-theme-body"
        class="menu-section-collapse"
        :class="{'is-open': themeOpen}"
        :inert="!themeOpen"
      >
        <div class="menu-section-collapse-inner">
          <div class="menu-card menu-theme-card">
            <div class="theme-controls">
              <ThemePreview v-if="themeMounted" :colors="previewColors" />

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
        </div>
      </div>
    </section>

    <section class="menu-section">
      <button
        type="button"
        class="menu-section-title"
        :aria-expanded="backupOpen"
        aria-controls="menu-backup-body"
        @click="backupOpen = !backupOpen"
      ><span>备份数据</span><svg class="menu-section-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7" /></svg></button>
      <div
        id="menu-backup-body"
        class="menu-section-collapse"
        :class="{'is-open': backupOpen}"
        :inert="!backupOpen"
      >
        <div class="menu-section-collapse-inner">
          <div class="menu-card">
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
        </div>
      </div>
    </section>

    <section class="menu-section">
      <button
        type="button"
        class="menu-section-title"
        :aria-expanded="translationOpen"
        aria-controls="menu-translation-body"
        @click="onToggleTranslation"
      ><span>调整译文</span><svg class="menu-section-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7" /></svg></button>
      <div
        id="menu-translation-body"
        class="menu-section-collapse"
        :class="{'is-open': translationOpen}"
        :inert="!translationOpen"
      >
        <div class="menu-section-collapse-inner">
          <div class="menu-card menu-translation-card">
            <TranslationPreview v-if="translationMounted" :colors="previewColors" />
            <div class="menu-option-list">
              <button
                type="button"
                class="menu-option"
                :class="{'is-selected': translationMode === 'panel'}"
                :aria-pressed="translationMode === 'panel'"
                @click="setTranslationMode('panel')"
              >底部译文</button>
              <button
                type="button"
                class="menu-option"
                :class="{'is-selected': translationMode === 'inline'}"
                :aria-pressed="translationMode === 'inline'"
                @click="setTranslationMode('inline')"
              >逐句译文</button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="menu-section">
      <button
        type="button"
        class="menu-section-title"
        :aria-expanded="aboutOpen"
        aria-controls="menu-about-body"
        @click="aboutOpen = !aboutOpen"
      ><span>支持作者</span><svg class="menu-section-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7" /></svg></button>
      <div
        id="menu-about-body"
        class="menu-section-collapse"
        :class="{'is-open': aboutOpen}"
        :inert="!aboutOpen"
      >
        <div class="menu-section-collapse-inner">
          <div class="menu-card">
            <template v-if="hasSupport()">
              <p v-if="support.message" class="about-qr-caption">{{ support.message }}</p>
              <div v-if="support.qrImage" class="about-qr-wrap">
                <img class="about-qr" :src="support.qrImage" alt="赞赏码" />
              </div>
            </template>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
