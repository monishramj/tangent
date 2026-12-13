import { it, expect } from "vitest";
import { expandTemplates, resolveVariant, TEMPLATES } from "./templates";
import { levelAt } from "./level";
import { Scene } from "./schema";
import { compileOps } from "./ops";
import { applyEventsAt } from "../stage/scene";
import { describeScene } from "../stage/describe";
import { endBoard } from "../stage/board";

const tank = {title:"Tank",capacity:10,values:[3,7,0],unit:"L",at:["fill","empty"]};
it("requires a capacity and one cue for each supported change",()=>{
  for (const bad of [{unit:"%"},{values:[3,10,11]},{values:[0,-1,3]},{values:[3,3,3]},{at:["fill"]}]) {
    expect(TEMPLATES.level.safeParse({...tank,...bad}).success).toBe(false);
  }
  expect(levelAt(tank,1,.5)).toMatchObject({fill:.5,label:"7 L",previous:"3 L"});
  expect(levelAt(tank,2).fill).toBe(0);
});

it("keeps measurements on their spoken cues across seeks and saves the last reading",()=>{
  const beats = [{say:"Look at the water.",template:"level",data:tank},
    {say:"Now fill it up.",keep:true},{say:"Then empty the tank.",keep:true}];
  const scene = Scene.parse(expandTemplates({beats}).scene);
  const timeline = compileOps(scene,beats.map(({say})=>({duration:2,words:say.split(" ").map((word,i)=>({word,start:i*.4,end:i*.4+.3}))})),0);
  const at = (t:number)=>describeScene(scene,applyEventsAt(scene,timeline,t));
  expect(at(4)).toContain("7 L");
  expect(at(1)).not.toContain("7 L");
  expect(at(5.8)).toContain("from 7 L, 0 L");
  expect(endBoard(scene,timeline).find(o=>o.id==="level")).toMatchObject({stage:2});
});

it("uses subject and explicit choices instead of the sentence number",()=>{
  for (const i of [0,1,3,8]) {
    expect(resolveVariant("level",undefined,i,{say:"Phone battery"})).toBe("battery");
    expect(resolveVariant("queue",undefined,i,{say:"Customers waiting"})).toBe("people");
    expect(resolveVariant("queue",undefined,i,{say:"A request queue"})).toBe("plain");
    expect(resolveVariant("stack",undefined,i,{say:"Stack of books"})).toBe("books");
    expect(resolveVariant("stack","log",i,{say:"Stack of books"})).toBe("log");
    expect(resolveVariant("diagram",undefined,i)).toBe("flow-h");
  }
});
