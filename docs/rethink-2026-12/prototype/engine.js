// Prototype board engine: flexbox lays out, WAAPI animates, one clock (audio.currentTime) drives everything.
function parseBoard(src){
  src=src.replace(/```\w*/g,'');const [L,St='']=src.split(/^\s*STEPS\b.*$/mi);const lay=L.replace(/^[\s\S]*?LAYOUT.*\n/i,'');
  const root={k:'col',kids:[]},stack=[[-1,root]],ids={};
  for(const ln of lay.split('\n')){if(!ln.trim())continue;const d=ln.search(/\S/),m=/^(\w+)(?:\s+([\w-]+))?(?:\s+(\d+))?(?:\s+"([^"]*)")?/.exec(ln.trim());if(!m)continue;
    const n={k:m[1],id:m[2],n:+m[3]||0,t:m[4]||'',kids:[]};while(stack[stack.length-1][0]>=d)stack.pop();stack[stack.length-1][1].kids.push(n);if(n.k==='row'||n.k==='col')stack.push([d,n]);if(n.id&&n.k!=='row'&&n.k!=='col')ids[n.id]=n}
  const steps=[];for(const ln of St.split('\n')){const m=/^\s*(\d+)\.?\s+"([^"]+)"\s+(\w+)\s+(.*)$/.exec(ln);if(m)steps.push({b:+m[1]-1,cue:m[2],v:m[3],a:m[4].trim(),ln:ln.trim()})}
  return{root,ids,steps}}
const nz=w=>w.toLowerCase().replace(/[^a-z0-9]/g,'');
function findCue(says,s){const w=(says[s.b]||'').split(/\s+/).map(nz),c=s.cue.split(/\s+/).map(nz).filter(Boolean);for(let i=0;i+c.length<=w.length;i++)if(c.every((x,j)=>w[i+j]===x))return i;return-1}
function check(p,says){const e=[];for(const s of p.steps){if(findCue(says,s)<0)e.push(`cue not spoken: ${s.ln}`);for(const r of s.a.replace(/"[^"]*"/g,'').match(/[A-Za-z][\w-]*(\.\d+)?/g)||[]){const [id,i]=r.split('.');if(['good','bad','off'].includes(r))continue;const n=p.ids[id];if(!n)e.push(`unknown ${r}: ${s.ln}`);else if(i!==undefined&&+i>=(n.k==='cells'?n.n:n.t.split(/\s+/).length))e.push(`out of range ${r}: ${s.ln}`)}}says.forEach((_,b)=>{if(!p.steps.some(s=>s.b===b))e.push(`beat ${b+1} has no step`)});return e}
if(typeof module!=='undefined')module.exports={parseBoard,check,findCue};
