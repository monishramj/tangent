// Recording harness: production UI + saved lesson/session; no model calls or user-data writes.
import {createRoot} from 'react-dom/client';
import {useState, useMemo} from 'react';
import PlayerScreen from '../src/player/PlayerScreen';
import SourceView from '../src/home/SourceView';
import LibraryView from '../src/home/LibraryView';
import {memoryJsonStore} from '../src/storage/store';
import {replayStream} from '../src/storage/videos';
import '../src/index.css';
import './showcase.css';
const [bundle,threads,ir] = await Promise.all(['bundle','threads','ir'].map(n=>fetch('/media/'+n+'.json').then(r=>r.json())));
const renderPage=async (_:string,page:number)=>({url:'/media/page'+page+'.png',width:1236,height:1600});
(window as any).__TAURI_INTERNALS__={invoke:async(cmd:string,args:any)=>cmd==='pdf_page'?{path:'/media/page'+args.page+'.png',width:1236,height:1600}:cmd==='sidecar_call'?{pages:102}:null,convertFileSrc:(p:string)=>p};
const store=memoryJsonStore({['threads-'+bundle.id]:threads});
const source={id:'demo',name:'Sampling Distributions.pdf',pdfPath:'Sampling Distributions.pdf',pageCount:102};
const sections=ir.sections.flatMap(function flat(s:any):any[]{return [{...s,children:undefined},...s.children.flatMap(flat)]});
function App(){
 const [view,setView]=useState('intro'),[copy,setCopy]=useState(['','']),[camera,setCamera]=useState('wide'),[scene,setScene]=useState(0),[run,setRun]=useState(0),[tag,setTag]=useState('');
 const stream=useMemo(()=>replayStream({...bundle,scenes:bundle.scenes.slice(scene),checkpoints:bundle.checkpoints.slice(0,1)},null),[scene,run]);
 const player=(i=0)=>{setScene(i);setRun(x=>x+1);setView('player');};
 const click=(text:string)=>{const els=[...document.querySelectorAll('button')];const el=els.find(e=>e.getAttribute('aria-label')===text||e.title===text||e.textContent?.trim()===text);el?.click();return !!el;};
 (window as any).film={view:setView,copy:(a:string,b='')=>setCopy([a,b]),camera:setCamera,player,click,tag:setTag,ready:true};
 return <div className="film"><div className="ambient"/><div className="grain"/>
 <div className="brand"><img src="/media/icon.png"/>tangent<span>LEARNING, IN MOTION.</span></div>
 {view==='intro'?<div className="intro"><span className="eyebrow">YOUR MATERIAL. A DIFFERENT WAY IN.</span><h1>Make it<br/><em>click.</em></h1><p>From a page of information<br/>to a moment of understanding.</p><div className="orbit o1"/><div className="orbit o2"/></div>:
 view==='end'?<div className="ending"><img src="/media/icon.png"/><h1>Keep your<br/><em>train of thought.</em></h1><p>Read it. Watch it. Question it. Get it.</p><div className="credits"><b>Built entirely during accessED Hacks</b><br/>Prototype tested by hand on macOS · AI output needs checking<br/>Setup downloads required · Claude Code login + internet for generation and Q&A<br/><br/>Built with Docling · PocketTTS · Claude · Tauri · React · PixiJS<br/>Music: “Neon” — Scott Buckley · CC BY 4.0 · scottbuckley.com.au<br/>Music excerpted and faded · Recorded lesson and saved Q&A replay</div></div>:
 <div className={'device '+camera} key={view==='player'?'player':view}><div className="windowbar"><i/><i/><i/><span>Tangent</span>{tag&&<small>{tag}</small>}</div><div className="product">
 {view==='library'?<LibraryView folders={[]} sources={[source]} videos={[]} onOpenFolder={()=>{}} onBack={()=>{}} onOpenSource={()=>setView('source')} onOpenVideo={()=>{}} onChoosePdf={()=>{}} onDropFiles={()=>{}} onCreateFolder={()=>{}} onRenameFolder={()=>{}} onDeleteFolder={()=>{}} onMoveSource={()=>{}}/>:
 view==='source'?<SourceView source={source} sections={sections} videos={[]} renderPage={renderPage} onBack={()=>setView('library')} onOpenVideo={()=>player()} onGenerate={()=>{setTag('Generation wait omitted · saved lesson');player();}}/>:
 <PlayerScreen key={run} stream={stream} title={bundle.title} videoId={bundle.id} store={store} textbook={{pdfPath:source.pdfPath,pages:[5,6,7]}} onBack={()=>setView('source')} autoPlay={true} provider={{complete:async()=>{throw Error('This recording replays a saved conversation.')}}}/>}</div></div>}
 <div className="lower" key={copy[0]}><span>{copy[1]}</span><h2>{copy[0]}</h2></div><div className="footer">TANGENT / PRODUCT FILM <span>accessED Hacks</span></div>
 </div>
}
createRoot(document.getElementById('root')!).render(<App/>);
