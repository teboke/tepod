export interface Speaker {
  name: string;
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
  segmentId: string;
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
