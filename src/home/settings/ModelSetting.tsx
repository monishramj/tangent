import { useState } from "react";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import Icon from "@/components/Icon";
import Select from "@/components/ui/Select";
import { getModelChoice, MODELS, setModelChoice, stepModel, type VideoStep } from "@/llm/models";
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

  const label = (id: string) => MODELS[provider].find(m => m.id === id)?.label;
  const others = (Object.keys(STEPS) as VideoStep[]).flatMap(step => {
    const id = stepModel(provider, choice, step);
    return id && id !== choice.main ? [`${STEPS[step].toLowerCase()} uses ${label(id)}`] : [];
  }).join(", ");

  return <>
    <label className="tl-setting-row">
      <span>Model{others && <small>{others[0].toUpperCase() + others.slice(1)}. Change this under Advanced.</small>}</span>
      <Select aria-label="Model" value={choice.main} onChange={e => save({ ...choice, main: e.target.value })}>{options}</Select>
    </label>
    <details>
      <summary><Icon icon={ArrowDown01Icon} size={17} />Advanced</summary>
      {(Object.keys(STEPS) as VideoStep[]).map(step => <label className="tl-setting-row" key={step}>
        <span>{STEPS[step]}</span>
        <Select value={stepModel(provider, choice, step)} onChange={e => save({ ...choice, steps: { ...choice.steps, [step]: e.target.value } })}>
          <option value="">Same as video</option>
          {options}
        </Select>
      </label>)}
    </details>
    {failedProvider === provider && <p role="alert">Couldn't save the model on this computer.</p>}
  </>;
}
