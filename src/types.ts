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
  };
  chapters: Chapter[];
  segments: Segment[];
  captions: Caption[];
}
