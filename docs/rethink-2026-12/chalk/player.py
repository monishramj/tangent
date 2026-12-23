import json,base64,sys
from mkfilm import art
tag,end,poster=sys.argv[1],float(sys.argv[2]),float(sys.argv[3]);R=lambda f:open(f).read()
J=lambda x:json.dumps(x).replace("</","<\\/")
open(tag+"-player.html","w").write("""<!doctype html><html lang=en><head><meta charset=utf-8><meta name=viewport content="width=device-width"><title>Tangent film</title><style>
.film{position:relative;border-radius:var(--radius);overflow:hidden;background:#0F1011;aspect-ratio:16/9;cursor:pointer}.film canvas{display:block;width:100%;height:100%}
.big{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none;background:#0F101180}.big i{width:76px;height:76px;border-radius:50%;background:#F5F5F4;display:grid;place-items:center}.big i:after{content:"";border:solid transparent;border-width:14px 0 14px 24px;border-left-color:#0F1011;margin-left:6px}
.cap{min-height:44px;margin:10px auto 0;text-align:center;font-size:14px;line-height:1.5;color:var(--muted-foreground);max-width:62ch}.cap b{color:var(--foreground);font-weight:500}
.ctl{display:flex;gap:12px;align-items:center;margin:8px 0 4px}.ctl button{border:0;border-radius:8px;padding:8px 16px;font:600 13.5px var(--font-sans);background:var(--primary);color:var(--primary-foreground);cursor:pointer;min-width:84px}.ctl input{flex:1;min-width:0;accent-color:var(--primary)}.ctl span{font-size:12.5px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
</style></head><body><div class=film id=film><canvas id=cv role=img aria-label="Animated explainer, narrated; the words are shown below"></canvas><div class=big id=big><i></i></div></div><div class=cap id=cap></div>
<div class=ctl><button id=pl>Play</button><input id=sk type=range min=0 step=.05 value=0 aria-label=Seek><span id=tm></span></div><script>"""
+R("chalk-engine.js").replace("</script","<\\/script")+f"\nconst ART={J({**art('mascot.svg.txt'),**art(tag+'-art.txt')})},T={R(tag+'-timing.json')},SRC={J(R(tag+'-motion.txt'))},TX={R(tag+'-tex.json') if __import__('os').path.exists(tag+'-tex.json') else '{}'},END={end},POSTER={poster},AU='{base64.b64encode(open(tag+'.m4a','rb').read()).decode()}';"+"""
const $=i=>document.getElementById(i),cv=$('cv');cv.width=Math.min(1424,Math.round((cv.clientWidth||712)*Math.min(2,devicePixelRatio||1)));cv.height=Math.round(cv.width*9/16);
const f=mountFilm(cv,parseFilm(SRC),ART,T,TX),au=new Audio('data:audio/mp4;base64,'+AU);let raf=0,last=0,fresh=true,ck='';$('sk').max=END;
const fm=x=>Math.floor(x/60)+':'+String(Math.floor(x%60)).padStart(2,'0');
function show(t,label=t){f.draw(t);$('sk').value=label;$('tm').textContent=fm(label)+' / '+fm(END);let b=0,k=0;T.t.forEach((w,i)=>{if(w[0]<=label)b=i});T.t[b].forEach((x,i)=>{if(x<=label)k=i});const key=b+'-'+k;if(key!==ck){ck=key;const c=$('cap');c.textContent='';T.says[b].split(/\\s+/).forEach((w,i)=>{const e=document.createElement(i<=k?'b':'span');e.textContent=w+' ';c.append(e)})}}
// 30 pictures a second is plenty and halves the work
function loop(now){if(au.paused)return;raf=requestAnimationFrame(loop);if(now-last<30)return;last=now;show(Math.min(au.currentTime,END))}
au.onplay=()=>{fresh=false;$('pl').textContent='Pause';$('big').style.display='none';cancelAnimationFrame(raf);raf=requestAnimationFrame(loop)};au.onpause=au.onended=()=>{$('pl').textContent='Play';$('big').style.display=''};
const toggle=()=>au.paused?au.play():au.pause();$('pl').onclick=toggle;$('film').onclick=toggle;$('sk').oninput=e=>{fresh=false;au.currentTime=+e.target.value;show(+e.target.value)};
$('pl').disabled=true;f.ready.then(()=>{$('pl').disabled=false;show(POSTER,0);console.log('problems',JSON.stringify(f.problems))});
</script></body></html>""")
