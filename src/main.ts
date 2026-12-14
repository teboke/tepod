import {createApp} from 'vue';
import App from './App.vue';
import './style.css';
import './library.css';
import './player.css';
import {syncPlatformColors} from './platformColors';

createApp(App).mount('#app');
syncPlatformColors();

// PWA：仅在安全上下文注册；file:// 的离线/单文件版本跳过
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // 非 HTTPS 环境或部署路径受限时静默降级，不影响主功能
    });
  });
}
