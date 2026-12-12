import { describe, expect, it } from "vitest";
import { Scene, type SceneObject } from "./schema";
import { compileOps } from "./ops";
import { expandTemplates } from "./templates";
import { validateScene } from "./validate";
import { endBoard } from "../stage/board";
import { applyEventsAt } from "../stage/scene";
import { describeScene } from "../stage/describe";
import { pictureFor } from "./pictures";

function build(beats: { say: string; [key: string]: unknown }[], initial?: SceneObject[]) {
  const expanded = expandTemplates({ beats }, initial);
  expect(expanded.errors).toEqual([]);
  expect(validateScene(expanded.scene)).toEqual([]);
  const scene = Scene.parse(expanded.scene);
  const timeline = compileOps(scene, beats.map(({say}) => {
    const words = say.split(/\s+/).map((word, i) => ({word, start: i * .4, end: i * .4 + .35}));
    return {words, duration: words.length * .4};
  }), 0);
  const at = (t: number) => applyEventsAt(scene, timeline, t);
  return {scene, timeline, at, describeAt: (t: number) => describeScene(scene, at(t)), board: endBoard(scene, timeline)};
}

const stat = { label: "Students", share: true, suffix: "%", value: 37 };
const nodes = [{id:"a",label:"Photos"},{id:"b",label:"Cache"},{id:"c",label:"Disk"}];
const edges = [{from:"a",to:"b"},{from:"b",to:"c"}];
const route = {say:"The photo travels through the cache to the disk.", template:"diagram", data:{nodes,edges}};

describe("illustrated explanations", () => {
  it("counts the same dots on seek and waits to reveal the complement", () => {
    const {timeline, describeAt, board} = build([
      {say:"Imagine a hundred students at school.",template:"stat",data:{...stat,at:"thirty-seven",remainderAt:"rest"}},
      {say:"Only thirty-seven of them ride bikes to class.",keep:true},
      {say:"The rest take another route.",keep:true},
    ]);
    const start = timeline.events.find(e=>e.target === "share" && e.verb === "create")!.start;
    expect(start).toBeGreaterThan(2);
    expect(describeAt(timeline.totalSec)).toContain("63% remaining");
    expect(describeAt(start - .1)).not.toContain("37%");
    const mid = describeAt(start + .2);
    const count = Number(mid.match(/(\d+) of 100/)?.[1]);
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(37);
    expect(mid).toContain(count + "%");
    expect(mid).not.toContain("remaining");
    expect(describeAt(start + 1.5)).toContain("37 of 100");
    expect(board.find(o=>o.type === "share")).toMatchObject({remainder:true});
    const next = build([{say:"See those students?",keep:true}],board);
    expect(next.describeAt(0)).toContain("63 remaining");
  });

  it.each([0,100])("renders an exact %i percent boundary", value => {
    const {board} = build([{say:"Here is our result.", template:"stat",data:{...stat,value}}]);
    expect(board.find(o=>o.type==="share")).toMatchObject({value});
  });

  it.each([{share:false},{value:-4},{value:102},{value:5.2},{suffix:"kg"},{prefix:"+"}])("does not imply part of a whole for %j", data=>{
    const {board} = build([{say:"Consider this rate of change.", template:"stat",data:{...stat,...data}}]);
    expect(board.some(o=>o.type==="share")).toBe(false);
    if ("value" in data && data.value===5.2) expect(board.find(o=>o.type==="counter")).toMatchObject({decimals:1});
  });

  it("keeps the other side of a comparison hidden until the cue", () => {
    const {scene, describeAt, timeline} = build([
      {say:"First we save it locally.", template:"versus", data:{left:{title:"Disk",at:"locally"},right:{title:"Cloud",at:"remote",points:["Off-site"]}}},
      {say:"Now consider a remote server.",keep:true}
    ]);
    expect(scene.objects.some(o=>o.type==="shape")).toBe(false);
    expect(describeAt(2.1)).toContain("Disk");
    expect(describeAt(2.1)).not.toMatch(/Cloud|Off-site/);
    expect(describeAt(timeline.totalSec)).toContain("Off-site");
  });

  it("keeps addressable stops and signals on a continued route",()=>{
    const {board} = build([route]);
    expect(board.filter(o=>o.type==="icon").map(o=>o.name)).toEqual(["photo","cache","disk"]);
    expect(board.find(o=>o.id==="e_a_b")).toMatchObject({type:"line",from:"a",to:"b"});
    const next = build([{say:"Check it again.",keep:true,actions:[{at:"Check",do:"pulse",target:"e_a_b"}]}],board);
    expect(next.at(.3).objects.get("e_a_b")?.pulse).toBeGreaterThan(0);
    expect(next.at(1).objects.get("e_a_b")?.pulse).toBeUndefined();
  });

  it("dims and restores just the skipped stop, its caption and its incoming link", () => {
    const first = build([route]);
    const next = build([{say:"Skip the last stop, then return to the original route.",keep:true,actions:[
      {at:"Skip",do:"fade",target:"c",to:.18}, {at:"return",do:"fade",target:"c",to:1}
    ]}], first.board);
    for (const id of ["c","c_caption","e_b_c"]) {
      expect(next.at(1).objects.get(id)?.opacity).toBeCloseTo(.18);
      expect(next.at(3).objects.get(id)?.opacity).toBe(1);
    }
    expect(next.at(1).objects.get("e_a_b")?.opacity).toBe(1);
  });

  it("only carries a message along a route with a matching subject",()=>{
    expect(pictureFor("memory loss")).toBeUndefined();
    const {board} = build([{...route,data:{nodes:[{id:"a",label:"Email"},...nodes.slice(1)],edges}}]);
    expect(board.filter(o=>o.type==="line").map(o=>o.payload)).toEqual(["letter","letter"]);
  });

  it("respects explicit shapes, datapaths and branching diagrams",()=>{
    for (const data of [
      {nodes:[{...nodes[0],shape:"decision"},...nodes.slice(1)],edges},
      {nodes:[{id:"a",label:"ALU"},...nodes.slice(1)],edges},
      {nodes,edges:[edges[0],{from:"a",to:"c"}]}
    ]) {
      const {scene} = build([{...route,data}]);
      expect(scene.objects.filter(o=>o.type==="arrow")).toHaveLength(2);
    }
  });
});
