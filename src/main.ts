import {createApp} from 'vue';
import App from './App.vue';
import './style.css';
import './searchModal.css';
import './library.css';
import './player.css';
import './entry.css';
import './menu.css';
import {applyTheme, readTheme} from './theme';

// 挂载前应用用户主题并同步平台栏颜色与 --bg
applyTheme(readTheme());

// 主应用与主题预览共用同一套移动端布局样式：
// 窄视口给根元素加 .mobile-layout，预览画面则始终自带这个类，保证所有设备渲染出同一份 17 Pro 布局
function syncMobileLayout(): void {
  document.documentElement.classList.toggle('mobile-layout', window.innerWidth <= 760);
}
syncMobileLayout();
window.addEventListener('resize', syncMobileLayout, {passive: true});

createApp(App).mount('#app');

// 开发模式注销 PWA Service Worker：它缓存的是 Vite 实时模块，会让热更新后的代码停在旧版本。
// 生产构建才注册；file:// 的离线/单文件版本跳过。
if ('serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    void navigator.serviceWorker.getRegistrations().then((registrations) => {
      registrations.forEach((registration) => void registration.unregister());
    });
  } else if (location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // 非 HTTPS 环境或部署路径受限时静默降级，不影响主功能
      });
    });
  }
}
