// LaTeX -> plain glyph outlines, once, when the video is made. Playback needs no LaTeX library and no fonts.
// usage: node tex.js motion.txt out.json ; terms are named with [[name|tex]] so they can be lit, struck out or matched in a morph
const fs=require('fs'),{mathjax}=require('mathjax-full/js/mathjax.js'),{TeX}=require('mathjax-full/js/input/tex.js'),{SVG}=require('mathjax-full/js/output/svg.js'),{liteAdaptor}=require('mathjax-full/js/adaptors/liteAdaptor.js'),{RegisterHTMLHandler}=require('mathjax-full/js/handlers/html.js'),{AllPackages}=require('mathjax-full/js/input/tex/AllPackages.js');
const A=liteAdaptor();RegisterHTMLHandler(A);const doc=mathjax.document('',{InputJax:new TeX({packages:AllPackages}),OutputJax:new SVG({fontCache:'none'})});
const mul=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
const tf=s=>{let m=[1,0,0,1,0,0];for(const[,k,v]of(s||'').matchAll(/(\w+)\(([^)]*)\)/g)){const n=v.split(/[\s,]+/).map(Number);m=mul(m,k==='translate'?[1,0,0,1,n[0],n[1]||0]:k==='scale'?[n[0],0,0,n[1]??n[0],0,0]:n)}return m};
function glyphs(tex){let t=tex,p;do{p=t;t=t.replace(/\[\[([a-z]\w*)\|((?:(?!\[\[|\]\]).)*)\]\]/gi,'\\cssId{$1}{$2}')}while(t!==p);
  const svg=A.firstChild(doc.convert(t,{display:true})),out=[];const vb=A.getAttribute(svg,'viewBox').split(' ').map(Number);
  (function walk(n,m,ids){if(n.kind==='#text')return;m=mul(m,tf(A.getAttribute(n,'transform')));const id=A.getAttribute(n,'id');if(id&&!/^mjx/.test(id))ids=[...ids,id];const k=A.kind(n);
    if(A.getAttribute(n,'data-mml-node')==='merror')throw Error('bad LaTeX: '+tex);
    if(k==='path'&&A.getAttribute(n,'d'))out.push({d:A.getAttribute(n,'d'),m:m.map(x=>+x.toFixed(4)),ids,c:A.getAttribute(n,'data-c')||'p'});
    if(k==='rect'){const g=a=>+(A.getAttribute(n,a)||0),[x,y,w,h]=['x','y','width','height'].map(g);out.push({d:`M0 0H1V1H0Z`,m:mul(m,[w,0,0,h,x,y]).map(x=>+x.toFixed(4)),ids,c:'bar'})}
    for(const c of A.childNodes(n))walk(c,m,ids)})(svg,[1,0,0,1,0,0],[]);
  return{vb,g:out}}
if(require.main===module){const out={};for(const m of fs.readFileSync(process.argv[2],'utf8').matchAll(/^\s*math\s+\S+\s+\S+\s+\S+\s+\S+\s+"(.+)"\s*$/gm))out[m[1]]=glyphs(m[1]);fs.writeFileSync(process.argv[3],JSON.stringify(out));
  const t=glyphs('\\frac{[[a|x^2]]}{h}');require('assert')(t.g.length===4&&t.g.filter(g=>g.ids.includes('a')).length===2);console.log('equations',Object.keys(out).length)}
