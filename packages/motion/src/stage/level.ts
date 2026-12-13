import { Container, Graphics, Text } from "pixi.js";
import { levelAt } from "../dsl/level";
import type { SceneObject } from "../dsl/schema";
import type { ObjState } from "./scene";
import { FONT, PAPER } from "./paper";
import { fitText, type ChartPoint } from "./visuals";
import { ease } from "./motion";

export function buildLevel(o: Extract<SceneObject,{type:"level"}>) {
  const node = new Container(), frame = new Graphics(), fill = new Graphics();
  const ticks = new Graphics(), marker = new Graphics();
  const battery = o.kind === "battery";
  const { white, ink, accent, muted } = PAPER;
  const amount = new Text({ style: { fontFamily: FONT, fontWeight:"bold", fill:accent } });
  const prior = new Text({ style: { fontFamily: FONT, fill:muted } });
  const limit = new Text({ style: { fontFamily: FONT, fill:white } });
  const height = 430, width = battery ? 260 : 346;
  for (const t of [amount, prior, limit]) t.anchor.set(.5);
  node.addChild(frame, fill, ticks, marker, amount, prior, limit);
  const x = 315, y = 210;
  if (battery) {
    frame.roundRect(x-55,-266,110,36,12).fill(muted);
    frame.roundRect(x-width/2-18,-y-28,width+36,height+36,31).fill(white);
    frame.roundRect(x-width/2-8,-y-18,width+16,height+16,21).fill(ink);
  } else {
    const a = x-width/2-11, b = x+width/2+11;
    frame.moveTo(a-22,-245).lineTo(a,-219).lineTo(a,y+10).lineTo(b,y+10).lineTo(b,-219)
      .lineTo(b+22,-245).stroke({width:10,color:white,join:"round",cap:"round"});
  }
  fill.rect(-width/2,-height,width,height).fill(accent);
  fill.position.set(x,y);
  const divisions = battery ? 5 : 10;
  for (let i=1;i<divisions;i++) {
    const ty = y-i*height/divisions;
    const length = battery ? width : i===5 ? 60 : 31;
    ticks.rect(x-width/2,ty-3,length,6).fill({color:battery?ink:white,alpha:.95});
  }
  marker.moveTo(-47,0).lineTo(-9,0).stroke({color:accent,width:6,cap:"round"});
  marker.poly([-16,-11,0,0,-16,11]).fill(accent);
  marker.x = x-width/2-32;
  amount.position.set(-290,22);
  prior.position.set(-290,162);
  limit.position.set(x,292);
  fitText(limit,"Capacity " + levelAt(o,0).capacity,470,57,42);
  let last = -1;
  return {node, draw(s:ObjState,w:number,h:number,point:ChartPoint) {
    node.scale.set(s.scale*w/1440,s.scale*h/810);
    const i = Number(s.snap ?? 0), p = s.snapP ?? 1;
    const current = levelAt(o,i,p);
    const entrance = ease(s.reveal ?? 1,"outExpo");
    fill.scale.y = current.fill * entrance;
    marker.y = y-height*fill.scale.y;
    if (last !== i) {
      fitText(amount,current.label,555,161,147);
      prior.visible = !!current.previous;
      if (current.previous) fitText(prior,"Previously " + current.previous,530,59,46);
      last = i;
    }
    amount.alpha = i ? p : entrance;
    prior.alpha = p;
    point(o.id+".slot[0]",node.x+x*node.scale.x,node.y+marker.y*node.scale.y,18*node.scale.y,
      width/2*node.scale.x,10*node.scale.y);
    point(o.id+".slot[1]",node.x+x*node.scale.x,node.y+limit.y*node.scale.y,30*node.scale.y,
      limit.width/2*node.scale.x,limit.height/2*node.scale.y);
    return [w*.425,h*.41] as [number,number];
  }};
}
