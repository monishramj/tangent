// Film engine prototype: state(t) is a pure function of the audio time, so pausing, seeking and frame checks are free.
const NS='http://www.w3.org/2000/svg',nz=w=>w.toLowerCase().replace(/[^a-z0-9]/g,'');
const cl=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),lerp=(a,b,p)=>a+(b-a)*p;
const E={out:p=>1-Math.pow(1-p,3),io:p=>p<.5?4*p*p*p:1-Math.pow(-2*p+2,3)/2,back:p=>1+2.7*Math.pow(p-1,3)+1.7*Math.pow(p-1,2),inn:p=>p*p};
function parseFilm(src){const [P,S='']=src.replace(/```\w*/g,'').split(/^\s*STEPS\b.*$/mi),items=[],pts={},bad=[];
  for(const l of P.split('\n')){let s=l.trim();if(!s||/^PLACE/i.test(s))continue;s=s.replace(/^(\S+)\s+(point|bar|line|label)\s/,'$2 $1 ');let m;
    if(m=/^point\s+(\S+)\s+(-?[\d.]+)\s+(-?[\d.]+)/.exec(s))pts[m[1]]={x:+m[2],y:+m[3]};
    else if(m=/^bar\s+(\S+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)\s+([\d.]+)\s+(#\w+)/.exec(s))items.push({id:m[1],kind:'bar',x:+m[2],y:+m[3],w:+m[4],h:+m[5],col:m[6],s:1});
    else if(m=/^line\s+(\S+)\s+(#\w+)\s+"([^"]+)"/.exec(s))items.push({id:m[1],kind:'line',x:0,y:0,s:1,col:m[2],d:m[3]});
    else if(m=/^label\s+(\S+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)\s+"([^"]*)"/.exec(s))items.push({id:m[1],kind:'label',x:+m[2],y:+m[3],size:+m[4],text:m[5],s:1});
    else if(m=/^(\S+)\s+([a-z][\w-]*)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)/.exec(s))items.push({id:m[1],kind:'piece',piece:m[2],x:+m[3],y:+m[4],s:+m[5]});
    else bad.push(s)}
  const steps=[];for(const l of S.split('\n')){const m=/^\s*(?:BEAT\s+)?(\d+)\.?\s+"([^"]+)"\s+(\w+)\s*(.*)$/.exec(l);if(m)steps.push({b:+m[1]-1,cue:m[2],v:m[3],a:m[4].trim().split(/\s+/).filter(Boolean),ln:l.trim()});else if(l.trim())bad.push(l.trim())}
  return{items,pts,steps,bad}}
function cueAt(T,s){const w=(T.says[s.b]||'').split(/\s+/).map(nz),c=s.cue.split(/\s+/).map(nz).filter(Boolean);for(let i=0;i+c.length<=w.length;i++)if(c.every((x,j)=>w[i+j]===x))return T.t[s.b][i];return null}
function mountFilm(svg,F,ART,T){
  const mk=(n,a,p)=>{const e=document.createElementNS(NS,n);for(const k in a)e.setAttribute(k,a[k]);p&&p.append(e);return e};
  const problems=[...F.bad.map(b=>'unreadable: '+b)],by={},ev=[];
  svg.setAttribute('viewBox','0 0 1600 900');
  const back=mk('g',{},svg),world=mk('g',{},svg),lay={};for(const k of ['base','art','front','over','fx','label'])lay[k]=mk('g',{},world);
  const put=(id,piece,par,u)=>{const A=ART[piece],g=mk('g',{},par);g.innerHTML=A.html.replace(/id="([^"]+)"/g,(m,x)=>`id="${u}${x}" data-p="${x}"`).replace(/url\(#([^)]+)\)/g,(m,x)=>`url(#${u}${x})`).replace(/href="#/g,`href="#${u}`);return g};
  put('bd','backdrop',back,'bd_');const U='u'+Math.random().toString(36).slice(2,7);mk('defs',{},svg).innerHTML=`<radialGradient id="${U}g"><stop offset="0" stop-color="#7f86e0" stop-opacity=".34"/><stop offset="1" stop-color="#7f86e0" stop-opacity="0"/></radialGradient>`;const fxl=[];
  mk('ellipse',{cx:800,cy:430,rx:900,ry:560,fill:`url(#${U}g)`},svg);svg.insertBefore(svg.lastChild,world);const dust=[...Array(26)].map((_,i)=>({e:mk('circle',{r:1.5+(i*7%5)*.8,fill:'#C5C9F0',opacity:.1+(i%5)*.05},back),x:(i*617)%1700,y:(i*379)%900,d:.2+(i%4)*.15}));
  F.items.forEach((it,i)=>{by[it.id]=it;it.i=i;
    if(it.kind==='piece'){const A=ART[it.piece];if(!A){problems.push('unknown piece '+it.piece);it.kind='none';return}
      it.w=A.w;it.h=A.h;const under=A.w>=500;it.g=mk('g',{},lay[under?'base':['lens','mascot','lamp'].includes(it.piece)?'over':'art']);
      it.sh=it.piece!=='mascot'?null:mk('ellipse',{rx:A.w*.4,ry:9,fill:'#0c0e22',opacity:.35},it.g);it.in=put(it.id,it.piece,it.g,it.id+'_');it.p={};
      it.in.querySelectorAll('[data-p]').forEach(e=>{const n=e.dataset.p.replace(/^[a-z_]+-/i,'');it.p[n]=e;const ps=[...e.querySelectorAll('path')].filter(x=>x.getAttribute('fill')==='none'&&x.getAttribute('stroke'));if(it.w>400&&ps.length){(it.dl??={})[n]=ps.map(x=>[x,x.getTotalLength()+2])}});
      if(under&&it.p.front){it.fr=mk('g',{},lay.front);it.fr.append(it.p.front);const d=[...it.in.querySelectorAll('defs')];d.forEach(x=>svg.prepend(x))}
    }else if(it.kind==='bar'){it.g=mk('g',{},lay.art);it.r=mk('rect',{x:-it.w/2,y:-it.h,width:it.w,height:it.h,rx:14,fill:it.col},it.g);mk('rect',{x:it.w/2-it.w*.2,y:-it.h+10,width:it.w*.2,height:it.h-10,rx:10,fill:'#1B1F3B',opacity:.16},it.g);mk('rect',{x:-it.w/2+10,y:-it.h+12,width:9,height:Math.max(0,it.h-34),rx:5,fill:'#fff',opacity:.35},it.g)}
    else if(it.kind==='line'){it.g=mk('g',{},lay.label);it.r=mk('path',{d:it.d,fill:'none',stroke:it.col,'stroke-width':7,'stroke-linecap':'round','stroke-linejoin':'round'},it.g);it.len=it.r.getTotalLength();it.r.style.strokeDasharray=it.len}
    else{it.g=mk('g',{},lay.label);it.r=mk('text',{'text-anchor':'middle','dominant-baseline':'middle','font-size':it.size,'font-weight':750,fill:'#FFF3DC','letter-spacing':'-.01em',style:'font-family:ui-rounded,"SF Pro Rounded",Nunito,system-ui,sans-serif;paint-order:stroke;stroke:#1B1F3B;stroke-width:8px;stroke-linejoin:round'},it.g);it.r.textContent=it.text}
    it.ev=[]});
  const cam=[],fx=[],busy={},hitOn={};let cueKey='',cueEnd=0;
  const tgt=(a)=>{if(F.pts[a])return()=>F.pts[a];const sm=/^(\w+)\.(\w+)$/.exec(a||'');if(sm&&by[sm[1]]&&ART[by[sm[1]].piece]?.spots?.[sm[2]]){const o=by[sm[1]],A=ART[o.piece],[u,v]=A.spots[sm[2]];return t=>{const s=pose(o,t);return{x:s.x+(u-A.w/2)*o.s,y:s.y+(v-A.h)*o.s}}}if(by[a]){const f=t=>{const o=by[a],s=pose(o,t);return{x:s.x,y:s.y-(o.piece==='belt'?90*o.s:(o.h||0)*o.s*(o.piece==='mascot'?lerp(.8,s.mood==='flat'?.33:.8,cl((t-s.mt)/.25)):.93))}};f.live=by[a].piece==='mascot';return f}const m=/^(-?[\d.]+),(-?[\d.]+)$/.exec(a||'');if(m)return()=>({x:+m[1],y:+m[2]});return null};
  let last=0;for(const s of F.steps){let at=cueAt(T,s);if(at==null){problems.push('cue not spoken: '+s.ln);continue}at=Math.max(0,at-.08);
    if(s.v==='cam'){let[a,b,c]=s.a.join(' ').replace(',',' ').split(/\s+/).map(Number);if([a,b,c].some(isNaN)){problems.push('bad cam: '+s.ln);continue}cam.push({at,x:a,y:b,z:cl(c,.5,2.2)});continue}
    const ai=s.a.indexOf('at'),ids=s.v==='show'?(ai>0?s.a.slice(0,ai):s.a.filter(x=>by[x]||x===s.a[0])):['hide','pulse','on','off','shake'].includes(s.v)?s.a:[s.a[0]],at0=at;let gi=0;
    for(const raw of ids){const[id,part]=(raw||'').split('.'),o=by[id];if(!o||!o.ev){problems.push('unknown '+raw+': '+s.ln);continue}
      const key=s.b+s.cue;if(key!==cueKey){cueKey=key;cueEnd=0}
      at=at0+(ids.length>1?gi++*.07:0);if(s.v==='put'||s.v==='kick'||(s.v==='show'&&ai>0))at=Math.max(at,Math.min(at0+1.6,Math.max(busy[id]||0,s.v==='put'?busy[s.a[1]]||0:0,s.v==='kick'?hitOn[id]||0:0)));if(s.v==='on'||s.v==='off'||s.v==='mood')at=Math.max(at,Math.min(at0+1.6,s.v==='off'?0:cueEnd));
      if(s.v==='put'){busy[id]=at+.5;cueEnd=at+.5;if(by[s.a[1]])hitOn[s.a[1]]=at+.47;fx.push({at:at+.53,id,k:'puff'})}if(s.v==='kick'){fx.push({at,id,k:'burst'});busy[id]=at+.15}if(s.v==='show'&&ai>0)busy[id]=at+.22;
      const e={v:s.v,at,part,a:s.a};
      if(s.v==='put'||s.v==='look'){e.to=tgt(s.a[1]);if(!e.to){problems.push('unknown target: '+s.ln);continue}}
      if(s.v==='show'&&ai>0){e.to=tgt(s.a[ai+1]);if(!e.to){problems.push('unknown target: '+s.ln);continue}}
      if((s.v==='on'||s.v==='off')&&!(o.p&&o.p[part])){problems.push('unknown part: '+s.ln);continue}
      o.ev.push(e)}}
  F.items.forEach(o=>o.ev&&o.ev.sort((a,b)=>a.at-b.at));F.items.forEach(o=>{const f=(o.ev||[]).find(e=>['show','put'].includes(e.v));if(f)o.sh0=f.at});cam.sort((a,b)=>a.at-b.at);if(cam[0])cam[0].at=-9;
  const first=T.t[0][0];
  function pose(o,t){const s={x:o.x,y:o.y,r:0,sx:1,sy:1,o:0,g:0,parts:{},mood:'happy',look:null,mt:-9};
    for(const e of o.ev){if(e.at>t)break;const u=t-e.at,P=d=>cl(u/d);let p;
      if(e.v==='show'){if(e.to){const q=e.to(e.at);s.x=q.x;s.y=q.y}s.r=0;p=P(.5);s.o=cl(u/.1);const k=o.kind==='bar'||o.kind==='line'?1:E.back(p);s.sx=k*lerp(1.12,1,p);s.sy=k;s.g=E.io(P(o.kind==='line'?.7:.8))+(o.kind==='bar'?Math.sin(P(1.1)*Math.PI*3)*.035*(1-P(1.1)):0)}
      if(e.v==='hide'){p=P(.28);s.o*=1-p;s.sx*=1-.25*E.inn(p);s.sy*=1-.25*E.inn(p)}
      if(e.v==='put'){const d=.55,q=e.to(e.to.live?Math.max(t,e.at+d):e.at+d);p=P(d);if(s.o<1&&p<1)s.o=Math.max(s.o,cl(u/.1));const h=Math.max(90,Math.min(320,Math.abs(q.x-s.x)*.28+90)),a=cl((u-.09)/(d-.09)),k=E.io(a)*.35+a*.65;
        const y0=s.y;s.x=lerp(s.x,q.x,k);s.y=lerp(y0,q.y,a)-Math.sin(a*Math.PI)*h*(1-.2*a);s.r=Math.sin(a*Math.PI)*7*Math.sign(q.x-o.x||1);
        if(u<.09){s.sy*=1-.14*(u/.09);s.sx*=1+.1*(u/.09)}else if(p<1){s.sy*=1.07;s.sx*=.95}else{const v=u-d,k2=Math.exp(-v*9)*Math.cos(v*26)*.2;s.sy*=1-k2;s.sx*=1+k2*.8}}
      if(e.v==='kick'){const dir=e.a[1]==='left'?-1:1,d=1.05;p=P(d);s.x+=dir*620*p;s.y+=-760*p+1080*p*p;s.r+=dir*520*p;s.o*=1-cl((p-.72)/.28);if(p>=1)s.o=0}
      if(e.v==='slide'){p=E.io(P(.8));s.x+=(+e.a[1]||0)*p;s.y+=(+e.a[2]||0)*p}
      if(e.v==='pulse'){p=P(.6);const k=Math.sin(p*Math.PI)*.1;s.sx*=1+k;s.sy*=1+k}
      if(e.v==='shake'){p=P(.55);s.x+=Math.sin(p*32)*11*(1-p)}
      if(e.v==='on'||e.v==='off'){s.parts[e.part]={on:e.v==='on',p:e.at<=(o.sh0??1e9)+.12?1:E.io(P(.35)),was:s.parts[e.part]?.on,at:e.at}}
      if(e.v==='mood'){s.mood=e.a[1];s.mt=e.at}
      if(e.v==='look')s.look=e}
    return s}
  function camAt(t){let c={x:800,y:450,z:1};cam.forEach((k,i)=>{if(k.at>t)return;const nx=cam[i+1],d=Math.min(1.25,nx?Math.max(.45,nx.at-k.at):1.25),p=E.io(cl((t-k.at)/d));const dip=1-Math.sin(p*Math.PI)*Math.min(.16,Math.hypot(k.x-c.x,k.y-c.y)/9000);c={x:lerp(c.x,k.x,p),y:lerp(c.y,k.y,p),z:lerp(c.z,k.z,p)*dip}});const lk=cam.filter(k=>k.at<=t).pop(),dt=t-(lk?Math.max(0,lk.at):0);c.z*=1+.018*(1-Math.exp(-dt/5));return c}
  const tr=(e,x)=>e.setAttribute('transform',x);
  let draw=function(t){const c=camAt(t);tr(world,`translate(800 450) scale(${c.z}) translate(${-c.x} ${-c.y})`);tr(back,`translate(800 450) scale(${1.75+.15*(c.z-1)}) translate(${-800-260*Math.tanh((c.x-800)/2600)} ${-450-130*Math.tanh((c.y-450)/1200)})`);
    dust.forEach((d,i)=>tr(d.e,`translate(${(d.x+t*9*d.d-c.x*.25*d.d+99999*1700)%1700-50} ${d.y+Math.sin(t*.5+i)*14})`));
    for(const o of F.items){if(!o.ev)continue;const s=pose(o,t);if(s.o<=0.001){o.g.style.display='none';if(o.fr)o.fr.style.display='none';continue}
      o.g.style.display='';o.g.style.opacity=s.o;
      if(o.kind==='label'){const w=o.i;tr(o.g,`translate(${s.x} ${s.y}) scale(${s.sx} ${s.sy})`);continue}
      if(o.kind==='line'){o.r.style.strokeDashoffset=o.len*(1-s.g);continue}
      if(o.kind==='bar'){tr(o.g,`translate(${s.x} ${s.y}) scale(${s.sx} ${Math.max(.001,s.g)*s.sy})`);continue}
      const A=o,flat=s.mood==='flat'?.42:s.mood==='wince'?.9:1,mp=cl((t-s.mt)/.25),br=o.piece==='mascot'?1+Math.sin(t*3.1)*.014:1,bob=o.piece==='lens'?Math.sin(t*1.8+o.i)*4:0,sq=lerp(1,flat,E.back(mp));
      const X=s.sx*o.s*(2-br)*(1+(1-sq)*.55),Y=s.sy*o.s*br*sq,M=`translate(${s.x} ${s.y+bob}) rotate(${s.r} 0 0)`,rot=s.r?`translate(0 ${-A.h*o.s/2}) rotate(${s.r}) translate(0 ${A.h*o.s/2})`:'';
      const m=`translate(${s.x} ${s.y+bob}) ${rot} scale(${X} ${Y})`;tr(o.g,m);tr(o.in,`translate(${-A.w/2} ${-A.h})`);
      if(o.sh)o.sh.setAttribute('opacity',Math.abs(s.r)>12||['lens','pricetag','lamp'].includes(o.piece)?0:.3);
      if(o.fr){o.fr.style.display='';o.fr.style.opacity=s.o;tr(o.fr,m+` translate(${-A.w/2} ${-A.h})`)}
      for(const n in o.p){const e=o.p[n],q=s.parts[n],hid=/^glow|^red$|^green$/.test(n)&&!/^off/.test(n);let v=q?lerp(q.was==null?(hid?0:1):+q.was,+q.on,q.p):hid?0:1;
        if(/^wall/.test(n)){tr(e,`translate(0 ${-(1-v)*260})`);e.style.opacity=v}else if(hid||q)e.style.opacity=v;const dl=o.dl?.[n];if(dl){const k=q&&q.on?E.io(cl((t-q.at)/1.1)):1;for(const[x,L]of dl){x.style.strokeDasharray=L;x.style.strokeDashoffset=L*(1-k)}if(q&&q.on)e.style.opacity=1}}
      if(o.piece==='mascot'){const bl=(t*.31+o.i)%1<.035?.1:1,wide=s.mood==='shock'?1.16:1,ey=o.p.eyes,pu=o.p.pupils;
        const piv=(e,x)=>{if(!e)return;const[a,b]=(e.dataset.pivot||'90,90').split(',');tr(e,`translate(${a} ${b}) ${x} translate(${-a} ${-b})`)};
        const wn=s.mood==='wince'||s.mood==='flat'?.35:1;let dx=Math.sin(t*.7)*2,dy=0;if(s.look){const q=s.look.to(t),a=Math.atan2(q.y-(s.y-110*o.s),q.x-s.x),k=E.out(cl((t-s.look.at)/.25));dx=lerp(dx,Math.cos(a)*7,k);dy=lerp(0,Math.sin(a)*7,k)}
        piv(ey,`scale(${wide} ${wide*bl*wn})`);piv(pu,`translate(${dx} ${dy}) scale(${s.mood==='shock'?.72:1} ${(s.mood==='shock'?.72:1)*bl*wn})`);piv(o.p.mouth,s.mood==='shock'?'scale(.7 1.35)':wn<1?'scale(.8 .3)':'scale(1)');
        piv(o.p.armF,`rotate(${Math.sin(t*2.2)*3+(s.mood==='shock'?-24*E.back(mp):0)})`);piv(o.p.armB,`rotate(${Math.sin(t*2.2+1)*5+(s.mood==='shock'?70*E.back(mp):0)})`)}
    }}
  ;// deterministic check: who overlaps, who is cut off, what is too small to read
  function audit(step=.25){const out={},D=T.segs[T.segs.length-1][1];const box=(o,s,c)=>{let w,h,x=s.x,y=s.y;if(o.kind==='label'){w=o.text.length*o.size*.56;h=o.size;y+=h/2}else if(o.kind==='line')return null;else{w=(o.w||0)*o.s;h=(o.h||0)*o.s}const f=(v,a,b)=>(v-a)*c.z+b;return[f(x-w/2,c.x,800),f(y-h,c.y,450),f(x+w/2,c.x,800),f(y,c.y,450)]};
    for(let t=.6;t<D;t+=step){const c=camAt(t),v=F.items.filter(o=>o.ev&&!['none','line'].includes(o.kind)).map(o=>[o,pose(o,t)]).filter(([o,s])=>s.o>.9&&Math.abs(s.r)<1).map(([o,s])=>[o,box(o,s,c)]).filter(([o,b])=>b[2]>0&&b[0]<1600&&b[3]>0&&b[1]<900);
      const hit=(k)=>{(out[k]??=[]).push(+t.toFixed(2))};
      for(const[o,b]of v){if((b[0]<-12||b[2]>1612||b[1]<-12)&&!(o.w*o.s*c.z>1300)&&!(o.w>=500))hit(`${o.id} cut off by the frame`);if(b[3]>850&&o.kind==='label')hit(`${o.id} under the captions`);if(o.kind==='label'&&o.size*c.z<30)hit(`${o.id} too small`)}
      for(let i=0;i<v.length;i++)for(let j=i+1;j<v.length;j++){const[a,A]=v[i],[b,B]=v[j];const set=x=>x.w>=400;if((set(a)||set(b))&&a.kind!=='label'&&b.kind!=='label')continue;const w=Math.min(A[2],B[2])-Math.max(A[0],B[0]),h=Math.min(A[3],B[3])-Math.max(A[1],B[1]);if(w<=0||h<=0)continue;const m=Math.min((A[2]-A[0])*(A[3]-A[1]),(B[2]-B[0])*(B[3]-B[1]));if(w*h/m>.18)hit(`${a.id} overlaps ${b.id}`)}}
    return Object.entries(out).filter(([k,v])=>v.length>2).map(([k,v])=>`${k} (${v[0]}–${v[v.length-1]} s, ${v.length} frames)`)}
  const FX=fx.map(f=>({...f,o:by[f.id],n:[...Array(f.k==='burst'?9:7)].map(()=>mk('circle',{r:1,fill:'#fff'},lay.fx))}));
  const d0=draw;draw=function(t){d0(t);for(const f of FX){const u=(t-f.at)/(f.k==='burst'?.5:.55);if(u<0||u>1){f.n.forEach(e=>e.style.display='none');continue}
    const q=pose(f.o,f.at),R=(f.o.w||120)*f.o.s;f.n.forEach((e,i)=>{e.style.display='';const k=E.out(u),b=f.k==='burst',a=b?i/9*6.283+.3:(i/6-.5),x=q.x+(b?Math.cos(a)*R*(.4+.75*k):a*R*(1+1.3*k)),y=q.y-(b?R*.45-Math.sin(a)*R*(.4+.6*k):8+Math.sin(i*2.1+1)*10+34*k*(1-Math.abs(a)));e.setAttribute('cx',x);e.setAttribute('cy',y);e.setAttribute('r',(b?9:15)*(1-u)*(1+.4*(i%3)));e.setAttribute('fill',b?'#FFF3DC':'#C5C9F0');e.setAttribute('opacity',b?.95:.5*(1-u))})}};
  draw(0);return{draw,problems,audit,pose,by}}
