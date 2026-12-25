export type EndNavigation = {
  next?: { kind: 'section' | 'video'; title: string; open: () => void | Promise<void> };
  backToCourse?: () => void;
};

/** One part of the video, for the end screen and the quiz score. */
export type VideoPart = { index: number; title: string; time: number; thumbnail?: string; rewatch: () => void };

export type EndedPlayback = EndNavigation & {
  kind: 'ended';
  replay: () => void;
  scenes: VideoPart[];
  /** `missed`: the parts whose questions were answered wrong. */
  quiz?: { right: number; answered: number; total: number; missed: number[]; take: () => void };
};
