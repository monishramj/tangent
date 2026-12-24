// The last AI calls with their full text, for the developer panel. Memory only: prompts carry the student's own sources.
import type { CompleteOpts, LLMProvider } from "../llm/provider";
import { devOn } from "./knobs";

export type Call = {
  id: number; at: number; provider: string; step: string; prompt: string; opts: CompleteOpts;
  ms?: number; answer?: string; error?: string;
};
const LIMIT = 60;
let calls: Call[] = [], next = 1;
const listeners = new Set<() => void>();
const update = (list: Call[]) => { calls = list.slice(0, LIMIT); listeners.forEach(listener => listener()); };

export const allCalls = () => calls;
export const clearCalls = () => update([]);
export const subscribeCalls = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export async function recorded(name: string, provider: LLMProvider, prompt: string, opts: CompleteOpts = {}): Promise<string> {
  if (!devOn()) return provider.complete(prompt, opts);
  const { signal: _signal, ...kept } = opts;
  const call: Call = { id: next++, at: Date.now(), provider: name, step: opts.step ?? prompt.trim().slice(0, 48), prompt, opts: kept };
  const finish = (result: Partial<Call>) => update(calls.map(c => c.id === call.id ? { ...c, ...result, ms: Date.now() - call.at } : c));
  update([call, ...calls]);
  try {
    const answer = await provider.complete(prompt, opts);
    finish({ answer });
    return answer;
  } catch (e) {
    finish({ error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}
