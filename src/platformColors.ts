// 平台色同步与主题状态：页面配色定义在 style.css 的 --bg，这里把它投影到浏览器与 PWA 的平台 UI。
// 切换主题后重新同步，保证状态栏与 manifest 底色跟随 --bg。
import {ref} from 'vue';

const THEME_KEY = 'tepod:theme';

export type ThemeMode = 'dark' | 'light';
export const themeMode = ref<ThemeMode>('dark');

export function setTheme(mode: ThemeMode, persist = true): void {
  themeMode.value = mode;
  if (mode === 'light') document.documentElement.dataset.theme = 'light';
  else delete document.documentElement.dataset.theme;

  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch {
      // file:// 下存储可能被拒绝，忽略即可
    }
  }
  syncPlatformColors();
}

export function toggleTheme(): void {
  setTheme(themeMode.value === 'dark' ? 'light' : 'dark');
}

// ?theme=light / ?theme=dark 可直达指定主题，优先于本地偏好；其余按偏好恢复
export function initTheme(): void {
  const fromUrl = new URLSearchParams(window.location.search).get('theme');
  let mode: ThemeMode = 'dark';
  if (fromUrl === 'light' || fromUrl === 'dark') mode = fromUrl;
  else {
    try {
      if (localStorage.getItem(THEME_KEY) === 'light') mode = 'light';
    } catch {
      // 忽略存储不可用的情况
    }
  }
  setTheme(mode, false);
}

let manifestObjectUrl = '';

async function syncManifest(background: string): Promise<void> {
  const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (!link) return;

  const originalHref = link.dataset.originalHref ?? link.href;
  link.dataset.originalHref = originalHref;

  try {
    const response = await fetch(originalHref, {cache: 'no-store'});
    const manifest = (await response.json()) as Record<string, unknown>;
    manifest.theme_color = background;
    manifest.background_color = background;

    // blob URL 下 manifest 内的相对路径无法解析，所有 URL 字段都要相对原始 manifest 转成绝对
    const base = new URL(originalHref, location.href);
    for (const key of ['start_url', 'scope']) {
      const value = manifest[key];
      if (typeof value === 'string') manifest[key] = new URL(value, base).href;
    }

    const icons = manifest.icons as {src: string}[] | undefined;
    if (Array.isArray(icons)) {
      for (const icon of icons) {
        if (typeof icon.src === 'string') icon.src = new URL(icon.src, base).href;
      }
    }

    const url = URL.createObjectURL(
      new Blob([JSON.stringify(manifest)], {type: 'application/manifest+json'})
    );
    link.href = url;
    if (manifestObjectUrl) URL.revokeObjectURL(manifestObjectUrl);
    manifestObjectUrl = url;
  } catch {
    // file:// 或离线环境读不到原始 manifest 时，保留静态默认值
  }
}

export function syncPlatformColors(): void {
  const background = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  if (!background) return;

  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = background;

  void syncManifest(background);
}
