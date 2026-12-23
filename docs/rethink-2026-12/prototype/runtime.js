// p = parseBoard(...), T = {says,t}; builds DOM once, then every animation is a paused WAAPI animation seeked by one clock.
function mountBoard(host,p,T){
  const el=(c,t,par)=>{const e=document.createElement('div');e.className=c;if(t!=null)e.textContent=t;par&&par.append(e);return e};
  const ev=p.steps.map(s=>({...s,at:T.t[s.b][Math.max(0,findCue(T.says,s))]*1000}));
  const show={},vis=[...ev].sort((a,b)=>a.at-b.at);
  const sets={};for(const s of vis){const m=/^([\w-]+)\s+"([^"]*)"/.exec(s.a);if(s.v==='set'&&m)(sets[m[1]]??=[]).push([s.at,m[2]])}
  (function build(n,par){let e;
    if(n.k==='row'||n.k==='col'){e=el('b-'+n.k,null,par);n.kids.forEach(k=>build(k,e));return}
    e=el('b-item b-'+n.k,null,par);n.el=e;n.slots=[];
    const label=(t,cls)=>{const w=el('b-swap '+cls,null,e);n.vars=[[0,el('',t,w)],...(sets[n.id]||[]).map(([at,x])=>[at,el('',x,w)])]};
    if(n.k==='title'||n.k==='text')label(n.t,'');
    if(n.k==='seq'){const r=el('b-line',null,e);n.t.split(/\s+/).forEach(t=>{const c=el('b-tokwrap',null,r);n.slots.push(el('b-tok',t,c));c.append(el('b-marklane'))})}
    if(n.k==='cells'){n.lane=el('b-lane',null,e);const r=el('b-line',null,e);for(let i=0;i<n.n;i++)n.slots.push(el('b-cell',null,r));label(n.t,'b-cap')}
    if(n.k==='count'){label('0','b-num');el('b-cap',n.t,e)}
  })(p.root,host);
  const fr=host.firstElementChild,z=Math.min(1,host.clientHeight/fr.offsetHeight,host.clientWidth/fr.scrollWidth);fr.style.transform=`scale(${z})`; // boards too big for the frame shrink as a whole
  const A=[],an=(e,kf,at,d=350,o={})=>{const a=e.animate(kf,{duration:d,delay:at,fill:'both',easing:'cubic-bezier(.2,.8,.2,1)',...o});a.pause();A.push(a)};
  const box=host.getBoundingClientRect(),mid=e=>{const r=e.getBoundingClientRect();return[r.left+r.width/2,r.top+r.height/2]};
  for(const n of Object.values(p.ids))if(n.vars)n.vars.forEach(([at,e],i)=>{const nx=n.vars[i+1];const k=[];if(i)an(e,[{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}],at,220);if(nx)an(e,[{opacity:1},{opacity:0}],nx[0],120,{fill:i?'forwards':'both'})});
  const first={},use=(id,at)=>{const n=p.ids[id];if(!n||first[id]!=null)return;first[id]=at;an(n.el,[{opacity:0,transform:'translateY(10px)'},{opacity:1,transform:'none'}],at)};
  const cell={},mk={},grp={};
  const out=(e,at)=>an(e,[{opacity:1},{opacity:0}],at,180,{fill:'forwards'});
  for(const s of vis){const at=s.at,a=s.a,[r]=a.split(/\s/),[id,ix]=r.split('.'),n=p.ids[id];if(!n)continue;use(id,at);
    if(s.v==='put'){const d=a.split('>')[1].trim(),[di,dx]=d.split('.');use(di,at);const src=n.slots[+ix],dst=p.ids[di].slots[+dx];if(cell[d])out(cell[d],at+260);
      const f=el('b-fly',src.textContent,dst),[x0,y0]=mid(src),[x1,y1]=mid(dst);an(f,[{opacity:0,transform:`translate(${(x0-x1)/z}px,${(y0-y1)/z}px)`},{opacity:1,offset:.15},{opacity:1,transform:'none'}],at,480);an(src,[{background:'var(--b-hot)'},{background:'var(--b-tok)'}],at,900,{fill:'none'});cell[d]=f}
    if(s.v==='mark'){const v=a.split(/\s+/)[1];if(mk[r]){out(mk[r],at);delete mk[r]}if(v!=='off'){const m=n.k==='cells'?el('b-ring b-'+v,null,n.slots[+ix]):el('b-mark b-'+v,v==='good'?'✓ hit':'✕ miss',n.slots[+ix].nextSibling);an(m,[{opacity:0,transform:'scale(.5)'},{opacity:1,transform:'none'}],at+300,220);mk[r]=m}}
    if(s.v==='clear')for(const k in cell)if(k.startsWith(id+'.')){out(cell[k],at);delete cell[k]}
    if(s.v==='group'){const m=/(\d+)-(\d+)\s+"([^"]*)"/.exec(a);if(m){const g=el('b-group',null,n.lane);const lr=n.lane.getBoundingClientRect(),x=n.slots[+m[1]].getBoundingClientRect(),y=n.slots[+m[2]].getBoundingClientRect();g.style.left=(x.left-lr.left)/z+'px';g.style.width=(y.right-x.left)/z+'px';el('',m[3],g);an(g,[{opacity:0,transform:'scaleX(.3)'},{opacity:1,transform:'none'}],at);(grp[id]??=[]).push(g)}}
    if(s.v==='ungroup'){(grp[id]||[]).forEach(g=>out(g,at));grp[id]=[]}
    if(s.v==='hide')out(n.el,at);
    if(s.v==='pulse'){const t=ix!=null?n.slots[+ix]:n.el;an(t,[{transform:'none'},{transform:'scale(1.09)'},{transform:'none'}],at,600,{fill:'none'})}}
  return t=>{for(const a of A)a.currentTime=t*1000}}
