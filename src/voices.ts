/** Every voice there is, with its own settings. Setup and Settings list what stands here; `SPEAKERS` in
 *  sidecar/tangent_sidecar/voices.py mirrors the names. The first speaker is the one used unless picked. */
export const VOICES = {
  caramel: { title: 'Caramel', about: 'Sounds the most like a person', speakers: { woman: 'Woman', man: 'Man' } },
  neutts: { title: 'NeuTTS Mini', about: 'Small and quick on any computer', speakers: { caramel: 'Like Caramel', amelia: 'Amelia', oscar: 'Oscar' } },
} as const satisfies Record<string, { title: string; about: string; speakers: Record<string, string> }>;
export type VoiceName = keyof typeof VOICES;
export const voiceNames = Object.keys(VOICES) as VoiceName[];

export const speakersOf = (voice: VoiceName): [id: string, label: string][] => Object.entries(VOICES[voice].speakers);
/** The recordings of a voice and speaker: src/assets/voices/<this>-<line>.mp3. */
export const reader = (voice: VoiceName, speaker?: string) => {
  const [first, ...others] = speakersOf(voice).map(([id]) => id);
  return speaker && speaker !== first && others.includes(speaker) ? `${voice}-${speaker}` : voice;
};
export const voiceSize = (bytes: number) => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
