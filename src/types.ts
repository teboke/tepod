export interface Speaker {
  name: string;
  // 兼容旧数据：对话生成脚本仍会写入该字段，但 UI 颜色已改由主题的说话人调色板决定
  color: string;
}

export interface Chapter {
  id: string;
  title: string;
  start: number;
  end: number;
}

export interface Caption {
  id: string;
  speaker: string;
  start: number;
  end: number;
  text: string;
  translation?: string;
}

// 索引条目：主页只需这些字段，字幕按需从详情文件加载
export interface Episode {
  meta: {
    id: string;
    title: string;
    show: string;
    audioSrc: string;
    duration: number;
    speakers: Speaker[];
    date?: string;
    summary?: string;
  };
  chapters: Chapter[];
}

// 单集详情：进入内容页时按 id 加载
export interface EpisodeDetail {
  captions: Caption[];
}

export interface Library {
  episodes: Episode[];
}
