// Dev showcase samples use the shared fixtures, with lesson-specific timing where needed.
import { SAMPLE_SAY, TEMPLATE_SAMPLES } from "@motion/dsl/fixtures/samples";
export const SAMPLES = Object.fromEntries(Object.entries(TEMPLATE_SAMPLES).map(([k, data]) => [k, { say: SAMPLE_SAY, data }])) as Record<string, { say: string; data: unknown }>;
SAMPLES.averages.say = "Five orders came in. The middle one took fourteen minutes. The average was fourteen too. Now the last one takes twenty minutes longer. Spread that across five orders, and the mean goes up by four.";
