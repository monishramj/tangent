// Dev showcase samples use the shared fixtures, with lesson-specific timing where needed.
import { SAMPLE_SAY, TEMPLATE_SAMPLES } from "@motion/dsl/fixtures/samples";
export const SAMPLES = Object.fromEntries(Object.entries(TEMPLATE_SAMPLES).map(([k, data]) => [k, { say: SAMPLE_SAY, data }])) as Record<string, { say: string; data: unknown }>;
SAMPLES.averages.say = "Five orders came in. The middle one took fourteen minutes. The average was fourteen too. Now the last one takes twenty minutes longer. Spread that across five orders, and the mean goes up by four.";
SAMPLES.chart = {
  say: "At dawn the air is four degrees below freezing. By nine it's warmer, but still below zero. At noon it's above freezing. The warmest reading comes in midafternoon. By evening it's down to one degree.",
  data: { title: "Air temperature (°C)", labels: ["6 am", "9 am", "Noon", "3 pm", "6 pm"], values: [-4, -1, 3, 6, 1], at: ["dawn", "warmer", "noon", "midafternoon", "evening"] },
};
