// Dev check: the real app on made-up books and videos, without Tauri, models or network.
// ?route=home|empty|course|long|new|folder|source|settings|setup|watch|ending
// &reading keeps an import pending. &loading holds the route's main wait; values pages, document,
// cover, source, sections, chat and tutor isolate those waits for inspection. &tour=new|list|player shows the tour. &many adds made-up voices. window.tutor(prompt) answers in the chat. &os=mac|win|linux sets window buttons.
import { createRoot } from 'react-dom/client';
import App from '../App';
import PlayerScreen from '../player/PlayerScreen';
import type { PipelineEvent } from '../pipeline/streamVideo';
import { markChecksPassed } from '../firstLaunch/checks';
import type { FilmScene } from '../film/types';
import type { LibraryRoute } from '../home/Home';
import type { IR, SectionIR } from '../home/api';
import { memoryJsonStore, sourceFor } from '../storage/store';
import { fakeVideoStore, type StoredScene, type VideoBundle } from '../storage/videos';
import { scene } from '@motion/stage/demo';
import cacheSheet from '../../packages/motion/src/film/fixtures/cache-motion.txt?raw';
import cacheArt from '../../packages/motion/src/film/fixtures/cache-art.txt?raw';
import cacheTiming from '../../packages/motion/src/film/fixtures/cache-timing.json';
import vaxSheet from '../../packages/motion/src/film/fixtures/vax-motion.txt?raw';
import vaxArt from '../../packages/motion/src/film/fixtures/vax-art.txt?raw';
import vaxTiming from '../../packages/motion/src/film/fixtures/vax-timing.json';
import derivSheet from '../../packages/motion/src/film/fixtures/deriv-motion.txt?raw';
import derivArt from '../../packages/motion/src/film/fixtures/deriv-art.txt?raw';
import derivTiming from '../../packages/motion/src/film/fixtures/deriv-timing.json';
import derivTex from '../../packages/motion/src/film/fixtures/deriv-tex.json';
import { addManyVoices, extra } from './manyVoices';
import '../index.css';

const query = new URLSearchParams(location.search), os = query.get('os');
if (os) Object.defineProperty(navigator, 'platform', { value: { mac: 'MacIntel', win: 'Win32', linux: 'Linux x86_64' }[os] });
if (query.has('many')) addManyVoices();
const at = query.get('route') ?? 'home', reading = query.has('reading');
const loading = query.get('loading');
const wait = <T,>() => new Promise<T>(() => {});
const films = {
  cache: { sheet: cacheSheet, art: cacheArt, timing: cacheTiming, tex: {} }, vax: { sheet: vaxSheet, art: vaxArt, timing: vaxTiming, tex: {} },
  deriv: { sheet: derivSheet, art: derivArt, timing: derivTiming, tex: derivTex },
} as unknown as Record<'cache' | 'vax' | 'deriv', FilmScene>;

// Books: [chapter, its sections]. Pages are invented, in order.
type Outline = [string, string[]][];
const calculus: Outline = [
  ['1 Functions and graphs', ['Review of functions', 'Basic classes of functions', 'Trigonometric functions', 'Inverse functions', 'Exponentials and logarithms']],
  ['2 Limits', ['A preview of calculus', 'The limit of a function', 'The limit laws', 'Continuity', 'The precise definition of a limit']],
  ['3 Derivatives', ['Defining the derivative', 'The derivative as a function', 'Differentiation rules', 'Derivatives as rates of change', 'Derivatives of trigonometric functions', 'The chain rule', 'Derivatives of inverse functions', 'Implicit differentiation', 'Derivatives of exponential and logarithmic functions']],
  ['4 Applications of derivatives', ['Related rates', 'Linear approximations and differentials', 'Maxima and minima', 'The mean value theorem', 'Derivatives and the shape of a graph', 'Limits at infinity and asymptotes', 'Applied optimization problems', "L'Hôpital's rule", "Newton's method", 'Antiderivatives']],
];
const caches: Outline = [['1 Caches', ['What a cache holds', 'Direct-mapped caches', 'When two blocks collide', 'Fully associative caches', 'Searching every slot at once', 'Set-associative caches', 'Measuring miss rate']], ['2 Virtual memory', ['Pages and frames', 'The page table', 'The TLB', 'Page faults']]];
const biology: Outline = ['Introduction to biology', 'The chemical foundation of life', 'Biological macromolecules', 'Cell structure', 'Structure and function of membranes', 'Metabolism', 'Cellular respiration', 'Photosynthesis', 'Cell communication', 'Cell reproduction', 'Meiosis and sexual reproduction', 'The immune system']
  .map((name, c) => [`${c + 1} ${name}`, c === 11 ? ['Innate immune response', 'How vaccines work', 'Antibodies', 'Antigen presentation', 'Immune memory'] : Array.from({ length: 4 + c % 3 }, (_, i) => ['Overview and key terms', 'How it is built', 'What makes it change', 'Measuring it in the lab', 'Worked problems', 'Where it goes wrong'][i])]);
let page = 1;
const book = (outline: Outline): IR => ({ outline_version: 1, sections: outline.map(([title, names], c) => ({ id: `c${c + 1}`, title, level: 1, anchors: [{ page }],
  children: names.map((name, i): SectionIR => ({ id: `c${c + 1}s${i + 1}`, title: `${c + 1}.${i + 1} ${name}`, level: 2, anchors: [{ page }, { page: page += 6 + (i * 5 + c) % 9 }], children: [], markdown: name, passages: [{ id: `p${c + 1}-${i + 1}`, markdown: name, boxes: [] }] })), passages: [] })) });
const names = { calculus: 'Calculus Volume 1.pdf', caches: 'Computer Organization.pdf', biology: 'Biology 2e.pdf', notes: 'Lecture 7 notes.docx', matrices: 'Matrices worksheet.pdf' };
const books: Partial<Record<keyof typeof names, IR>> = { calculus: book(calculus), caches: book(caches), biology: book(biology), notes: book([['Interval estimates', []]]), ...(reading ? {} : { matrices: book([['Row reduction', []], ['Determinants', []]]) }) };
const path = (k: keyof typeof names) => `/books/${names[k]}`;
const folderOf: Record<string, string | null> = { calculus: 'calc', caches: 'arch', biology: 'bio', notes: null, matrices: 'calc-hw' };
const cover = (name: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 76 98"><rect width="76" height="98" fill="#d9d6cc"/><path d="M0 0h76v30H0z" fill="#4b5a68"/><text x="8" y="50" font-family="system-ui" font-size="9">${name.split(/[ .]/)[0]}</text></svg>`)}`;
const sources = (Object.keys(names) as (keyof typeof names)[]).map(k => ({ ...sourceFor(path(k)), folderId: folderOf[k], pageCount: { calculus: 873, caches: 412, biology: 1475, notes: 12, matrices: 9 }[k], thumbnailUrl: cover(names[k]) }));

// Captions are what the film itself says.
const stored = (film: FilmScene, durationSec: number): StoredScene => ({ sceneId: 'one', scene: { ...scene, beats: film.timing.says.map(say => ({ say, actions: [] })) },
  timeline: { events: film.timing.segs.flatMap(([start, end], beat) => start < durationSec ? [{ start, end, verb: 'say' as const, beat, args: {} }] : []), totalSec: durationSec, insertedSilences: [] }, film, audioFile: '/silence.wav', durationSec });
const makeVideo = (id: string, title: string, bookName: keyof typeof names, sectionId: string, film: keyof typeof films, shown: number, minutes: number, seen: number | 'watched' = 0, age = 1): VideoBundle => {
  const total = minutes * 60;
  if (seen) localStorage.setItem(`tangent.watch.${id}`, JSON.stringify({ position: seen === 'watched' ? total : seen * total, duration: total, watched: seen === 'watched', updatedAt: Date.now() - age * 1e6 }));
  else localStorage.removeItem(`tangent.watch.${id}`);
  // The picture is taken near the end of the first scene, so its length decides the frame.
  return { id, title, createdAt: Date.now() - age * 3.6e6, complete: true, source: { pdfPath: path(bookName), sectionId, sectionTitle: title }, scenes: [stored(films[film], shown), { ...stored(films[film], total - shown), sceneId: 'rest', film: undefined }] };
};
const videos = [
  makeVideo('d1', 'Defining the derivative', 'calculus', 'c3s1', 'deriv', 34, 8, .62, 1), makeVideo('d2', 'The derivative as a function', 'calculus', 'c3s2', 'deriv', 57, 6.8, 0, 2), makeVideo('d3', 'Derivatives as rates of change', 'calculus', 'c3s4+c3s5+c3s6', 'deriv', 20, 5.9, 0, 3),
  makeVideo('d4', 'A preview of calculus', 'calculus', 'c2s1', 'deriv', 15, 6.2, 'watched', 20), makeVideo('d5', 'The limit of a function', 'calculus', 'c2s2', 'deriv', 26, 7.7, 'watched', 19), makeVideo('d6', 'The limit laws', 'calculus', 'c2s3', 'deriv', 45, 5.5, 'watched', 18),
  makeVideo('m1', 'What a cache holds', 'caches', 'c1s1', 'cache', 4, 5.3, 'watched', 12), makeVideo('m2', 'Direct-mapped caches', 'caches', 'c1s2', 'cache', 20, 6.5, .35, .5), makeVideo('m3', 'When two blocks collide', 'caches', 'c1s3', 'cache', 12.5, 4.7, .35, 10), makeVideo('m4', 'Fully associative caches', 'caches', 'c1s4', 'cache', 32, 5, 0, 9),
  makeVideo('b1', 'How vaccines work', 'biology', 'c12s2', 'vax', 17.7, 7.4, .8, 5), makeVideo('b2', 'Antibodies', 'biology', 'c12s3', 'vax', 44, 6.1, 0, .8), makeVideo('b3', 'Immune memory', 'biology', 'c12s5', 'vax', 56, 6.9, 0, 7),
  { ...makeVideo('b4', 'Cell structure', 'biology', 'c4', 'vax', 9, 5, 0, 30), scenes: [{ ...stored(films.vax, 300), film: undefined }], complete: false },
];

// A short video with five parts and a quiz, for the player's own screens.
const ask = (i: number, prompt: string, choices: string[] | undefined, answer: string) => ({ id: `q${i}`, afterScene: i, kind: choices ? 'mcq' as const : 'short' as const, prompt, choices, answer, explanation: 'The slope between two points settles on one number as they move together.', source: 'generated' as const });
const tour = { ...makeVideo('tour', 'Slopes in five parts', 'calculus', 'c3s4', 'deriv', 34, 1), scenes: ['A ball rolls down a hill', 'Average speed', 'Closer and closer', 'The slope at one point', 'Why it matters'].map((title, i) => ({ ...stored({ ...films.deriv, title }, 12), sceneId: `scene-${i + 1}` })),
  checkpoints: [ask(0, 'What does the steepness of the curve tell you?', ['How fast the ball moves', 'How heavy the ball is', 'How long the hill is'], 'How fast the ball moves'), ask(2, 'In your own words, why do we move the two points closer together?', undefined, 'So the average becomes the slope at one point.'),
    ask(3, 'Which of these is the slope at a point?', ['The limit of the average slopes as the gap shrinks to zero', 'The average of every slope on the curve, from the first point to the last', 'The height of the curve at that point', 'The length of the curve between the two points'], 'The limit of the average slopes as the gap shrinks to zero')] };
if (at === 'ending') videos.push(tour as VideoBundle);

// One video over three sections, whose scenes say which one they are about.
const wide = videos.find(v => v.id === 'd3')!, [head, rest] = wide.scenes;
wide.scenes = [{ ...head, passageIds: [['p3-4']] }, ...[['p3-5', 95], ['p3-6', 120], ['p3-6', 119]].map(([id, sec], i) => ({ ...rest, sceneId: `rest-${i}`, passageIds: [[id as string]], durationSec: sec as number, timeline: { ...rest.timeline, totalSec: sec as number } }))];

const none = at === 'empty';
const flat = (items: SectionIR[]): SectionIR[] => items.flatMap(s => [s, ...flat(s.children)]);
const memory = memoryJsonStore(none ? {} : {
  library: { folders: [
    { id: 'calc', name: 'Calculus I', emoji: '', openedAt: 1 }, { id: 'calc-hw', name: 'Homework', emoji: '', openedAt: 1, parentId: 'calc' }, { id: 'arch', name: 'Computer Architecture', emoji: '', openedAt: 1, pinned: true },
    { id: 'bio', name: 'Immunology', emoji: '', openedAt: 1, pinned: true }, { id: 'lin', name: 'Linear Algebra', emoji: '', openedAt: 1 }, { id: 'old', name: 'Chemistry 101', emoji: 'flask', openedAt: 0, hidden: true },
  ], sources: sources.map(source => source.pdfPath !== path('calculus') ? source : {
    ...source, pageCount: loading === 'document' ? undefined : source.pageCount,
    thumbnailUrl: loading === 'cover' ? '/__loading-preview.png' : source.thumbnailUrl,
  }) },
  ...Object.fromEntries(Object.entries(books).flatMap(([k, ir]) => {
    const id = sourceFor(path(k as keyof typeof names)).id, sections = flat(ir!.sections);
    return [[`ir-${id}`, ir], [`titles-${id}`, { signature: JSON.stringify(sections.map(s => [s.id, s.title])), titles: sections.map(s => s.title) }]];
  })),
});

const store = { ...memory, read<T>(key: string): Promise<T | null> {
  const outline = `ir-${sourceFor(path('calculus')).id}`;
  if ((loading === '' && at === 'home' && key === 'library') ||
      (loading === '' && ['course', 'source'].includes(at) && key === outline) ||
      (loading === 'source' && key === outline) ||
      (loading === 'chat' && key.startsWith('threads-')) ||
      (loading === 'thumbs' && key.startsWith('thumb-'))) return wait();
  return memory.read<T>(key);
} };

// Native calls the library makes on its own. Reading a new file never ends, like a long book.
const silence = () => {
  const rate = 8000, bytes = new Uint8Array(44 + rate * 2 * 480), head = new DataView(bytes.buffer);
  for (const [i, text] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']] as const) [...text].forEach((c, n) => head.setUint8(i + n, c.charCodeAt(0)));
  head.setUint32(4, bytes.length - 8, true); head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 1, true);
  head.setUint32(24, rate, true); head.setUint32(28, rate * 2, true); head.setUint16(32, 2, true); head.setUint16(34, 16, true); head.setUint32(40, bytes.length - 44, true);
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
};
const wav = silence();
if (at === 'watch' && (loading === '' || loading === 'seek')) {
  const browserFetch = window.fetch.bind(window);
  window.fetch = (input, init) => input === '/pending.wav' ? wait() : browserFetch(input, init);
}
Object.assign(window, { __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} }, __TAURI_INTERNALS__: {
  metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } }, transformCallback: () => 1, unregisterCallback() {}, convertFileSrc: (file: string) => file === '/pending.wav' ? file : wav,
  invoke: async (command: string, args: { method?: string; params?: { ir: IR } } = {}) => {
    if (loading !== null && (command === 'pdf_page' || args.method === 'pdf_info' || command === 'llm_complete')) return wait();
    if (command === 'sidecar_call' && args.method === 'list_sections') return flat(args.params!.ir.sections).map(({ id, title, level, anchors }) => ({ id, title, level, anchors }));
    if (command === 'sidecar_call' && args.method === 'ingest_pdf') return new Promise(() => {});
    if (command === 'launch_checks') return { installed: 'ok', version: '2.1.0', signedIn: 'signed_out', installations: ['claude'] };
    if (command === 'sidecar_call' && args.method === 'voice_status') return { using: 'caramel', best: 'caramel', old: 225.4e6, voices: [
      { name: 'caramel', speaker: 'woman', fits: true, ready: true, size: 3.65e9, disk: 3.65e9 }, { name: 'neutts', speaker: 'caramel', fits: true, ready: query.has('both'), size: 79.5e6, disk: query.has('both') ? 96e6 : 0 },
      ...(query.has('many') ? extra.map((v, i) => ({ name: v.name, speaker: v.speakers[0].toLowerCase(), fits: v.fits, ready: i % 3 === 0, size: v.size, disk: i % 3 ? 0 : v.size })) : [])] };
    if (command === 'sidecar_call' && args.method === 'voice_download') return new Promise(() => {});
    if (command === 'sidecar_call') throw new Error('Not available on this page');
    return command.startsWith('plugin:event') ? 1 : null;
  },
} });
const tourWanted = query.get('tour'); // &tour=new|list|player
if (tourWanted === 'new') localStorage.removeItem('tangent.tour'); else localStorage.setItem('tangent.tour', JSON.stringify({ list: tourWanted === 'list', player: tourWanted === 'player', did: [] }));
if (at === 'setup') localStorage.removeItem('tangent.checksPassed'); else markChecksPassed();
const source = (k: keyof typeof names) => sourceFor(path(k)).id;
const routes: Record<string, LibraryRoute> = { course: { s: 'folder', folderId: 'calc' }, short: { s: 'folder', folderId: 'arch' }, long: { s: 'folder', folderId: 'bio' }, new: { s: 'folder', folderId: 'lin' }, folder: { s: 'folder', folderId: 'calc-hw' }, source: { s: 'source', sourceId: source('calculus') }, settings: { s: 'settings' } };
const opening = loading !== null && at === 'watch';
const fixtureVideo = {
  ...tour, scenes: tour.scenes.map((scene, i) => (loading === '' && i === 0 || loading === 'seek' && i === 2)
    ? { ...scene, audioFile: '/pending.wav' } : scene),
} as VideoBundle;
const pendingStream: AsyncIterable<PipelineEvent> = { [Symbol.asyncIterator]: () => ({ next: wait }) };
createRoot(document.getElementById('root')!).render(at === 'watch' && loading === 'sections'
  ? <PlayerScreen title="Slopes in five parts" stream={pendingStream} store={store} onBack={() => {}} />
  : <App store={store} videoStore={fakeVideoStore(none ? [] : videos)} provider={{ complete: async prompt => loading === 'tutor' ? wait() : (window as { tutor?: (prompt: string) => string }).tutor?.(prompt) ?? '{}' }}
  initial={at === 'ending' || opening ? { s: 'watch', video: opening ? fixtureVideo : tour as VideoBundle, at: loading && loading !== 'seek' ? 6 : undefined, back: { s: 'folder', folderId: 'calc' } } : routes[at === 'watch' ? 'course' : at] ?? { s: 'home' }} />);
if (at === 'watch' && !opening) setTimeout(() => document.querySelector<HTMLElement>('[title="The derivative as a function"]')?.click(), 1500);
