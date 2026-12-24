// Live variables for developer mode. Code reads a value through the function `knob()` returns; the developer panel
// changes it without a rebuild. Changes live in localStorage and count only while developer mode is on.
type Value = number | string | boolean;
type Spec = { group: string; label: string; help?: string; min?: number; max?: number; step?: number; options?: readonly string[]; kind?: "prompt" | "colour" };
export type Knob = Spec & { id: string; default: Value };

const KEY = "tangent.knobs", DEV_KEY = "tangent.dev";
const knobs = new Map<string, Knob>();
const listeners = new Set<() => void>();
let version = 0;
const changed = () => { version++; listeners.forEach(listener => listener()); };

const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
let dev = read(DEV_KEY) === "1";
let saved: Record<string, unknown> = {};
try { saved = { ...(JSON.parse(read(KEY) ?? "{}") as object) }; } catch { /* unreadable: start from the defaults */ }

export const devOn = () => dev;
/** Mirrors the Rust flag (`devlog.ts` owns it), so generation code can ask without waiting. */
export function setDevOn(on: boolean) {
  if (dev === on) return;
  dev = on;
  try { localStorage.setItem(DEV_KEY, on ? "1" : "0"); } catch { /* this session only */ }
  changed();
}
export const subscribeKnobs = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const knobsVersion = () => version;

function valid(knob: Knob, value: unknown): Value | undefined {
  if (typeof value !== typeof knob.default) return undefined;
  if (typeof value === "number") return Number.isFinite(value) ? Math.min(knob.max ?? Infinity, Math.max(knob.min ?? -Infinity, value)) : undefined;
  if (knob.options && !knob.options.includes(value as string)) return undefined;
  if (knob.kind === "colour" && !/^#[0-9a-f]{6}$/i.test(value as string)) return undefined;
  return value as Value;
}

/** Declare a variable once, at module level. */
export function knob<T extends Value>(id: string, value: T, spec: Spec): () => T extends number ? number : T extends boolean ? boolean : string {
  const entry: Knob = { ...spec, id, default: value };
  knobs.set(id, entry);
  return () => ((dev ? valid(entry, saved[id]) : undefined) ?? value) as never;
}
export const prompt = (id: string, label: string, text: string, help?: string) => knob(`prompt.${id}`, text, { group: "Prompts", label, help, kind: "prompt" });

export const allKnobs = () => [...knobs.values()];
export const isChanged = (id: string) => { const k = knobs.get(id); return !!k && valid(k, saved[id]) !== undefined; };
export const knobValue = (id: string): Value | undefined => { const k = knobs.get(id); return k && (valid(k, saved[id]) ?? k.default); };

/** undefined, or the default itself, removes the change. Returns false when it could not be saved for next time. */
export function setKnob(id: string, value: Value | undefined): boolean {
  const k = knobs.get(id);
  if (!k) return false;
  const next = valid(k, value);
  if (next === undefined || next === k.default) delete saved[id];
  else saved[id] = next;
  return store();
}
function store() {
  changed();
  try { localStorage.setItem(KEY, JSON.stringify(saved)); return true; } catch { return false; }
}
export function resetKnobs() { saved = {}; return store(); }
/** Only what differs from the defaults, ready to paste into a chat or back into `importKnobs`. */
export const exportKnobs = () => JSON.stringify(Object.fromEntries(allKnobs().filter(k => isChanged(k.id)).map(k => [k.id, knobValue(k.id)])), null, 2);
/** Returns how many variables were taken over; throws when the text is not JSON. */
export function importKnobs(text: string): number {
  const given = JSON.parse(text) as Record<string, unknown>;
  let taken = 0;
  for (const [id, value] of Object.entries(given ?? {})) {
    const k = knobs.get(id), next = k && valid(k, value);
    if (next !== undefined) { saved[id] = next; taken++; }
  }
  store();
  return taken;
}
