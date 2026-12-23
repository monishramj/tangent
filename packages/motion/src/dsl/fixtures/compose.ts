// A hand-written composed beat (what the model is asked to produce): the sample mean jitters around the true mean, less
// and less as the sample grows. Used by the compose tests and the showcase (?showcase=compose).
export const COMPOSE_EXAMPLE = {
  say: "As the sample grows, the sample mean wobbles less and less around the true mean.",
  template: "callout", variant: "underline", data: { text: "Bigger samples, steadier means" },
  compose: {
    objects: [
      { id: "title", type: "text", text: "Bigger samples, steadier means", x: .5, y: .13, size: .06, weight: "bold" },
      { id: "axis", type: "line", from: [.12, .62], to: [.88, .62], weight: "hair" },
      { id: "mu", type: "line", from: [.5, .36], to: [.5, .7], weight: "bold", accent: true },
      { id: "mu_t", type: "text", text: "true mean", x: .5, y: .78, size: .04 },
      { id: "xbar", type: "shape", shape: "pill", label: "sample mean", x: .24, y: .48, width: .17, height: .08 },
      { id: "n", type: "counter", from: 5, to: 500, prefix: "n = ", x: .82, y: .3, size: .07 },
    ],
    actions: [
      { at: "@0", do: "create", target: "title", style: "type" },
      { at: "sample grows", do: "create", target: "axis", style: "draw" },
      { at: "sample grows", do: "create", target: "n", duration: 3 },
      { at: "sample mean", do: "create", target: "xbar", style: "pop" },
      { at: "wobbles", do: "move", target: "xbar", to: [.74, .48], duration: .4 },
      { at: "@0.55", do: "move", target: "xbar", to: [.34, .48], duration: .35 },
      { at: "@0.65", do: "move", target: "xbar", to: [.6, .48], duration: .3 },
      { at: "around", do: "move", target: "xbar", to: [.53, .48], duration: .3 },
      { at: "true mean", do: "create", target: "mu", style: "draw" },
      { at: "true mean", do: "create", target: "mu_t", style: "type" },
    ],
  },
};
