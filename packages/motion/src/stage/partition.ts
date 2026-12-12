import { Container, Graphics } from "pixi.js";
import type { SceneObject } from "../dsl/schema";
import { groupLayout } from "../dsl/partition";
import { ease, staggerProgress } from "./motion";
import { PAPER } from "./paper";
import type { ObjState } from "./scene";
import type { ChartPoint } from "./visuals";

const { white, accent, ink, muted } = PAPER;
const edge = {color:ink,width:4,cap:"round",join:"round"} as const;
type Groups = Extract<SceneObject,{type:"groups"}>;

function token(kind: Groups["motif"]) {
  const g = new Graphics();
  if (kind === "counters") {
    g.circle(0,0,40).fill(white).stroke(edge);
  } else if (kind === "people") {
    g.roundRect(-36,-1,72,40,15).fill(white).stroke(edge);
    g.circle(0,-19,22).fill(white).stroke(edge);
  } else if (kind === "tickets") {
    g.roundRect(-45,-29,90,58,6).fill(white).stroke(edge);
    for (const x of [-45,45]) g.circle(x,0,7).fill(ink);
    for (let y=-22;y<26;y+=12) g.moveTo(18,y).lineTo(18,y+5);
    g.moveTo(-21,-6).lineTo(4,-6).moveTo(-21,7).lineTo(-5,7).stroke(edge);
  } else if (kind === "books") {
    g.roundRect(-31,-38,63,81,6).fill(muted).stroke(edge);
    g.roundRect(-35,-43,63,80,5).fill(white).stroke(edge);
    g.moveTo(-19,-42).lineTo(-19,36).moveTo(-8,-24).lineTo(15,-24).stroke(edge);
  } else {
    g.circle(0,4,42).fill(muted).stroke(edge);
    g.circle(0,-2,42).fill(white).stroke(edge);
    g.circle(0,-2,32).stroke({...edge,width:2.8});
    g.poly([0,-23,6,-8,22,-2,6,4,0,19,-6,4,-22,-2,-6,-8]).fill(ink);
  }
  return g;
}

export function buildGroups(o: Groups) {
  const node = new Container(), field = new Container();
  node.addChild(field);
  field.position.set(-720,-405);
  const layout = groupLayout(o.count,o.groups);
  const lines = Array.from({length:o.groups}, (_,i) => {
    const w = layout.width * .4;
    const line = new Graphics().moveTo(-w,-15).lineTo(-w,0).lineTo(w,0).lineTo(w,-15)
      .stroke({...edge,width:5,color:accent});
    line.position.set(layout.center(i),layout.baseline);
    return field.addChild(line);
  });
  const items = layout.pieces.map(() => field.addChild(token(o.motif)));
  return {node, draw(s:ObjState,w:number,h:number,point:ChartPoint) {
    const progress = s.snap === 1 ? s.snapP ?? 1 : 0;
    node.scale.set(s.scale*w/1440,s.scale*h/810);
    for (const line of lines) line.scale.x = ease(progress,"outExpo");
    for (const [i,item] of items.entries()) {
      const p = layout.pieces[i];
      const appear = ease(staggerProgress(s.reveal ?? 1,i,o.count,.035),"outExpo");
      const k = ease(staggerProgress(progress,i,o.count,.035),"outExpo");
      const size = layout.pitch + (p.size-layout.pitch)*k;
      item.position.set(p.startX + (p.x-p.startX)*k, p.startY + (p.y-p.startY)*k - 79*Math.sin(Math.PI*k));
      item.alpha = appear;
      item.scale.set(size/110*(.65+.35*appear));
      item.rotation = (i%2 ? 1 : -1)*.16*Math.sin(Math.PI*k);
      item.tint = p.left && k > .85 ? accent : white;
      if (appear > .05) point(o.id+".slot["+i+"]",node.x+(item.x-720)*node.scale.x,node.y+(item.y-405)*node.scale.y,size*.43*node.scale.y);
    }
    return [w*.45,h*.3] as [number,number];
  }};
}

export function buildFraction(o: Extract<SceneObject,{type:"fraction"}>) {
  const node = new Container();
  const strip = o.kind === "strip", n = o.denominator;
  // Draw each equal part once. New cuts divide existing pieces in place.
  const parts = Array.from({length:n}, (_,i) => {
    const piece = new Container(), face = new Graphics(), cuts = new Graphics();
    const a = 2*Math.PI/n, x = 660/n;
    const color = i < o.numerator ? accent : white;
    if (strip) {
      face.rect(-x/2,-107,x,214).fill(color).stroke(edge);
      piece.x = (i-(n-1)/2)*x;
    } else {
      face.moveTo(0,0).arc(0,0,245,-a/2,a/2).closePath().fill(color).stroke(edge);
      piece.rotation = (i+.5)*a - Math.PI/2;
    }
    const split = o.split ?? 1;
    for (let j=1;j<split;j++) {
      const t = j/split-.5;
      if (strip) cuts.moveTo(x*t,-106).lineTo(x*t,106);
      else cuts.moveTo(0,0).lineTo(244*Math.cos(a*t),244*Math.sin(a*t));
    }
    if (split>1) cuts.stroke(edge);
    piece.addChild(face,cuts);
    node.addChild(piece);
    return {piece,cuts};
  });
  return {node, draw(s:ObjState,w:number,h:number,point:ChartPoint) {
    node.scale.set(s.scale*w/1440,s.scale*h/810);
    const split = s.snap === 1 ? s.snapP ?? 1 : 0;
    parts.forEach(({piece,cuts},i) => {
      const k = ease(staggerProgress(s.reveal ?? 1,i,n,.055),"outExpo");
      piece.alpha = k;
      if (strip) piece.y = 65*(1-k);
      else piece.position.set(55*(1-k)*Math.cos(piece.rotation),55*(1-k)*Math.sin(piece.rotation));
      cuts.alpha = ease(staggerProgress(split,i,n,.035),"outExpo");
      // Tutor targets track the visible pieces, even after a second cut.
      const perPiece = split === 1 ? o.split ?? 1 : 1;
      const total = n * perPiece;
      if (k > .05) for (let j = 0; j < perPiece; j++) {
        const index = i * perPiece + j;
        const angle = (index+.5)*Math.PI*2/total - Math.PI/2;
        const x = strip ? ((index+.5)/total-.5)*660 : piece.x + 155*Math.cos(angle);
        const y = strip ? piece.y : piece.y + 155*Math.sin(angle);
        point(o.id+".slot["+index+"]",node.x+x*node.scale.x,node.y+y*node.scale.y,
          Math.min(60,strip?300/total:380/total)*node.scale.y);
      }
    });
    return [(strip ? 330 : 245)*node.scale.x,(strip ? 107 : 245)*node.scale.y] as [number,number];
  }};
}
