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

export interface Segment {
  id: string;
  speaker: string;
  start: number;
  end: number;
  text: string;
}

export interface Episode {
  meta: {
    id: string;
    title: string;
    show: string;
    audioSrc: string;
    duration: number;
    speakers: Speaker[];
    demo?: boolean;
    // 节目库时间轴日期（YYYY-MM-DD）；项目无真实发布数据，演示用
    date?: string;
  };
  chapters: Chapter[];
  segments: Segment[];
  captions: Caption[];
}

export interface Library {
  episodes: Episode[];
  // 单文件构建时内联的音频数据，键为剧集的 audioSrc；共享音频只存一份
  audioData?: Record<string, string>;
}
