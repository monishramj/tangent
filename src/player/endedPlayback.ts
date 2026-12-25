export type EndNavigation = {
  next?: { kind: 'section' | 'video'; title: string; open: () => void | Promise<void> };
  backToCourse?: () => void;
};

export type EndedPlayback = EndNavigation & {
  kind: 'ended';
  replay: () => void;
  scenes: { index: number; title: string; time: number; thumbnail?: string; rewatch: () => void }[];
  quiz?: { right: number; answered: number; total: number; take: () => void };
};
