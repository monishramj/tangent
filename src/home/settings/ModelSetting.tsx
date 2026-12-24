import { useState } from "react";
import Select from "@/components/ui/Select";
import { getModelChoice, MODELS, setModelChoice, type VideoStep } from "@/llm/models";
import type { ProviderName } from "@/llm/registry";

const STEPS: Record<VideoStep, string> = {
  script: "Script",
  art: "Drawings",
  motion: "Animation",
  check: "Visual check",
  repair: "Repairs",
};

export default function ModelSetting({ provider }: { provider: ProviderName }) {
  const [saved, setSaved] = useState<{ provider: ProviderName; choice: ReturnType<typeof getModelChoice> }>();
  const [failedProvider, setFailedProvider] = useState<ProviderName>();
  const choice = saved?.provider === provider ? saved.choice : getModelChoice(provider);
  const options = MODELS[provider].map(({ id, label }) => <option key={id} value={id}>{label}</option>);
  const save = (next: typeof choice) => {
    if (setModelChoice(provider, next)) {
      setSaved({ provider, choice: next });
      setFailedProvider(undefined);
    } else {
      setFailedProvider(provider);
    }
  };

  return <div>
    <label className="tl-setting-row">
      <span>Model</span>
      <Select value={choice.main} onChange={e => save({ ...choice, main: e.target.value })}>{options}</Select>
    </label>
    <details>
      <summary className="cursor-pointer py-2">Advanced</summary>
      {(Object.keys(STEPS) as VideoStep[]).map(step => <label className="tl-setting-row" key={step}>
        <span>{STEPS[step]}</span>
        <Select value={choice.steps[step] ?? ""} onChange={e => {
          const steps = { ...choice.steps };
          if (e.target.value) steps[step] = e.target.value;
          else delete steps[step];
          save({ ...choice, steps });
        }}>
          <option value="">Same as video</option>
          {options}
        </Select>
      </label>)}
    </details>
    {failedProvider === provider && <p role="alert">Couldn't save the model on this computer.</p>}
  </div>;
}
