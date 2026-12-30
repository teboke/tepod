// 署名逐字动画的纯逻辑：把一句完整署名切成带样式的若干段。
// 抽离到纯模块是为了可单测；组件只管计时和 DOM，分段规则集中在此。
export const LEAD = 'Clarity';
export const BY = 'by ';
export const DOT = '.';

export interface SignaturePhrase {
  lead: string;
  by: string;
  dot: string;
}

export const LIBRARY_PHRASE: SignaturePhrase = {
  lead: LEAD,
  by: BY,
  dot: DOT,
};

export const MENU_PHRASE: SignaturePhrase = {
  lead: 'Hi,',
  by: ' ',
  dot: DOT,
};

export interface TypedSegments {
  typedLead: string;
  typedBy: string;
  typedName: string;
  typedDot: string;
  showByline: boolean;
  showName: boolean;
}

// 整句总长：lead + by + 名字 + 句点
export function signatureLength(name: string, phrase: SignaturePhrase = LIBRARY_PHRASE): number {
  return phrase.lead.length + phrase.by.length + name.length + phrase.dot.length;
}

// 是否播放逐字动画：本次页面加载没播过（冷启动）且用户没要求减少动效。
// 路由切回主页时模块不重载、playedThisPageLoad 仍为 true，故不会重播。
export function shouldTypeAnimation(playedThisPageLoad: boolean, prefersReducedMotion: boolean): boolean {
  return !playedThisPageLoad && !prefersReducedMotion;
}

// revealed 是已敲出的字符数；按段切分，超出部分由各段 slice 自动截断
export function segmentSignature(
  name: string,
  revealed: number,
  phrase: SignaturePhrase = LIBRARY_PHRASE,
): TypedSegments {
  const typedLead = phrase.lead.slice(0, Math.min(revealed, phrase.lead.length));
  const tail = Math.max(0, revealed - phrase.lead.length);
  const typedBy = phrase.by.slice(0, Math.min(tail, phrase.by.length));
  const nameCount = Math.max(0, tail - phrase.by.length);
  const typedName = name.slice(0, Math.min(nameCount, name.length));
  const typedDot = tail > phrase.by.length + name.length ? phrase.dot : '';
  return {
    typedLead,
    typedBy,
    typedName,
    typedDot,
    showByline: tail > 0,
    showName: nameCount > 0,
  };
}
