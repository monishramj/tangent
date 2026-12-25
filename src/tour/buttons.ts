import type { IconName } from '@/components/Icon';
import { displayBinding, getBinding, type ActionId } from '@/keybinds';

export type TourButton = { id: string; icon: IconName; name: string; text: string; action?: ActionId };
/** What the video's buttons do. `id` is the button's data-tour in the player; a video without a quiz or book has no such button. */
export const playerButtons: TourButton[] = [
  { id: 'play', icon: 'play', name: 'Play and pause', text: 'Clicking the picture does the same.', action: 'playPause' },
  { id: 'checks', icon: 'quiz', name: 'Quiz', text: 'All the questions about this video. They also come up one at a time while you watch.', action: 'checks' },
  { id: 'ask', icon: 'chat', name: 'Ask a question', text: 'Pauses the video so you can ask about what is on the screen.', action: 'ask' },
  { id: 'textbook', icon: 'book', name: 'Textbook', text: 'Your own pages, next to the video. They follow what is being said.', action: 'textbook' },
  { id: 'sections', icon: 'sections', name: 'Sections', text: 'Every part of the video. Click one to go there.', action: 'transcript' },
  { id: 'captions', icon: 'captions', name: 'Captions', text: 'Shows the words under the picture as they are said.', action: 'captions' },
  { id: 'settings', icon: 'gear', name: 'Playback settings', text: 'Speed, picture quality and how big the captions are.' },
];
export const keyOf = (b: TourButton) => b.action && getBinding(b.action)[0] ? displayBinding(getBinding(b.action)[0]) : undefined;
