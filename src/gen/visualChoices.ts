import type { TemplateName } from "@motion/dsl/templates";

// Rank optional drawings locally. Never copy a matched source fragment into
// the instructions or require a particular drawing because of a keyword.
// Keep this data independent of the renderer so scripting stays lightweight.
const choices = {
  level: [/\b(?:water (?:tank|level)|reservoir|batter(?:y|ies)|charging|drains?|lit(?:er|re)s?)\b/gi, "{title,capacity,unit,values:2-5,at:[cue per change]} water|battery. Only known capacity and actual readings"],
  groups: [/\b(?:divide[ds]? equally|shared? equally|groups? of|equal groups|remainder|left over|split evenly|integer division|distributed evenly)\b/gi, "{title,count:2-30,groups:2-6,at?,answerAt?} deal whole items equally. Optional variant coins|people|tickets|books"],
  fraction: [/\b(?:fractions?|numerator|denominator|halves|thirds|quarters|equal pieces|equal parts)\b/gi, "{title,numerator,denominator:2-16,split?,at?,answerAt?} wheel|strip. Up to one whole, split=parts per slice, max 24 total"],
  timeline: [/\b(?:1[5-9]\d\d|20\d\d|timeline|chronolog\w+|decades?|centuries|historical)\b/gi, "{events:[{date,text,at?}] 2-6} dated changes"],
  numberline: [/\b(?:intervals?|inequalit(?:y|ies)|endpoints?|number line|upper bound|lower bound)\b|[≤≥]/gi, "{min,max,intervals:[{from,to,openFrom?,openTo?,at?}]} bounds"],
  venn: [/\b(?:overlap\w*|intersections?|mutually exclusive|union of|in common|venn)\b/gi, "{sets:[{label,items}] 2-3,both:[shared items]} overlap"],
  matrix: [/\b(?:matri(?:x|ces)|matrix.vector|linear transformation)\b/gi, "{rows:[[numbers]],vector?} variant multiply for a matrix times a vector"],
  distribution: [/\b(?:normal distribution|normally distributed|gaussian|binomial|uniform distribution|bell curve)\b/gi, "{kind:normal|uniform|binomial,mean?,sd?,min?,max?,n?,p?,a?,b?} probability from a to b"],
  pictograph: [/\b(?:\d+ (?:out of|of|in) \d+|out of every|per hundred|one in (?:ten|five|four|three))\b/gi, "{n,k,icon?,label} light k of n objects, n<=100"],
  gauge: [/\b(?:capacity|utili[sz]ation|battery|occupancy|thresholds?|pressure gauge|cpu load)\b/gi, "{label,min,max,value,unit?} reading on a known scale"],
  race: [/\b(?:latenc(?:y|ies)|runtimes?|asymptotic|time complexity|big[- ]o|execution time|speedup)\b/gi, "{unit?,runners:[{label,time,at?}] 2-4} compare positive durations in one unit"],
  scale: [/\b(?:weighs?|heavier|lighter than|counterweight|weighing|balance scale|masses)\b/gi, "{left:{label,weight,at?},right:{...}} compare actual nonnegative weights"],
  chat: [/\b(?:handshake|request(?:s)? and response|request.response|acknowledg\w*|client.server|replies|sends? back|dialogue)\b/gi, "{left:{name},right:{name},messages:[{from:left|right,text,at?}] 2-6} exchange"],
  dominoes: [/\b(?:chain reaction|cascad\w*|triggers?|in turn|knock.on|domino|leads? to|as a result|causes?)\b/gi, "{items:[{text,at?}] 3-6} each event causes the next"],
  iceberg: [/\b(?:hidden|under the hood|behind the scenes|abstraction|beneath|underlying layers?|invisible)\b/gi, "{top:{text},below:[{text,at?}] 1-4} reveal hidden layers"],
  stamp: [/\b(?:misconceptions?|myths?|incorrect(?:ly)?|common mistake|contrary to|false claim)\b/gi, "{claim,verdict:myth|false,correction,at?} refute an explicit misconception"],
  flipcard: [/\b(?:predict|quiz|what (?:will|would|happens|if)|which (?:one|of)|check your understanding)\b/gi, "{front,back,at} flip on the spoken answer"],
  analogy: [/\b(?:analog(?:y|ous|ies)|metaphor|similar to|works? like|just like|think of|much like)\b/gi, "{left:{label,icon?},right:{...},relation} variant bridge for an analogy"],
  checklist: [/\b(?:requirements?|prerequisites?|criteria|must satisfy|conditions?|necessary and sufficient)\b/gi, "{items:[{text,done,at?}] 2-6} test conditions"],
  procon: [/\b(?:trade.offs?|pros and cons|benefits?|advantages?|drawbacks?|disadvantages?)\b/gi, "{title,pros:[...],cons:[...]} tradeoffs for one choice"],
  steps: [/\b(?:procedure|instructions for|recipe|step \d+|step.by.step|firstly|finally)\b/gi, "{steps:[{text,sub?,at?}] 2-5} variant ladder for ordered actions"],
  definition: [/\b(?:defined as|refers? to|definition|is called|is known as|denotes?)\b/gi, "{term,meaning,example?} variant dictionary for a new term"],
  quote: [/\b(?:wrote|famously said|quotation|in the words of)\b/gi, "{text,by?} short verbatim source line"],
  stack: [/\b(?:stacks?|lifo|last.in.first.out|push and pop)\b/gi, "{values,ops:[{op:push|pop|peek,args,at?}]} last in first out, books variant for books"],
  queue: [/\b(?:queues?|fifo|first.in.first.out|enqueue|dequeue|waiting line|line of customers)\b/gi, "{values,ops:[{op:enqueue|dequeue|peek,args,at?}]} first in first out, people variant for customers"],
  linkedlist: [/\b(?:linked lists?|next pointer|tail pointer)\b/gi, "{values,ops:[{op:insert|delete|traverse|find,args,at?}]} linked nodes"],
  graph: [/\b(?:bfs|dfs|breadth.first|depth.first|graph traversal|vertices|adjacency list)\b/gi, "{nodes:[{id}],edges:[[id,id]],ops:[{op:bfs|dfs,args:[startId],at?}]} traverse"],
  tree: [/\b(?:binary (?:search )?trees?|bst|avl|tree traversal|root node|child nodes?)\b/gi, "{kind:bst,init:[level order numbers]} binary search tree only"],
  encoding: [/\b(?:bit fields?|opcodes?|instruction format|binary encoding|immediate field)\b/gi, "{word,fields:[{name,bits,value?}]} field widths must sum to word size"],
  pipeline: [/\b(?:instruction pipeline|pipelining|pipeline hazards?|fetch stage|data hazard|cpu pipeline)\b/gi, "{instructions:[...] 2-5,stages?} CPU instructions through stages"],
  table: [/\b(?:columns?|tabular|rows and columns|truth table|lookup table)\b/gi, "{headers,rows:[[...]]} exact tabular values"],
  math: [/\b(?:derivation|derive|proof|induction|substitut\w*|factoriz\w*)\b/gi, "{steps:[latex] 1-4} variant derive for symbolic work"],
} satisfies Partial<Record<TemplateName, [RegExp, string]>>;

export type Choice = keyof typeof choices;
export const MENU_LIMIT = 480;

export function visualChoices(source: string, recent: readonly string[] = []): string {
  const ranked = (Object.keys(choices) as Choice[]).flatMap(name => {
    const [pattern, guide] = choices[name];
    // Bound the effect of repetition in long chapters. A relevant option
    // stays available even when it was used in the opening.
    let hits = 0, first = 0;
    for (const match of source.matchAll(pattern)) {
      if (!hits) first = match.index ?? 0;
      if (++hits === 3) break;
    }
    return hits ? [{ first, score: hits - Number(recent.includes(name)), line: "- " + name + " " + guide }] : [];
  });
  if (!ranked.length) return "";
  ranked.sort((a,b) => b.score - a.score || a.first - b.first);
  let menu = "\nPrefer a fitting action from these options when the source supports it.";
  for (const { line } of ranked.slice(0, 4)) {
    if (menu.length + 1 + line.length <= MENU_LIMIT) menu += "\n" + line;
  }
  return menu;
}
