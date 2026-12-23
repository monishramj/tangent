// Expands a computed `cache` item into plain board parts, so every state shown is simulated, never model-written.
function expandCache(src){
  const m=/^([ \t]*)cache\s+([\w-]+)\s+(\d+)\s+"([^"]*)".*$/m.exec(src);if(!m)return src;
  const [,ind,id,N,rs]=m,n=+N,reqs=rs.trim().split(/\s+/),R=id+'_r',C=id+'_c',M=id+'_m';
  src=src.replace(m[0],`${ind}col\n${ind}  seq ${R} "${reqs.join(' ')}"\n${ind}  cells ${C} ${n} "Cache"\n${ind}  count ${M} "Misses"`);
  let k=1,i=0,miss=0,slots=Array(n).fill(null),used=Array(n).fill(-1);
  const out=[];for(const ln of src.split('\n')){const s=/^\s*(?:BEAT\s+)?(\d+\s+"[^"]+")\s+(\w+)\s+([\w-]+)\s*(.*)$/.exec(ln);
    if(!s||s[3]!==id){out.push(ln);continue}const p=s[1],v=s[2];
    if(v==='show'||v==='hide')[R,C].forEach(x=>out.push(`${p} ${v} ${x}`));
    else if(v==='ways'){k=+s[4]||n;i=0;miss=0;slots.fill(null);used.fill(-1);out.push(`${p} clear ${C}`,`${p} set ${M} "0"`,`${p} ungroup ${C}`);reqs.forEach((_,q)=>out.push(`${p} mark ${R}.${q} off`));if(k>1)for(let g=0;g<n/k;g++)out.push(`${p} group ${C} ${g*k}-${g*k+k-1} "set ${g}"`)}
    else if(v==='next'){if(i>=reqs.length){out.push(`${p} OVERRUN ${R}`);continue}const b=+reqs[i],g=(b%(n/k))*k,w=[...Array(k).keys()].map(x=>g+x);let at=w.find(x=>slots[x]===b),hit=at!=null;
      if(!hit){at=w.find(x=>slots[x]==null)??w.reduce((a,x)=>used[x]<used[a]?x:a);slots[at]=b;miss++;out.push(`${p} put ${R}.${i} > ${C}.${at}`,`${p} set ${M} "${miss}"`)}else out.push(`${p} pulse ${C}.${at}`);
      used[at]=i;out.push(`${p} mark ${R}.${i} ${hit?'good':'bad'}`);i++}
    else out.push(`${p} ${v} ${C}`)}
  return out.join('\n')}
if(typeof module!=='undefined'){module.exports={expandCache};
  if(require.main===module){const a=require('assert'),run=k=>expandCache(`LAYOUT\ncache c 4 "0 8 0 6 8"\nSTEPS\n1 "x" ways c ${k}\n`+'1 "x" next c\n'.repeat(5)).match(/set c_m "(\d)"/g).pop();
    a.equal(run(1),'set c_m "5"');a.equal(run(2),'set c_m "4"');a.equal(run(4),'set c_m "3"');console.log('sim ok: 5, 4, 3 misses')}}
