import {describe, expect, it} from "vitest";
import {groupLayout, groupAnswer, fractionText} from "./partition";
import {Scene} from "./schema";
import {TEMPLATES, expandTemplates, resolveVariant} from "./templates";
import {compileOps} from "./ops";
import {applyEventsAt} from "../stage/scene";
import {describeScene} from "../stage/describe";
import {endBoard} from "../stage/board";

describe("equal groups",()=>{
  it("conserves every item and keeps all final positions clear for every allowed size",()=>{
    for (let count=2;count<=30;count++) for(let groups=2;groups<=Math.min(6,count);groups++){
      const {pieces,baseline} = groupLayout(count,groups);
      expect(pieces.length).toBe(count);
      expect(pieces.filter(p=>p.left)).toHaveLength(count%groups);
      expect(pieces.every(p=>p.left ? p.y-p.size/2 > baseline : p.y+p.size/2 < baseline)).toBe(true);
      expect(pieces.every(p=>p.x-p.size/2>0 && p.x+p.size/2<1440 && p.y-p.size/2>=150 && p.y+p.size/2<660)).toBe(true);
      expect(pieces.every((p,i)=>pieces.slice(i+1).every(q=>
        Math.max(Math.abs(p.x-q.x),Math.abs(p.y-q.y)) >= (p.size+q.size)/2 - 1e-8))).toBe(true);
    }
    expect(groupAnswer(12,4)).toBe("3 each");
    expect(groupAnswer(14,3)).toBe("4 each  ·  2 left over");
  });

  it("selects the object being shared independently of the chunk position",()=>{
    for (const index of [0,1,5]) {
      expect(resolveVariant("groups",undefined,index,{say:"Give each student two books."})).toBe("books");
      expect(resolveVariant("groups",undefined,index,{say:"Share these equally."})).toBe("counters");
      expect(resolveVariant("fraction",undefined,index,{say:"Cut the ribbon here."})).toBe("strip");
      expect(resolveVariant("groups","coins",index,{say:"Give each kid two."})).toBe("coins");
    }
  });

  it("rejects misleading or excessively dense partitions",()=>{
    expect(TEMPLATES.groups.safeParse({title:"Test",count:2,groups:3}).success).toBe(false);
    for(const [numerator,denominator,split] of [[4,3,2],[1,0,2],[1,3,1.5],[1,10,3],[-1,5,2]])
      expect(TEMPLATES.fraction.safeParse({title:"Test",numerator,denominator,split}).success).toBe(false);
    expect(fractionText({numerator:2,denominator:3,split:2},true)).toBe("4/6");
  });

  for(const [template, data, answer] of [
    ["groups",{count:14,groups:3},"4 each"],
    ["fraction",{numerator:2,denominator:3,split:2},"4/6"],
  ] as const) it(template+" reveals the result on cue and restores the final geometry on the next chunk",()=>{
    const beats = [
      {say:"Look at what we have.",template,data:{...data,title:"Try it",at:"divide",answerAt:"see"}},
      {say:"Now divide these into equal parts.",keep:true},
      {say:"We can see the result here.",keep:true}
    ];
    const scene=Scene.parse(expandTemplates({beats}).scene);
    const audio=beats.map(({say})=>{
      const words=say.split(" ").map((word,i)=>({word,start:i*.4,end:i*.4+.34}));
      return {words,duration:words.length*.4};
    });
    const timeline=compileOps(scene,audio,0);
    const state=(t:number)=>applyEventsAt(scene,timeline,t);
    const ids=timeline.events.filter(e=>e.verb==="say").map(e=>e.start);
    expect(describeScene(scene,state(timeline.totalSec))).toContain(answer);
    expect(state(ids[1]+.65).objects.get(template)?.snapP).toBeLessThan(1);
    expect(state(ids[0]+1).objects.get(template)?.snap).toBe(0);
    expect(describeScene(scene,state(ids[0]+1))).not.toContain(answer);
    const board=endBoard(scene,timeline);
    expect(board.find(o=>o.type===template)).toMatchObject({stage:1});
    const continued=Scene.parse(expandTemplates({beats:[{say:beats[0].say,keep:true}]},board).scene);
    const next=applyEventsAt(continued,compileOps(continued,[audio[0]],0),0);
    expect(next.objects.get(template)?.snap).toBe(1);
    expect(describeScene(continued,next)).toContain(answer);
  });
});
