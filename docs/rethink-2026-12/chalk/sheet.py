import sys,json
from mkfilm import art
tag=sys.argv[1];ts=json.loads(sys.argv[2]);cols=sys.argv[3] if len(sys.argv)>3 else "3"
R=lambda f:open(f).read()
open(tag+"-sheet.html","w").write(f"""<!doctype html><html><head><meta charset=utf-8><style>body{{margin:0;background:#333;color:#fff;font:12px system-ui}}#g{{display:grid;grid-template-columns:repeat({cols},1fr);gap:6px}}canvas{{width:100%;display:block}}</style></head><body><div id=g></div><script>{R('chalk-engine.js')}
const ART={json.dumps({**art('mascot.svg.txt'),**art(tag+'-art.txt')})},T={R(tag+'-timing.json')},SRC={json.dumps(R(tag+'-motion.txt'))},ts={json.dumps(ts)};
const cs=ts.map(t=>{{const d=document.createElement('div'),c=document.createElement('canvas');c.width=1000;c.height=562;d.append(t+' s',c);document.getElementById('g').append(d);return c}});
(async()=>{{const TX={json.dumps(json.load(open(tag+'-tex.json')) if __import__('os').path.exists(tag+'-tex.json') else dict())};const m=document.createElement('canvas');m.width=1000;m.height=562;const t0=performance.now(),f=mountFilm(m,parseFilm(SRC),ART,T,TX);await f.ready;console.log('bakes',f.bakes,'ms',Math.round(performance.now()-t0));console.log('PROBLEMS '+JSON.stringify(f.problems));console.log('AUDIT '+JSON.stringify(f.audit(),null,0));
ts.forEach((t,i)=>{{f.draw(t);cs[i].getContext('2d').drawImage(m,0,0)}});const t1=performance.now();for(let i=0;i<200;i++)f.draw(i*.28);m.getContext('2d').getImageData(0,0,1,1);console.log('ms per frame',((performance.now()-t1)/200).toFixed(2))}})()</script></body></html>""")
