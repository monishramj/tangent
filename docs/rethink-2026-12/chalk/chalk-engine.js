// Film engine prototype: state(t) is a pure function of the audio time, so pausing, seeking and frame checks are free.
const NS='http://www.w3.org/2000/svg',nz=w=>w.toLowerCase().replace(/[^a-z0-9]/g,'');
const cl=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),lerp=(a,b,p)=>a+(b-a)*p;
const E={out:p=>1-Math.pow(1-p,3),io:p=>p<.5?4*p*p*p:1-Math.pow(-2*p+2,3)/2,back:p=>1+2.7*Math.pow(p-1,3)+1.7*Math.pow(p-1,2),inn:p=>p*p};
// tiny safe maths reader for plots: numbers, x, + - * / ^, brackets, 2x, and a few functions. Never eval.
const FN={sin:Math.sin,cos:Math.cos,tan:Math.tan,exp:Math.exp,ln:Math.log,log:Math.log10,sqrt:Math.sqrt,abs:Math.abs};
function mathFn(src){const T=src.toLowerCase().replace(/\*\*/g,'^').match(/\d+\.?\d*|\.\d+|[a-z]+|[-+*/^()]/g)||[];let i=0;const bad=()=>{throw Error('cannot read '+src)};
  const add=()=>{let a=mulp();while(T[i]==='+'||T[i]==='-'){const o=T[i++],l=a,r=mulp();a=o==='+'?x=>l(x)+r(x):x=>l(x)-r(x)}return a};
  const mulp=()=>{let a=neg();for(;;){const o=T[i];if(o==='*'||o==='/'){i++;const l=a,r=neg();a=o==='*'?x=>l(x)*r(x):x=>l(x)/r(x)}else if(o&&/^[a-z(\d.]/.test(o)){const l=a,r=pow();a=x=>l(x)*r(x)}else return a}};
  const neg=()=>{if(T[i]==='-'){i++;const r=neg();return x=>-r(x)}return pow()};
  const pow=()=>{const b=atom();if(T[i]==='^'){i++;const e=neg();return x=>Math.pow(b(x),e(x))}return b};
  const atom=()=>{const t=T[i++];if(t==='('){const r=add();if(T[i++]!==')')bad();return r}if(t==='x')return x=>x;if(t==='pi')return()=>Math.PI;if(t==='e')return()=>Math.E;if(FN[t]){if(T[i]!=='(')bad();const a=atom();return x=>FN[t](a(x))}if(t&&/^[\d.]/.test(t))return()=>+t;bad()};
  const f=add();if(i<T.length)bad();return f}
const NUM='(-?[\\d.]+)',RX=p=>new RegExp('^'+p.replace(/ /g,'\\s+').replace(/#/g,NUM).replace(/@/g,'(\\S+)').replace(/\$/g,'"(.*)"')+'(?:\\s+(.*))?$');
const MK=[['math',RX('math @ # # # $'),m=>({x:+m[2],y:+m[3],size:+m[4],tex:m[5]})],['num',RX('num @ # # # $'),m=>({x:+m[2],y:+m[3],size:+m[4],text:m[5]})],
 ['axes',RX('axes @ # # # # # # # #'),m=>({x:+m[2],y:+m[3],w:+m[4],h:+m[5],x0:+m[6],x1:+m[7],y0:+m[8],y1:+m[9]})],['mark',RX('mark @ @ # $'),m=>({ax:m[2],v:+m[3],text:m[4]})],
 ['plot',RX('plot @ @ $ # #'),m=>({ax:m[2],fx:m[3],a:+m[4],b:+m[5],col:/#\w{6}/.exec(m[6]||'')?.[0]||'#F5F5F4',wth:/with (\S+)/.exec(m[6]||'')?.[1]})],['dot',RX('dot @ @ #'),m=>({on:m[2],v:+m[3],ring:/ring/.test(m[4]||'')})],
 ['through',RX('through @ @ @ #'),m=>({a:m[2],b:m[3],len:+m[4]})],['tangent',RX('tangent @ @ #'),m=>({a:m[2],b:m[2],len:+m[3]})],['step',RX('step @ @ @'),m=>({a:m[2],b:m[3],tx:[...(m[4]||'').matchAll(/"([^"]*)"/g)].map(q=>q[1])})],
 ['area',RX('area @ @ # #'),m=>({on:m[2],a:+m[3],b:+m[4]})],['drop',RX('drop @ @'),m=>({a:m[2]})]];
function parseFilm(src){const [P,S='']=src.replace(/```\w*|\*\*/g,'').split(/^\s*STEPS\b.*$/mi),items=[],pts={},bad=[];
  for(const l of P.split('\n')){let s=l.trim();if(!s||/^PLACE/i.test(s))continue;s=s.replace(/^(\S+)\s+(point|bar|line|label)\s/,'$2 $1 ').replace(/^piece\s+/,'');let m;const K=MK.find(k=>s.startsWith(k[0]+' '));if(K){m=K[1].exec(s);if(m)items.push({id:m[1],kind:K[0],s:1,x:0,y:0,...K[2](m)});else bad.push(s);continue}
    if(m=/^point\s+(\S+)\s+(-?[\d.]+)\s+(-?[\d.]+)/.exec(s))pts[m[1]]={x:+m[2],y:+m[3]};
    else if(m=/^bar\s+(\S+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)\s+([\d.]+)\s+(#\w+)/.exec(s))items.push({id:m[1],kind:'bar',x:+m[2],y:+m[3],w:+m[4],h:+m[5],col:m[6],s:1});
    else if(m=/^line\s+(\S+)\s+(#\w+)\s+"([^"]+)"/.exec(s))items.push({id:m[1],kind:'line',x:0,y:0,s:1,col:m[2],d:m[3]});
    else if(m=/^label\s+(\S+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)\s+"([^"]*)"/.exec(s))items.push({id:m[1],kind:'label',x:+m[2],y:+m[3],size:+m[4],text:m[5],s:1});
    else if(m=/^(\S+)\s+([a-z][\w-]*)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)/.exec(s))items.push({id:m[1],kind:'piece',piece:m[2],x:+m[3],y:+m[4],s:+m[5]});
    else bad.push(s)}
  const steps=[];for(const l of S.split('\n')){let m=/^\s*(?:BEAT\s+)?(\d+)\.?\s+"?(end\s*\+\s*[\d.]+|(?<=")[^"]+)"?\s+(\w+)\s*(.*)$/.exec(l);m??=/^\s*(\d+)\.?\s+(.+?)\s+(cam|show|hide|put|kick|on|off|slide|light|dim|pulse|shake|mood|look|move|morph|strike)\s+(\S.*)$/.exec(l);if(m)steps.push({b:+m[1]-1,cue:m[2],v:m[3],a:m[4].trim().split(/\s+/).filter(Boolean),ln:l.trim()});else if(l.trim())bad.push(l.trim())}
  return{items,pts,steps,bad}}
function cueAt(T,s){const en=/^end\s*\+\s*([\d.]+)$/.exec(s.cue);if(en){const g=T.segs[s.b],n=T.segs[s.b+1];return g?Math.min(g[1]+ +en[1],n?Math.max(g[1],n[0]-.3):1e9):null};const w=(T.says[s.b]||'').split(/\s+/).map(nz),c=s.cue.split(/\s+/).map(nz).filter(Boolean);for(let i=0;i+c.length<=w.length;i++)if(c.every((x,j)=>w[i+j]===x))return T.t[s.b][i];return null}
function mountFilm(canvas,F,ART,T,TEX={}){
  const problems=[...F.bad.map(b=>'unreadable: '+b)],by={},ev=[],ctx=canvas.getContext('2d',{alpha:false}),VAR=3,BG='#0F1011',PAD=16;
  const maxZ=Math.min(1.7,Math.max(1,...F.steps.filter(q=>q.v==='cam').map(q=>+q.a.join(' ').replace(',',' ').split(/\s+/)[2]||1))),R=canvas.width/1600*maxZ;
  const lab=document.createElementNS(NS,'svg');lab.setAttribute('style','position:absolute;width:0;height:0;overflow:hidden');document.body.append(lab);
  const jobs=[],bank={},ser=new XMLSerializer();
  const filt=(v,q)=>`<filter id="c" x="${q[0]}" y="${q[1]}" width="${q[2]}" height="${q[3]}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".014" numOctaves="2" seed="${4+v}" result="a"/><feDisplacementMap in="SourceGraphic" in2="a" scale="7" xChannelSelector="R" yChannelSelector="G" result="b"/><feTurbulence type="fractalNoise" baseFrequency=".15" numOctaves="2" seed="${7+v}" result="n"/><feDisplacementMap in="b" in2="n" scale="6" xChannelSelector="R" yChannelSelector="G" result="r"/><feGaussianBlur in="r" stdDeviation="3" result="bl"/><feTurbulence type="fractalNoise" baseFrequency=".11 .26" numOctaves="3" seed="${9+v}" result="c"/><feComposite in="bl" in2="c" operator="arithmetic" k2="1" k3=".7" k4="-.72" result="m"/><feComponentTransfer in="m" result="d"><feFuncA type="linear" slope="3.4" intercept="0"/></feComponentTransfer><feComposite in="r" in2="d" operator="in"/></filter>`;
  // inside stays smooth: the filter only eats into the outer few units of a shape
  function bake(key,els,k,quiet){if(bank[key])return bank[key];let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;const src=[];
    for(let e of els){const b=e.getBBox();if(b.width+b.height>0){x0=Math.min(x0,b.x);y0=Math.min(y0,b.y);x1=Math.max(x1,b.x+b.width);y1=Math.max(y1,b.y+b.height)}
      let h=ser.serializeToString(e).replace(/ xmlns="[^"]+"/g,'').replace(/ id="[^"]*"/g,'');
      if(quiet){const f=(e.getAttribute('fill')||'').toUpperCase();if(f==='#C9C9C7'||f==='#0C0C0D')continue;if(f&&f!=='NONE'){const m=e.tagName==='rect'&&Math.min(b.width,b.height)<=24;if(!m)h=h.replace(/ stroke(-width|-linejoin)?="[^"]*"/g,'').replace(/fill="[^"]*"/,'fill="none" stroke="#8B8983" stroke-width="7" stroke-linejoin="round"')}}
      src.push([h,/#0C0C0D/i.test(h)&&!/#(F5F5F4|C9C9C7|6F6F6D|2A2A2C)/i.test(h)])}
    if(x1<x0)return bank[key]={v:[],l:[]};const p=PAD/k+(els.some(e=>/stroke/.test(e.outerHTML))?10:0);x0-=p;y0-=p;x1+=p;y1+=p;const B=bank[key]={x:x0,y:y0,w:x1-x0,h:y1-y0,v:[],l:[]};
    const W=Math.max(2,Math.ceil(B.w*k*R)),H=Math.max(2,Math.ceil(B.h*k*R));
    const one=(v,lit)=>new Promise(ok=>{const body=src.map(([h,ink])=>ink?`<g transform="scale(${k})">${h}</g>`:`<g filter="url(#c)"><g transform="scale(${k})">${lit?h.replace(/#F5F5F4|#8B8983/gi,'#FF7A3D').replace(/#C9C9C7/gi,'#C9501D'):h}</g></g>`).join('');
      const im=new Image();im.onload=()=>{const c=document.createElement('canvas');c.width=W;c.height=H;c.getContext('2d').drawImage(im,0,0,W,H);const set=b=>{B[lit?'l':'v'][v]=b;ok()};window.createImageBitmap?createImageBitmap(c).then(set,()=>set(c)):set(c)};im.onerror=()=>{problems.push('could not draw '+key);ok()};
      im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(`<svg xmlns="${NS}" width="${W}" height="${H}" viewBox="${x0*k} ${y0*k} ${B.w*k} ${B.h*k}"><defs>${filt(v,[x0*k,y0*k,B.w*k,B.h*k])}</defs>${body}</svg>`)});
    for(let v=0;v<VAR;v++){jobs.push(()=>one(v,false));if(bake.lit)jobs.push(()=>one(v,true))}return B}
  // colours written on a group belong to every shape inside it
  const INH=['fill','stroke','stroke-width','stroke-linecap','stroke-linejoin'];
  function tree(el,key,k,quiet,names){for(const a of INH)if(el.hasAttribute(a))for(const e of el.children)if(!e.hasAttribute(a))e.setAttribute(a,el.getAttribute(a));const kids=[];let run=[];const flush=()=>{if(run.length){kids.push({b:bake(key+'/'+kids.length,run,k,quiet)});run=[]}};
    for(const e of el.children){const id=e.tagName==='g'&&e.id;if(id){flush();const n=id.replace(/^[a-z_]+-/i,''),q=quiet&&!/^glow/.test(n),t=e.transform.baseVal.consolidate();const c=tree(e,key+'/'+n,k,q,names);c.name=n;c.piv=(e.dataset.pivot||'75,100').split(',').map(Number);c.tf=t&&t.matrix;names[n]=c;kids.push(c)}else if(e.tagName==='g'&&!e.hasAttribute('transform')){for(const a of INH)if(e.hasAttribute(a))for(const q of e.children)if(!q.hasAttribute(a))q.setAttribute(a,e.getAttribute(a));run.push(...e.children)}else run.push(e)}
    flush();return{kids}}
  const LAY={base:[],art:[],math:[],dots:[],over:[],label:[]},MOV=F.steps.filter(q=>q.v==='morph');
  const setupMath=it=>{const bad=m=>{problems.push(m+': '+it.kind+' '+it.id);it.kind='none'},need=(k,kinds)=>{const o=F.items.find(q=>q.id===k);return o&&kinds.includes(o.kind)?o:null};
    if(it.kind==='math'){const M=TEX[it.tex];if(!M)return bad('LaTeX not prepared');const[vx,vy,vw,vh]=M.vb;it.vw=vw;it.vh=vh;it.p={};const g=document.createElementNS(NS,'g');lab.append(g);
      it.gl=M.g.map(q=>{for(const n of q.ids)it.p[n]=1;g.innerHTML=`<path d="${q.d}"/>`;const b=g.firstChild.getBBox(),[a,B,c,d,e,f]=q.m,X=[],Y=[];for(const x of [b.x,b.x+b.width])for(const y of [b.y,b.y+b.height]){X.push(a*x+c*y+e-vx-vw/2);Y.push(B*x+d*y+f-vy-vh/2)}
        return{P:new Path2D(q.d),m:[a,B,c,d,e-vx-vw/2,f-vy-vh/2],ids:q.ids,c:q.c,bx:[Math.min(...X),Math.min(...Y),Math.max(...X),Math.max(...Y)]}});it.w=vw/1000*it.size;it.h=vh/1000*it.size;LAY.label.push(it);return}
    if(it.kind==='axes'){LAY.base.push(it);return}
    if(['mark','plot'].includes(it.kind)){it.A=need(it.ax,['axes']);if(!it.A)return bad('no axes '+it.ax);if(it.kind==='plot'){try{it.f=mathFn(it.fx)}catch(e){return bad(e.message)}}LAY[it.kind==='mark'?'label':'math'].push(it);return}
    if(it.kind==='dot'||it.kind==='area'){it.P=need(it.on,['plot']);if(!it.P)return bad('no plot '+it.on);bake.lit=true;if(it.kind==='dot')it.bk=bake('dot'+it.ring,[(()=>{const g=document.createElementNS(NS,'g');lab.append(g);g.innerHTML=it.ring?'<circle r="17" fill="#0F1011" stroke="#F5F5F4" stroke-width="9"/>':'<circle r="20" fill="#F5F5F4"/>';return g.firstChild})()],1);if(it.kind==='area')LAY.base.push(it);else LAY.dots.push(it);return}
    it.DA=need(it.a,['dot']);it.DB=need(it.b||it.a,['dot']);if(!it.DA||!it.DB)return bad('no dot');if(it.kind==='step')it.p={run:1,rise:1};LAY.math.push(it)};
  const lits=new Set(F.steps.filter(q=>q.v==='light').flatMap(q=>q.a.map(x=>x.split('.')[0])));
  F.items.forEach((it,i)=>{by[it.id]=it;it.i=i;bake.lit=lits.has(it.id);const L=bake.lit?'+':'';const tmp=document.createElementNS(NS,'g');lab.append(tmp);
    if(it.kind==='piece'){const A=ART[it.piece];if(!A){problems.push('unknown piece '+it.piece);it.kind='none';return}
      it.w=A.w;it.h=A.h;it.set=A.w>=700;tmp.innerHTML=A.html+(it.piece==='mascot'?'<g id="mascot-ground"><path d="M-14 197 Q75 192 164 198" fill="none" stroke="#6F6F6D" stroke-width="4" stroke-linecap="round"/></g>':'');it.p={};it.t=tree(tmp,it.piece+'@'+it.s+L,it.s,it.set,it.p);LAY[it.set?'base':it.piece==='mascot'?'over':'art'].push(it)}
    else if(it.kind==='bar'){tmp.innerHTML=`<rect x="${-it.w/2}" y="${-it.h}" width="${it.w}" height="${it.h}" rx="10" fill="${it.col}"/>`;it.b=bake('bar'+[it.w,it.h,it.col]+L,[...tmp.children],1);LAY.art.push(it)}
    else if(it.kind==='line'){tmp.innerHTML=`<path d="${it.d}" fill="none" stroke="${it.col}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>`;it.len=tmp.firstChild.getTotalLength();it.path=new Path2D(it.d);it.b=bake('line'+it.d+it.col+L,[...tmp.children],1);LAY.label.push(it)}
    else if(it.kind==='label'||it.kind==='num')LAY.label.push(it);
    else setupMath(it);
    it.ev=[]});
  const ready=(async()=>{for(let i=0;i<jobs.length;i+=6)await Promise.all(jobs.slice(i,i+6).map(j=>j()));lab.remove()})();
  const cam=[],fx=[],busy={},hitOn={};let cueKey='',cueEnd=0;
  const tgt=(a)=>{if(by[a]?.kind==='dot'){const f=t=>dotAt(by[a],t);f.live=true;return f}if(F.pts[a])return()=>F.pts[a];const sm=/^(\w+)\.(\w+)$/.exec(a||'');if(sm&&by[sm[1]]&&ART[by[sm[1]].piece]?.spots?.[sm[2]]){const o=by[sm[1]],A=ART[o.piece],[u,v]=A.spots[sm[2]];return t=>{const s=pose(o,t);return{x:s.x+(u-A.w/2)*o.s,y:s.y+(v-A.h)*o.s}}}if(by[a]){const f=t=>{const o=by[a],s=pose(o,t);return{x:s.x,y:s.y-(o.piece==='belt'?90*o.s:(o.h||0)*o.s*(o.piece==='mascot'?lerp(.8,s.mood==='flat'?.33:.8,cl((t-s.mt)/.25)):.93))}};f.live=by[a].piece==='mascot';return f}const m=/^(-?[\d.]+),(-?[\d.]+)$/.exec(a||'');if(m)return()=>({x:+m[1],y:+m[2]});return null};
  let last=0;for(const s of F.steps){let at=cueAt(T,s);if(at==null){problems.push('cue not spoken: '+s.ln);continue}{const e=/^end/.test(s.cue);at=Math.max(0,at-(e?0:s.v==='put'?.42:s.v==='cam'?.35:.12))}
    if(s.v==='cam'){let[a,b,c]=s.a.join(' ').replace(',',' ').split(/\s+/).map(Number);if([a,b,c].some(isNaN)){problems.push('bad cam: '+s.ln);continue}cam.push({at,x:a,y:b,z:cl(c,.5,2.2)});continue}
    const ai=s.a.indexOf('at'),ids=s.v==='show'?(ai>0?s.a.slice(0,ai):s.a.filter(x=>by[x]||x===s.a[0])):['hide','pulse','on','off','shake','light','dim','strike'].includes(s.v)?s.a:[s.a[0]],at0=at;let gi=0;
    for(const raw of ids){const[id,part]=(raw||'').split('.'),o=by[id];if(!o||!o.ev){problems.push('unknown '+raw+': '+s.ln);continue}
      const key=s.b+s.cue;if(key!==cueKey){cueKey=key;cueEnd=0}
      at=at0+(ids.length>1?gi++*.07:0);if(s.v==='put'||s.v==='kick'||(s.v==='show'&&ai>0))at=Math.max(at,Math.min(at0+1.6,Math.max(busy[id]||0,s.v==='put'?busy[s.a[1]]||0:0,s.v==='kick'?hitOn[id]||0:0)));if(s.v==='on'||s.v==='off'||s.v==='mood')at=Math.max(at,Math.min(at0+1.6,s.v==='off'?0:cueEnd));
      if(s.v==='put'){busy[id]=at+.5;cueEnd=at+.5;if(by[s.a[1]])hitOn[s.a[1]]=at+.47;fx.push({at:at+.53,id,k:'puff'})}if(s.v==='kick'){fx.push({at,id,k:'burst'});busy[id]=at+.15}if(s.v==='show'&&ai>0)busy[id]=at+.22;
      const e={v:s.v,at,part,a:s.a};
      if(s.v==='put'||s.v==='look'){e.to=tgt(s.a[1]);if(!e.to){problems.push('unknown target: '+s.ln);continue}}
      if(s.v==='show'&&ai>0){e.to=tgt(s.a[ai+1]);if(!e.to){problems.push('unknown target: '+s.ln);continue}}
      if(s.v==='morph'){e.to=by[s.a[1]];if(!e.to||e.to.kind!==o.kind||!['math','plot'].includes(o.kind)){problems.push('cannot morph: '+s.ln);continue}if(o.kind==='math')Object.assign(o.p,e.to.p)}
      if(s.v==='move'&&(o.kind!=='dot'||isNaN(+s.a[1]))){problems.push('cannot move: '+s.ln);continue}
      if((s.v==='on'||s.v==='off')&&!(o.p&&o.p[part])){problems.push('unknown part: '+s.ln);continue}
      o.ev.push(e)}}
  F.items.forEach(o=>o.ev&&o.ev.sort((a,b)=>a.at-b.at));F.items.forEach(o=>{const f=(o.ev||[]).find(e=>['show','put'].includes(e.v));if(f)o.sh0=f.at});cam.sort((a,b)=>a.at-b.at);if(cam[0])cam[0].at=-9;
  const first=T.t[0][0];
  function pose(o,t){const s={x:o.x,y:o.y,r:0,sx:1,sy:1,o:0,g:0,parts:{},mood:'happy',look:null,mt:-9};
    for(const e of o.ev){if(e.at>t)break;const u=t-e.at,P=d=>cl(u/d);let p;
      if(e.v==='show'){if(e.to){const q=e.to(e.at);s.x=q.x;s.y=q.y}s.r=0;p=P(.5);s.o=cl(u/.1);const k=['bar','line','math','axes','mark','plot','through','tangent','step','area','drop'].includes(o.kind)?1:E.back(p);s.sx=k*lerp(1.12,1,p);s.sy=k;s.g=E.io(P(o.kind==='line'?.7:.8))+(o.kind==='bar'?Math.sin(P(1.1)*Math.PI*3)*.035*(1-P(1.1)):0)}
      if(e.v==='hide'){p=P(.28);s.o*=1-p;s.sx*=1-.25*E.inn(p);s.sy*=1-.25*E.inn(p)}
      if(e.v==='put'){const d=.55,q=e.to(e.to.live?Math.max(t,e.at+d):e.at+d);p=P(d);if(s.o<1&&p<1)s.o=Math.max(s.o,cl(u/.1));const h=Math.max(90,Math.min(320,Math.abs(q.x-s.x)*.28+90)),a=cl((u-.09)/(d-.09)),k=E.io(a)*.35+a*.65;
        const y0=s.y;s.x=lerp(s.x,q.x,k);s.y=lerp(y0,q.y,a)-Math.sin(a*Math.PI)*h*(1-.2*a);s.r=Math.sin(a*Math.PI)*7*Math.sign(q.x-o.x||1);
        if(u<.09){s.sy*=1-.14*(u/.09);s.sx*=1+.1*(u/.09)}else if(p<1){s.sy*=1.07;s.sx*=.95}else{const v=u-d,k2=Math.exp(-v*10)*Math.cos(v*24)*.13;s.sy*=1-k2;s.sx*=1+k2*.8}}
      if(e.v==='kick'){const dir=e.a[1]==='left'?-1:1,d=1.25;p=P(d);s.x+=dir*620*p;s.y+=-760*p+1080*p*p;s.r+=dir*520*p;s.o*=1-cl((p-.72)/.28);if(p>=1)s.o=0}
      if(e.v==='slide'){p=P(Math.max(.8,Math.abs(+e.a[1]||0)/420));p=o.piece==='mascot'?p:E.io(p);s.x+=(+e.a[1]||0)*p;s.y+=(+e.a[2]||0)*p}
      if(e.v==='pulse'){p=P(.6);const k=Math.sin(p*Math.PI)*.1;s.sx*=1+k;s.sy*=1+k}
      if(e.v==='shake'){p=P(.55);s.x+=Math.sin(p*32)*11*(1-p)}
      if(e.v==='on'||e.v==='off'){s.parts[e.part]={on:e.v==='on',p:e.at<=(o.sh0??1e9)+.12?1:E.io(P(.35)),was:s.parts[e.part]?.on,at:e.at}}
      if(e.v==='light'||e.v==='dim')(s.lit??={})[e.part||'*']={on:e.v==='light',p:E.io(P(.3)),was:!!s.lit?.[e.part||'*']?.on};
      if(e.v==='mood'){s.mood=e.a[1];s.mt=e.at}
      if(e.v==='look')s.look=e}
    return s}
  function camAt(t){let c={x:800,y:450,z:1};cam.forEach((k,i)=>{if(k.at>t)return;const nx=cam[i+1],d=Math.min(1.25,nx?Math.max(.45,nx.at-k.at):1.25),p=E.io(cl((t-k.at)/d));const dip=1-Math.sin(p*Math.PI)*Math.min(.16,Math.hypot(k.x-c.x,k.y-c.y)/9000);c={x:lerp(c.x,k.x,p),y:lerp(c.y,k.y,p),z:lerp(c.z,k.z,p)*dip}});const lk=cam.filter(k=>k.at<=t).pop(),dt=t-(lk?Math.max(0,lk.at):0);c.z*=1+.018*(1-Math.exp(-dt/5));return c}
  let V=0;const pic=(B,k)=>{const a=ctx.globalAlpha;if(B.v[V])ctx.drawImage(B.v[V],B.x,B.y,B.w,B.h);if(k>0&&B.l[V]){ctx.globalAlpha=a*k;ctx.drawImage(B.l[V],B.x,B.y,B.w,B.h);ctx.globalAlpha=a}};
  const rad=d=>d*Math.PI/180,tmpc=document.createElement('canvas');
  const litk=(s,n,k)=>{const q=s.lit?.[n];return q?lerp(+q.was,+q.on,q.p):k};
  function node(n,s,k,act,only,skip){for(const c of n.kids){if(c.b){if(!only)pic(c.b,k);continue}
      if(c.name===skip||(only&&c.name!==only))continue;const q=s.parts[c.name],hid=/^glow/.test(c.name),v=q?lerp(q.was==null?(hid?0:1):+q.was,+q.on,q.p):hid?0:1;if(v<=.001)continue;
      const a=ctx.globalAlpha;ctx.save();ctx.globalAlpha=a*v;if(c.tf)ctx.transform(c.tf.a,c.tf.b,c.tf.c,c.tf.d,c.tf.e,c.tf.f);if(act&&act[c.name]){ctx.translate(...c.piv);act[c.name]();ctx.translate(-c.piv[0],-c.piv[1])}node(c,s,litk(s,c.name,k),act);ctx.restore()}}
  function acting(o,s,t,mp){const bl=(t*.27+o.i*.3)%1<.03?.1:1;let mv=0;for(const e of o.ev)if(e.v==='slide'&&t>e.at&&t<e.at+Math.max(.8,Math.abs(+e.a[1]||0)/420))mv=1;
    const w=mv?Math.sin(t*15)*34:0,sad=s.mood==='wince'||s.mood==='flat',sh=s.mood==='shock'?E.back(mp):0,ca=s.mood==='carry'?E.back(mp):0,pt=s.mood==='point'?E.back(mp):0;let dx=0,dy=0;
    if(s.look){const q=s.look.to(t),a=Math.atan2(q.y-(s.y-130*o.s),q.x-s.x),k=E.out(cl((t-s.look.at)/.25));dx=Math.cos(a)*9*k;dy=Math.sin(a)*9*k}
    const up=Math.max(sh,ca),st=1+1.35*up+.5*pt,z=s.mood==='shock'?1.15:1,rot=d=>ctx.rotate(rad(d));
    return{legB(){rot(w)},legF(){rot(-w)},head(){rot(Math.sin(t*1.6)*1.5+(mv?Math.sin(t*15)*3:0))},pupils(){ctx.translate(dx,dy);ctx.scale(z,z*bl*(sad?.22:1))},mouth(){ctx.translate(dx*.6,dy*.6);s.mood==='shock'?ctx.scale(.6,-1.1):ctx.scale(1,sad?-.8:1)},
      armF(){rot(Math.sin(t*1.6)*3-w*.6-up*78-pt*50);rot(37.6);ctx.scale(st,1);rot(-37.6)},armB(){rot(Math.sin(t*1.6+1)*3+w*.6+up*84);rot(137.5);ctx.scale(st,1);rot(-137.5)}}}
  // ---- maths: everything is computed from the function, so a slope or a height on screen is never typed in by the model
  const X=(A,v)=>A.x-A.w/2+(v-A.x0)/(A.x1-A.x0)*A.w,Y=(A,v)=>A.y-(v-A.y0)/(A.y1-A.y0)*A.h;
  const fAt=(o,t)=>{let f=o.f;for(const e of o.ev)if(e.v==='morph'&&e.at<=t){const g=f,h=e.to.f,p=E.io(cl((t-e.at)/1.2));f=p>=1?h:x=>lerp(g(x),h(x),p)}return f};
  const dotV=(o,t)=>{let v=o.v;for(const e of o.ev)if(e.v==='move'&&e.at<=t){const to=+e.a[1],d=+e.a[2]||cl(Math.abs(to-v)*1.1,.9,3);v=lerp(v,to,E.io(cl((t-e.at)/d)))}return v};
  const dotAt=(o,t)=>{const v=dotV(o,t),y=fAt(o.P,t)(v);return{x:X(o.P.A,v),y:Y(o.P.A,y),v,h:y}};
  const slope=(o,t)=>{const f=fAt(o.DA.P,t),a=dotV(o.DA,t),b=dotV(o.DB,t);return Math.abs(b-a)<1e-4?(f(a+1e-4)-f(a-1e-4))/2e-4:(f(b)-f(a))/(b-a)};
  const hash=(i,v)=>{const q=Math.sin(i*127.1+v*311.7)*43758.5453;return q-Math.floor(q)-.5};
  // a chalk stroke as plain geometry: straight where the maths is straight, rough only at its edges
  function chalk(pts,w,col,seed=0){const q=[pts[0]];let rest=0;for(let i=1;i<pts.length;i++){const[a,b]=[pts[i-1],pts[i]],L=Math.hypot(b[0]-a[0],b[1]-a[1]);let d=5-rest;for(;d<=L;d+=5)q.push([lerp(a[0],b[0],d/L),lerp(a[1],b[1],d/L)]);rest=L-(d-5)}q.push(pts[pts.length-1]);if(q.length<2)return;
    const l=[],r=[];q.forEach((p,i)=>{const a=q[Math.max(0,i-1)],b=q[Math.min(q.length-1,i+1)],L=Math.hypot(b[0]-a[0],b[1]-a[1])||1,nx=-(b[1]-a[1])/L,ny=(b[0]-a[0])/L,u=w/2+hash(i,V+seed)*w*.38,z=w/2+hash(i+.5,V+seed+9)*w*.38;l.push([p[0]+nx*u,p[1]+ny*u]);r.push([p[0]-nx*z,p[1]-ny*z])});
    ctx.fillStyle=col;ctx.beginPath();[...l,...r.reverse()].forEach((p,i)=>i?ctx.lineTo(...p):ctx.moveTo(...p));ctx.closePath();ctx.fill();for(const e of [q[0],q[q.length-1]]){ctx.beginPath();ctx.arc(e[0],e[1],w*.46,0,7);ctx.fill()}}
  const tone=(c,k)=>k>0?hexmix(c,'#FF7A3D',k):c,hexmix=(a,b,p)=>'#'+[1,3,5].map(i=>Math.round(lerp(parseInt(a.substr(i,2),16),parseInt(b.substr(i,2),16),p)).toString(16).padStart(2,'0')).join('');
  function words(tx,x,y,size,k,al='center'){ctx.font=`700 ${size}px 'SF Pro Rounded',ui-rounded,Nunito,system-ui,sans-serif`;ctx.textAlign=al;ctx.textBaseline='middle';ctx.lineJoin='round';ctx.strokeStyle=BG;ctx.lineWidth=12;ctx.strokeText(tx,x,y);ctx.fillStyle=tone('#F5F5F4',k);ctx.fillText(tx,x,y)}
  const fill=(tx,t)=>tx.replace(/\{(\w+) (\w+)(?: (\d))?\}/g,(m,w,id,d)=>{const o=by[id];if(!o)return'?';let v=w==='slope'&&o.DA?slope(o,t):w==='x'&&o.kind==='dot'?dotV(o,t):w==='y'&&o.kind==='dot'?dotAt(o,t).h:w==='gap'&&o.DA?Math.abs(dotV(o.DB,t)-dotV(o.DA,t)):w==='area'&&o.kind==='area'?integral(o,t):NaN;if(isNaN(v))return'?';v=v.toFixed(d??2);return(/^-0\.?0*$/.test(v)?v.slice(1):v).replace('-','−')});
  const integral=(o,t)=>{const f=fAt(o.P,t),n=200,h=(o.b-o.a)/n;let q=f(o.a)+f(o.b);for(let i=1;i<n;i++)q+=f(o.a+i*h)*(i%2?4:2);return q*h/3};
  function equation(o,s,t,k0){let cur={gl:o.gl,x:o.x,y:o.y,z:o.size},mo=null;for(const e of o.ev)if(e.v==='morph'&&e.at<=t){const nx={gl:e.to.gl,x:e.to.x,y:e.to.y,z:e.to.size};mo={a:cur,b:nx,p:cl((t-e.at)/1.1),e};cur=nx}
    const sh=o.ev.find(e=>['show','put'].includes(e.v)),born=sh?t-sh.at:9,strikes=o.ev.filter(e=>e.v==='strike'&&e.at<=t);
    const put=(g,m,x,y,z,a,w)=>{let k=k0;for(const n of g.ids)k=litk(s,n,k);for(const n of g.ids){const q=s.parts[n];if(q)a*=lerp(q.was==null?1:+q.was,+q.on,q.p)}if(a<=.002)return;ctx.save();ctx.globalAlpha=cl(s.o)*a;ctx.translate(s.x-o.x+x,s.y-o.y+y);ctx.scale(z*s.sx/1000,z*s.sy/1000);ctx.transform(...m);const c=tone('#F5F5F4',k);
      if(w<1){const sc=Math.abs(m[0])||1;ctx.strokeStyle=c;ctx.lineWidth=28/(g.c==='bar'?1e9:sc);ctx.setLineDash([w*5200,9e4]);if(g.c!=='bar')ctx.stroke(g.P);ctx.globalAlpha*=cl(w*2-1);ctx.setLineDash([])}ctx.fillStyle=c;ctx.fill(g.P);ctx.restore()};
    if(!mo||mo.p>=1){const n=cur.gl.length;cur.gl.forEach((g,i)=>put(g,g.m,cur.x,cur.y,cur.z,1,mo?1:cl((born-i*Math.min(.06,.9/n))/.7)));
      for(const e of strikes){if(mo&&e.at<mo.e.at)continue;const G=cur.gl.filter(g=>g.ids.includes(e.part));if(!G.length)continue;const b=[Math.min(...G.map(g=>g.bx[0])),Math.min(...G.map(g=>g.bx[1])),Math.max(...G.map(g=>g.bx[2])),Math.max(...G.map(g=>g.bx[3]))].map(v=>v*cur.z/1000),p=E.io(cl((t-e.at)/.4)),A=[cur.x+b[0]-8,cur.y+b[3]+6],B=[cur.x+b[2]+8,cur.y+b[1]-6];if(p>.02)chalk([A,[lerp(A[0],B[0],p),lerp(A[1],B[1],p)]],7,'#FF7A3D',3)}return}
    const{a,b,p}=mo,used=new Set(),pair=[];const dead=e=>strikes.some(q=>e.ids.includes(q.part)&&q.at<mo.e.at);for(const strict of [1,0])a.gl.forEach((g,i)=>{if(pair[i]!=null||dead(g))return;const j=b.gl.findIndex((h,j)=>!used.has(j)&&h.c===g.c&&(strict?g.ids.length&&g.ids.some(n=>h.ids.includes(n)):1));if(j>=0){pair[i]=j;used.add(j)}});
    const q=E.io(p);a.gl.forEach((g,i)=>{const j=pair[i];if(j==null)return put(g,g.m,a.x,a.y-14*q,a.z,1-cl(p*2.4),1);const h=b.gl[j];put(p<.5?g:h,g.m.map((v,n)=>lerp(v*(n>3?a.z/lerp(a.z,b.z,q):1),h.m[n]*(n>3?b.z/lerp(a.z,b.z,q):1),q)),lerp(a.x,b.x,q),lerp(a.y,b.y,q)-Math.sin(q*Math.PI)*16,lerp(a.z,b.z,q),1,1)});b.gl.forEach((h,j)=>{if(!used.has(j))put(h,h.m,b.x,b.y,b.z,cl(p*2.4-1.4),1)})}
  function maths(o,s,t,k){const g=cl(s.g),col=tone(o.col||'#F5F5F4',k);
    if(o.kind==='math')return equation(o,s,t,k);
    if(o.kind==='num'){ctx.translate(s.x,s.y);ctx.scale(s.sx,s.sy);return words(fill(o.text,t),0,0,o.size,k)}
    if(o.kind==='axes'){const y=Y(o,cl(0,o.y0,o.y1)),x=X(o,cl(0,o.x0,o.x1)),L=o.x-o.w/2,c=tone('#6F6F6D',k);chalk([[L,y],[lerp(L,L+o.w,g),y]],6,c);if(o.x0<=0&&o.x1>=0||o.x0>0)chalk([[x,o.y],[x,lerp(o.y,o.y-o.h,g)]],6,c,2);return}
    if(o.kind==='mark'){const A=o.A,x=X(A,o.v),y=Y(A,cl(0,A.y0,A.y1));chalk([[x,y-11],[x,y+11]],6,tone('#6F6F6D',k));return words(o.text,x,y+42,38,k)}
    if(o.kind==='plot'){const A=o.A,f=fAt(o,t);let b=lerp(o.a,o.b,g);if(o.wth&&by[o.wth]?.kind==='dot'){const e0=o.ev.find(e=>e.v==='show');let m=o.a;for(let u=e0?e0.at:t;u<t;u+=.1)m=Math.max(m,dotV(by[o.wth],u));b=Math.min(o.b,Math.max(m,dotV(by[o.wth],t)))}if(b<=o.a)return;const P=[];for(let i=0;i<=110;i++){const x=lerp(o.a,b,i/110),y=f(x);if(isFinite(y))P.push([X(A,x),Y(A,y)])}ctx.beginPath();ctx.rect(A.x-A.w/2-10,A.y-A.h-10,A.w+20,A.h+20);ctx.clip();return P.length>1&&chalk(P,11,col)}
    if(o.kind==='area'){const A=o.P.A,f=fAt(o.P,t),b=lerp(o.a,o.b,g),y0=Y(A,cl(0,A.y0,A.y1));ctx.beginPath();ctx.moveTo(X(A,o.a),y0);for(let i=0;i<=80;i++){const x=lerp(o.a,b,i/80);ctx.lineTo(X(A,x),Y(A,f(x)))}ctx.lineTo(X(A,b),y0);ctx.closePath();ctx.fillStyle=tone('#4A4A4D',k);ctx.globalAlpha*=.85;return ctx.fill()}
    if(o.kind==='dot'){const q=dotAt(o,t);ctx.translate(q.x,q.y);ctx.scale(s.sx,s.sy);return pic(o.bk,k)}
    const A=dotAt(o.DA,t),B=dotAt(o.DB,t);
    if(o.kind==='through'||o.kind==='tangent'){const ax=o.DA.P.A,m=slope(o,t),dx=ax.w/(ax.x1-ax.x0),dy=-m*ax.h/(ax.y1-ax.y0),L=Math.hypot(dx,dy),u=o.len/2*g,cx=(A.x+B.x)/2,cy=(A.y+B.y)/2;return chalk([[cx-dx/L*u,cy-dy/L*u],[cx+dx/L*u,cy+dy/L*u]],9,col)}
    if(o.kind==='drop'){const ax=o.DA.P.A,y0=Y(ax,cl(0,ax.y0,ax.y1)),n=Math.max(1,Math.round(Math.abs(y0-A.y)/26));for(let i=0;i<n*g;i++)chalk([[A.x,lerp(A.y,y0,(i+.2)/n)],[A.x,lerp(A.y,y0,(i+.7)/n)]],6,tone('#8B8983',k),i);return}
    if(o.kind==='step'){for(const[n,P,i]of[['run',[[A.x,A.y],[B.x,A.y]],0],['rise',[[B.x,A.y],[B.x,B.y]],1]]){const q=s.parts[n];if(!q||(!q.on&&q.p>=1))continue;const v=q.on?q.p:1,al=q.on?1:1-q.p,kk=litk(s,n,k);ctx.save();ctx.globalAlpha*=al;const e=[lerp(P[0][0],P[1][0],v),lerp(P[0][1],P[1][1],v)],len=Math.hypot(P[1][0]-P[0][0],P[1][1]-P[0][1]);if(len>2)chalk([P[0],e],9,tone('#C9C9C7',kk),i);if(o.tx[i]&&len>70){ctx.globalAlpha*=cl(v*2-1);i?words(o.tx[1],B.x+26,(A.y+B.y)/2,38,kk,'left'):words(o.tx[0],(A.x+B.x)/2,A.y+40,38,kk)}ctx.restore()}}}
  const MATHK=new Set(['math','num','axes','mark','plot','area','dot','through','tangent','drop','step']);
  function item(o,t,front){const s=pose(o,t);if(s.o<=.001)return;V=Math.floor(t*4+o.i*.37)%VAR;ctx.save();ctx.globalAlpha=cl(s.o);const k=litk(s,'*',0);
    if(MATHK.has(o.kind)){maths(o,s,t,k);ctx.restore();return}
    if(o.kind==='line'){if(s.g>=.999)pic(o.b,k);else{const B=o.b,im=B.v[V];if(im){tmpc.width=im.width;tmpc.height=im.height;const x=tmpc.getContext('2d'),f=im.width/B.w;x.setTransform(f,0,0,f,-B.x*f,-B.y*f);x.lineWidth=26;x.lineCap='round';x.setLineDash([o.len*s.g,o.len*2]);x.stroke(o.path);x.setTransform(1,0,0,1,0,0);x.globalCompositeOperation='source-in';x.drawImage(im,0,0);ctx.drawImage(tmpc,B.x,B.y,B.w,B.h)}}ctx.restore();return}
    if(o.kind==='bar'){const B=o.b,g=Math.max(0,s.g);ctx.translate(s.x,s.y);if(g>=1){ctx.scale(1,g);pic(B,k)}else for(const[im,a]of[[B.v[V],1],[B.l[V],k]]){if(!im||a<=0)continue;ctx.globalAlpha=cl(s.o)*a;const H=PAD+o.h*g,f=im.height/B.h;if(H>1)ctx.drawImage(im,0,0,im.width,H*f,B.x,-H+PAD*0,B.w,H)}ctx.restore();return}
    if(o.kind==='label'){ctx.translate(s.x,s.y);ctx.scale(s.sx,s.sy);words(o.text,0,0,o.size,k);ctx.restore();return}
    const masc=o.piece==='mascot',flat=s.mood==='flat'?.42:s.mood==='wince'?.9:1,mp=cl((t-s.mt)/.25),br=masc?1+Math.sin(t*3.1)*.014:1,sq=lerp(1,flat,E.back(mp)),X=s.sx*o.s*(2-br)*(1+(1-sq)*.55),Y=s.sy*o.s*br*sq;
    ctx.translate(s.x,s.y);if(s.r){const h=o.h*o.s/2;ctx.translate(0,-h);ctx.rotate(rad(s.r));ctx.translate(0,h)}ctx.scale(X,Y);ctx.translate(-o.w/2,-o.h);
    if(o.set)node(o.t,s,k,null,front?'front':null,front?null:'front');else node(o.t,s,k,masc?acting(o,s,t,mp):null,null,masc&&(s.r||s.sy!==s.sx)?'ground':null);ctx.restore()}
  let draw=function(t){const c=camAt(t),f=canvas.width/1600;ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.fillStyle=BG;ctx.fillRect(0,0,canvas.width,canvas.height);ctx.setTransform(f*c.z,0,0,f*c.z,f*(800-c.x*c.z),f*(450-c.y*c.z));
    for(const o of LAY.base)if(o.ev)item(o,t);for(const o of LAY.art)if(o.ev)item(o,t);for(const o of LAY.base)if(o.ev&&o.p?.front)item(o,t,1);for(const o of LAY.math)if(o.ev)item(o,t);for(const o of LAY.dots)if(o.ev)item(o,t);for(const o of LAY.over)if(o.ev)item(o,t);puffs(t);for(const o of LAY.label)if(o.ev)item(o,t)}
  // words and equations are never cut: if one pokes out of a shot by a little, the shot widens or shifts to hold it
  const box=(o,s,c)=>{let w,h,x=s.x,y=s.y;if(o.kind==='label'||o.kind==='num'){w=o.text.replace(/\{[^}]*\}/g,'0.00').length*o.size*.56;h=o.size;y+=h/2}else if(o.kind==='math'){const m=o.ev.filter(e=>e.v==='morph'&&e.at<=c.t).pop(),q=m?m.to:o;w=q.w;h=q.h;x=q.x;y=q.y+h/2}else if(o.kind==='line')return null;else{w=(o.w||0)*o.s;h=(o.h||0)*o.s}const f=(v,a,b)=>(v-a)*c.z+b;return[f(x-w/2,c.x,800),f(y-h,c.y,450),f(x+w/2,c.x,800),f(y,c.y,450)]};
  (function hold(){const D=T.segs[T.segs.length-1][1],tx=F.items.filter(o=>o.ev&&['label','num','math'].includes(o.kind));
    cam.forEach((k,i)=>{const a=Math.max(0,k.at)+1.3,b=cam[i+1]?cam[i+1].at:D+2,W=()=>1600/k.z,H=()=>900/k.z;let L=k.x-W()/2,R0=k.x+W()/2,U=k.y-H()/2,B=k.y+H()/2,hit=0;const M=44/k.z,c={x:800,y:450,z:1};
      for(let t=a;t<b;t+=.3)for(const o of tx){const s=pose(o,t);if(s.o<.9)continue;c.t=t;const q=box(o,s,c);if(q[2]<k.x-W()*.75||q[0]>k.x+W()*.75||q[3]<k.y-H()*.75||q[1]>k.y+H()*.75)continue;if(q[0]-M<L){L=q[0]-M;hit=1}if(q[2]+M>R0){R0=q[2]+M;hit=1}if(q[1]-M<U){U=q[1]-M;hit=1}}
      if(hit){const z=Math.min(1600/(R0-L),900/(B-U));if(z>k.z*.6){k.x=(L+R0)/2;k.y=(U+B)/2;k.z=z}}})})();
  ;// deterministic check: who overlaps, who is cut off, what is too small to read
  function audit(step=.25){const out={},D=T.segs[T.segs.length-1][1];
    for(let t=.6;t<D;t+=step){const c=camAt(t);c.t=t;const v=F.items.filter(o=>o.ev&&!['none','line','axes','mark','plot','area','dot','through','tangent','drop','step'].includes(o.kind)).map(o=>[o,pose(o,t)]).filter(([o,s])=>s.o>.9&&Math.abs(s.r)<1).map(([o,s])=>[o,box(o,s,c)]).filter(([o,b])=>b[2]>0&&b[0]<1600&&b[3]>0&&b[1]<900);
      const hit=(k)=>{(out[k]??=[]).push(+t.toFixed(2))};
      for(const[o,b]of v){const tx=['label','num','math'].includes(o.kind),mg=tx?-24:12;if(o.kind==='math'&&(o.ev.filter(e=>e.v==='morph'&&e.at<=t).pop()?.to.size??o.size)*c.z<62)hit(`${o.id} equation too small to read, use size 90-120`);if((b[0]<-mg||b[2]>1600+mg||b[1]<-mg)&&(tx||!(o.w*o.s*c.z>1300)&&!(o.w>=500)))hit(`${o.id} cut off by the frame`);if(b[3]>850&&o.kind==='label')hit(`${o.id} under the captions`);if((o.kind==='label'||o.kind==='num')&&o.size*c.z<30)hit(`${o.id} too small`)}
      for(let i=0;i<v.length;i++)for(let j=i+1;j<v.length;j++){const[a,A]=v[i],[b,B]=v[j];const set=x=>x.w>=400;if((set(a)||set(b))&&!['label','num','math'].includes(a.kind)&&!['label','num','math'].includes(b.kind))continue;const w=Math.min(A[2],B[2])-Math.max(A[0],B[0]),h=Math.min(A[3],B[3])-Math.max(A[1],B[1]);if(w<=0||h<=0)continue;const m=Math.min((A[2]-A[0])*(A[3]-A[1]),(B[2]-B[0])*(B[3]-B[1]));if(w*h/m>.18)hit(`${a.id} overlaps ${b.id}`)}}
    return Object.entries(out).filter(([k,v])=>v.length>2).map(([k,v])=>`${k} (${v[0]}–${v[v.length-1]} s, ${v.length} frames)`)}
  const FX=fx.map(f=>({...f,o:by[f.id]}));
  function puffs(t){for(const f of FX){const b=f.k==='burst',u=(t-f.at)/(b?.5:.55);if(u<0||u>1)continue;const q=pose(f.o,f.at),S=(f.o.w||120)*f.o.s,k=E.out(u);ctx.fillStyle=b?'#F5F5F4':'#8A8A88';ctx.globalAlpha=b?.95:.5*(1-u);
    for(let i=0;i<(b?6:4);i++){const a=b?i/6*6.283+.3:(i/3-.5),x=q.x+(b?Math.cos(a)*S*(.4+.75*k):a*S*(1+1.3*k)),y=q.y-(b?S*.45-Math.sin(a)*S*(.4+.6*k):8+Math.sin(i*2.1+1)*10+34*k*(1-Math.abs(a)));ctx.beginPath();ctx.arc(x,y,(b?5:8)*(1-u)*(1+.4*(i%3)),0,7);ctx.fill()}ctx.globalAlpha=1}}
  return{ready,bakes:jobs.length,draw,problems,audit,pose,by}}
