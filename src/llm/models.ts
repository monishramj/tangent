import { getChoice, type ProviderName } from "./registry";

export type VideoStep = "script" | "art" | "motion" | "check" | "repair";

// The first model in each list is the default. Keep the IDs in sync with llm.rs.
export const MODELS: Record<ProviderName, { id: string; label: string }[]> = {
  claude: [
    { id: "haiku", label: "Haiku" },
    { id: "sonnet", label: "Sonnet" },
    { id: "opus", label: "Opus" },
  ],
  codex: [
    { id: "gpt-6.2-sol", label: "GPT-6.2 Sol" },
    { id: "gpt-6.3-astra", label: "GPT-6.3 Astra" },
    { id: "gpt-6.2-astra", label: "GPT-6.2 Astra" },
    { id: "gpt-6.1-terra", label: "GPT-6.1 Terra" },
    { id: "gpt-6.1-sol", label: "GPT-6.1 Sol" },
    { id: "gpt-6-astra", label: "GPT-6 Astra" },
    { id: "gpt-6-sol", label: "GPT-6 Sol" },
    { id: "gpt-6-luna", label: "GPT-6 Luna" },
    { id: "gpt-5.6-luna", label: "GPT-5.6 Luna" },
  ],
  agy: [
    { id: "gemini-3.8-flash-medium", label: "Gemini 3.8 Flash Medium" },
    { id: "gemini-3.8-flash-high", label: "Gemini 3.8 Flash High" },
  ],
};

/** Steps that do better on another model than a provider's default one (measured: docs/areas/gen.md). They apply while
 *  the video model is the default; picking another video model uses that one everywhere. */
const STEP_DEFAULTS: Partial<Record<ProviderName, Partial<Record<VideoStep, string>>>> = { claude: { script: "sonnet", motion: "sonnet" } };

/** steps: a model id, "" = same as the video, absent = the default. */
type ModelChoice = { main: string; steps: Partial<Record<VideoStep, string>> };
const KEY = "tangent.models";
const STEPS: VideoStep[] = ["script", "art", "motion", "check", "repair"];

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function readChoices(): Record<string, unknown> {
  try { return asRecord(JSON.parse(localStorage.getItem(KEY) ?? "{}")); }
  catch { return {}; }
}

export function getModelChoice(provider: ProviderName): ModelChoice {
  const saved = asRecord(readChoices()[provider]);
  const savedSteps = asRecord(saved.steps);
  const allowed = (id: unknown): id is string => MODELS[provider].some(model => model.id === id);
  const steps: ModelChoice["steps"] = {};
  for (const step of STEPS) {
    const id = savedSteps[step];
    if (id === "" || allowed(id)) steps[step] = id;
  }
  return { main: allowed(saved.main) ? saved.main : MODELS[provider][0].id, steps };
}

export function setModelChoice(provider: ProviderName, choice: ModelChoice): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readChoices(), [provider]: choice }));
    return true;
  } catch { return false; }
}

/** The step's own model, or "" when it uses the video's. */
export function stepModel(provider: ProviderName, { main, steps }: ModelChoice, step: VideoStep): string {
  return steps[step] ?? (main === MODELS[provider][0].id ? STEP_DEFAULTS[provider]?.[step] : undefined) ?? "";
}

export function modelFor(step: VideoStep): string {
  const provider = getChoice(), choice = getModelChoice(provider);
  return stepModel(provider, choice, step) || choice.main;
}
