type Voice = { title: string; about: string; /** The first is used unless picked. */ speakers: Record<string, string>;
  /** What a computer must have for it. */ needs?: string; /** Said under Speaker once another than the first is picked. */ othersNote?: string };
/** Every voice there is, with its own settings. Setup and Settings list whatever stands here, however long it gets.
 *  `SPEAKERS` in sidecar/tangent_sidecar/voices.py mirrors the names. */
const all = {
  caramel: { title: 'Caramel', about: 'Sounds the most like a person', speakers: { woman: 'Woman', man: 'Man' }, needs: 'a Mac with Apple Silicon and 12 GB of memory' },
  neutts: { title: 'NeuTTS Mini', about: 'Small and quick on any computer', speakers: { caramel: 'Like Caramel', amelia: 'Amelia', oscar: 'Oscar' }, othersNote: 'Keeps one tone. Only the first one changes mood with the story.' },
} satisfies Record<string, Voice>;
export type VoiceName = keyof typeof all;
export const VOICES: Record<VoiceName, Voice> = all;
export const voiceNames = Object.keys(VOICES) as VoiceName[];

export const speakersOf = (voice: VoiceName): [id: string, label: string][] => Object.entries(VOICES[voice].speakers);
/** The recordings of a voice and speaker: src/assets/voices/<this>-<line>.mp3. */
export const reader = (voice: VoiceName, speaker?: string) => {
  const [first, ...others] = speakersOf(voice).map(([id]) => id);
  return speaker && speaker !== first && others.includes(speaker) ? `${voice}-${speaker}` : voice;
};
export const voiceSize = (bytes: number) => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
