// Dev check: the real Home (sidebar, courses, rows, menus) on in-memory stores. ?route=folder|sub|source|settings|empty
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import Home, { type LibraryRoute } from '../home/Home';
import { memoryJsonStore, sourceFor } from '../storage/store';
import { fakeVideoStore, type VideoBundle } from '../storage/videos';
import '../index.css';

const src = (path: string, folderId: string | null, pageCount = 24) => ({ ...sourceFor(path), folderId, pageCount });
const sources = [
  src('/books/OpenIntro Statistics.pdf', 'stat'), src('/books/Ch 3 Probability.pdf', 'unit1', 41), src('/books/Ch 4 Distributions.pdf', 'unit1', 38),
  src('/books/Exam 2 review.pptx', 'exam2'), src('/books/Algorithms.pdf', 'cs', 812), src('/notes/Lecture 7 notes.docx', null), src('/notes/Syllabus.pdf', null, 6),
];
const empty = new URLSearchParams(location.search).get('route') === 'empty';
const store = memoryJsonStore(empty ? {} : { library: { folders: [
  { id: 'stat', name: 'STAT 350', emoji: '📊', openedAt: 1 }, { id: 'unit1', name: 'Unit 1', emoji: '', openedAt: 1, parentId: 'stat' },
  { id: 'exam2', name: 'Exam 2', emoji: '', openedAt: 1, parentId: 'stat' }, { id: 'cs', name: 'CS 251', emoji: '🌳', openedAt: 1 },
], sources } });
const video = (id: string, title: string, pdfPath: string, minutes: number): VideoBundle => ({ id, title, createdAt: Date.now() - minutes * 3e6, complete: true,
  source: { pdfPath, sectionId: 's', sectionTitle: title }, scenes: [{ durationSec: minutes * 60 }] } as VideoBundle);
const videos = fakeVideoStore(empty ? [] : [video('a', 'Conditional probability', sources[1].pdfPath, 7), video('b', 'Bayes rule', sources[1].pdfPath, 9), video('c', 'Binary heaps', sources[4].pdfPath, 6)]);
const routes: Record<string, LibraryRoute> = { folder: { s: 'folder', folderId: 'stat' }, sub: { s: 'folder', folderId: 'unit1' }, source: { s: 'source', sourceId: sources[1].id }, settings: { s: 'settings' } };
const provider = { complete: async () => '{}' };

function Check() {
  const [route, setRoute] = useState<LibraryRoute>(routes[new URLSearchParams(location.search).get('route') ?? ''] ?? { s: 'home' });
  return <Home jsonStore={store} store={videos} provider={provider} route={route} onNavigate={setRoute} />;
}
createRoot(document.getElementById('root')!).render(<Check />);
