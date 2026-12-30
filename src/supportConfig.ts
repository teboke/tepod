// 打赏信息集中配置：填入真实收款链接或赞赏码图片路径后，「支持作者」区块会显示赞赏码。
// 两者都留空时不展示打赏入口，不伪造任何收款信息。
export interface SupportConfig {
  link: string;
  qrImage: string;
  linkLabel: string;
  message: string;
}

export const support: SupportConfig = {
  // 例如 https://afdian.com/a/yourname
  link: '',
  qrImage: './icons/support-qr.png',
  linkLabel: '支持作者',
  message: '如果觉得项目对你有帮助，欢迎打赏支持维护。',
};

export function hasSupport(config: SupportConfig = support): boolean {
  return Boolean(config.link || config.qrImage);
}
