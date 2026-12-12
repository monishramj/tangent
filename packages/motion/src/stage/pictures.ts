import { Container, Graphics } from "pixi.js";
import type { Picture } from "../dsl/pictures";
import { PAPER } from "./paper";
import { ease, clamp01 } from "./motion";
import type { ObjState } from "./scene";

// Local 160-unit cutouts. Only the loose piece moves. Geometry is shared
// across draws, including backward seeks and pausing under a tutor annotation.
export function buildPicture(kind: Picture, fraction: number) {
  const node = new Container(), base = new Graphics(), piece = new Graphics();
  node.addChild(base, piece);
  const { white, ink, muted, shade, accent } = PAPER;
  const edge = { color: ink, width: 4, cap: "round", join: "round" } as const;
  const plate = (x: number, y: number, w: number, h: number, r = 7, color: string = white) =>
    base.roundRect(x, y, w, h, r).fill(color).stroke(edge);
  let dx = 0, dy = 0, angle = 0;
  switch (kind) {
    case "photo":
      base.poly([-73,-47,44,-70,67,44,-50,68]).fill(shade).stroke(edge);
      piece.poly([-54,-68,70,-52,54,72,-70,56]).fill(white).stroke(edge);
      piece.poly([-43,-54,57,-41,46,40,-54,27]).fill(ink);
      piece.circle(29,-20,11).fill(accent);
      piece.poly([-54,27,-21,-20,1,12,17,1,46,40]).fill(muted);
      angle = -.28; dy = -30; break;
    case "cache":
      for (let i = -2; i <= 2; i++) {
        const t = i * 22;
        base.moveTo(t,-72).lineTo(t,72).moveTo(-72,t).lineTo(72,t);
      }
      base.stroke({ ...edge, width: 9, color: muted });
      plate(-57,-57,114,114,9,white);
      plate(-39,-39,78,78,5,ink);
      piece.roundRect(-30,-30,60,60,4).fill(accent);
      piece.circle(-17,-17,5).fill(ink);
      dy = -45; break;
    case "disk":
      plate(-56,-66,118,142,12,shade);
      plate(-62,-73,118,141,12);
      base.circle(-3,-14,47).fill(ink).circle(-3,-14,37).stroke({color:shade,width:3});
      base.circle(-3,-14,13).fill(white).circle(-3,-14,7).fill(shade);
      piece.pivot.set(32,43);
      piece.poly([22,50,42,36,21,-22,12,-24]).fill(accent).stroke(edge);
      piece.circle(32,43,13).fill(muted).stroke(edge);
      angle = -.7; break;
    case "computer":
      plate(-65,-56,130,95,8);
      plate(-54,-45,108,72,3,ink);
      base.poly([-65,39,65,39,78,54,73,61,-73,61,-78,54]).fill(muted).stroke(edge);
      piece.moveTo(-32,-23).lineTo(-17,-9).lineTo(-32,4).moveTo(-7,5).lineTo(19,5).stroke({...edge,width:7,color:accent});
      dx = -14; break;
    case "server":
      for (let i = -1; i <= 1; i++) {
        plate(-66,i*46-20,132,40,6,i === 0 ? white : muted);
        for (let x=-48; x<=0; x+=10) base.moveTo(x,i*46-7).lineTo(x,i*46+7);
        base.stroke(edge);
        piece.circle(44,i*46,8).fill(accent).stroke(edge);
      }
      dx = -18; break;
    case "clock":
      base.circle(0,0,72).fill(muted).circle(0,0,65).fill(white).stroke(edge);
      for (let i=0;i<12;i++) {
        const a = i*Math.PI/6;
        base.moveTo(49*Math.cos(a),49*Math.sin(a)).lineTo(55*Math.cos(a),55*Math.sin(a));
      }
      base.stroke(edge).moveTo(0,0).lineTo(-23,-21).stroke({...edge,width:8});
      piece.moveTo(0,0).lineTo(36,-20).stroke({...edge,width:9,color:accent}).circle(0,0,7).fill(ink);
      angle = -Math.PI*1.1; break;
    case "letter":
      plate(-72,-40,144,97,8,muted);
      base.poly([-70,52,0,-10,70,52]).fill(white).stroke(edge);
      piece.poly([-72,-41,0,14,72,-41]).fill(accent).stroke(edge);
      dy = -36; break;
    case "cloud":
      base.moveTo(-46,39).bezierCurveTo(-89,39,-87,-22,-49,-22)
        .bezierCurveTo(-38,-76,36,-73,42,-17).bezierCurveTo(87,-20,89,39,51,39).closePath().fill(white).stroke(edge);
      piece.poly([-25,3,0,-22,25,3,11,3,11,59,-11,59,-11,3]).fill(accent).stroke(edge);
      dy = 35; break;
    case "book":
      plate(-58,-61,119,134,8,muted);
      plate(-51,-54,108,115,5);
      piece.roundRect(-59,-71,116,125,6).fill(accent).stroke(edge);
      piece.moveTo(-40,-69).lineTo(-40,51).moveTo(-22,-40).lineTo(37,-40).moveTo(-22,-23).lineTo(20,-23).stroke(edge);
      dx = -32; angle = -.19; break;
    case "file":
      base.poly([-53,-72,21,-72,54,-40,54,72,-53,72]).fill(white).stroke(edge);
      base.poly([21,-72,21,-40,54,-40]).fill(muted).stroke(edge);
      for(let y=-21;y<45;y+=20) base.moveTo(-34,y).lineTo(y>30 ? 4 : 33,y);
      base.stroke(edge);
      piece.roundRect(-40,-10,82,17,3).fill({color:accent,alpha:.79});
      dy = -33; break;
  }
  return { node, draw(s: ObjState, _w: number, h: number) {
    const size = h * fraction, p = clamp01(s.reveal ?? 1);
    const settle = 1 - ease((p - .15) / .85, "outExpo");
    base.scale.set(size / 160);
    piece.scale.set(size / 160);
    piece.position.set((piece.pivot.x + dx * settle) * size / 160, (piece.pivot.y + dy * settle) * size / 160);
    piece.rotation = angle * settle;
    piece.alpha = clamp01((p - .15) * 4);
    return [size / 2, size / 2] as [number, number];
  } };
}
