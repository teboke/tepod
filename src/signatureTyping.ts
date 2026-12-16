// 署名逐字动画的纯逻辑：把一句完整署名切成带样式的若干段。
// 抽离到纯模块是为了可单测；组件只管计时和 DOM，分段规则集中在此。
export const LEAD = 'Clarity';
export const BY = 'by ';
export const DOT = '.';

export interface TypedSegments {
  typedLead: string;
  typedBy: string;
  typedName: string;
  typedDot: string;
  showByline: boolean;
  showName: boolean;
}

// 整句总长：lead + by + 名字 + 句点
export function signatureLength(name: string): number {
  return LEAD.length + BY.length + name.length + DOT.length;
}

// 是否播放逐字动画：本次页面加载没播过（冷启动）且用户没要求减少动效。
// 路由切回主页时模块不重载、playedThisPageLoad 仍为 true，故不会重播。
export function shouldTypeAnimation(playedThisPageLoad: boolean, prefersReducedMotion: boolean): boolean {
  return !playedThisPageLoad && !prefersReducedMotion;
}

// revealed 是已敲出的字符数；按段切分，超出部分由各段 slice 自动截断
export function segmentSignature(name: string, revealed: number): TypedSegments {
  const typedLead = LEAD.slice(0, Math.min(revealed, LEAD.length));
  const tail = Math.max(0, revealed - LEAD.length);
  const typedBy = BY.slice(0, Math.min(tail, BY.length));
  const nameCount = Math.max(0, tail - BY.length);
  const typedName = name.slice(0, Math.min(nameCount, name.length));
  const typedDot = tail > BY.length + name.length ? DOT : '';
  return {
    typedLead,
    typedBy,
    typedName,
    typedDot,
    showByline: tail > 0,
    showName: nameCount > 0,
  };
}
