// The film scene the player shows right now, offered to the developer panel for live editing.
import type { FilmScene } from "../film/types";
import type { LLMProvider } from "../llm/provider";

export type OpenScene = {
  name: string; film: FilmScene; edited: boolean; source: string; provider: LLMProvider;
  /** undefined goes back to the scene as it was made. */
  show(film: FilmScene | undefined): void;
  save(film: FilmScene): Promise<void>;
};
let open: OpenScene | null = null;
const listeners = new Set<() => void>();
export const openScene = () => open;
export function offerScene(scene: OpenScene | null) { open = scene; listeners.forEach(listener => listener()); }
export const subscribeScene = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
