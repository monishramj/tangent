// Made-up voices beside the real two, to check that the menus hold any number. They borrow NeuTTS's words and have no sound.
import { VOICES, voiceNames, type VoiceName } from '@/voices';
import lines from '@/setup/lines.json';

const names = ['Juniper', 'Basalt', 'Marigold', 'A voice with quite a long name', 'Comet', 'Saffron', 'Tidewater', 'Linden', 'Quartz', 'Ember', 'Fable', 'Harbor'];
const people = ['Ada', 'Bruno', 'Celeste', 'Dmitri', 'Esperanza', 'Farid', 'Greta', 'Hiroshi', 'Imani', 'Jonas', 'Katarzyna', 'Liam', 'Mei', 'Nikhil', 'Oluwaseun', 'Priya', 'Quentin', 'Rosa'];
export const extra = names.map((title, i) => ({ name: `v${i}` as VoiceName, title, size: 6e7 * (i + 1) ** 2, fits: i !== 4, speakers: people.slice(0, [1, 18, 2, 5][i % 4]) }));
export function addManyVoices() {
  const clips = lines as Record<string, unknown>;
  for (const v of extra) {
    if (voiceNames.includes(v.name)) continue;
    VOICES[v.name] = { title: v.title, about: 'Made up, to see how the list holds', speakers: Object.fromEntries(v.speakers.map(p => [p.toLowerCase(), p])) };
    voiceNames.push(v.name);
    for (const id of [v.name, ...v.speakers.slice(1).map(p => `${v.name}-${p.toLowerCase()}`)]) clips[id] = lines.neutts;
  }
}
