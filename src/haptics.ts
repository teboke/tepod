// Android 的 Chrome/WebView 通过 Vibration API 提供触感反馈；iOS 与桌面不存在该接口，静默降级。
// 浏览器只在用户手势中允许振动，因此所有调用都必须同步发生在点击回调里，
// 不要放进异步回调、定时器或后台事件（切到后台后也会被系统忽略）。

type HapticKind = 'tick' | 'confirm' | 'delete';

const PATTERNS: Record<HapticKind, number[]> = {
  // 待办勾选、收藏切换：轻点确认，不打断连续浏览
  tick: [10],
  // 字幕句尾标记：进入编辑页前的短双脉冲，区别于普通点按
  confirm: [12, 24, 12],
  // 删除条目：更长更明确的双脉冲，提示不可逆操作
  delete: [25, 35, 25],
};

export function vibrate(kind: HapticKind): void {
  const vibrateFn = navigator.vibrate;
  if (typeof vibrateFn !== 'function') return;
  try {
    vibrateFn.call(navigator, PATTERNS[kind]);
  } catch {
    // 省电、勿扰或 WebView 权限策略下可能调用失败，不能影响原本操作
  }
}
