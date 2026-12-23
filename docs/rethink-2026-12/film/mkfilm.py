import re,json,sys
def art(f):
    s=open(f).read();A={}
    for m in re.finditer(r'<svg[^>]*id="([\w-]+)"[^>]*viewBox="0 0 ([\d.]+) ([\d.]+)"[^>]*>([\s\S]*?)</svg>',s):sp=re.search(r'data-spots="([^"]*)"',m[0]);A[m[1]]={"spots":{k:[float(x) for x in v.split(",")] for k,v in re.findall(r"(\w+):\s*(-?[\d.]+,\s*-?[\d.]+)",sp[1])} if sp else {},"w":float(m[2]),"h":float(m[3]),"html":re.sub(r'>\s+<','><',m[4]).strip()}
    return A
def page(motion,artf,extra,timing='timing.json',fig='<div id=wrap><svg id=film></svg></div>'):
    return f"""<!doctype html><html lang=en><head><meta charset=utf-8><style>body{{margin:0}}svg{{display:block;width:100%;border-radius:12px;background:#1B1F3B}}</style></head><body>{fig}<script>{open('film-engine.js').read()}
const ART={json.dumps({**{k:v for k,v in art('af-sonnet.txt').items() if k in ('backdrop','mascot')},**art(artf)})},T={open(timing).read()},SRC={json.dumps(open(motion).read())};{extra}</script></body></html>"""
if __name__=="__main__":
    motion,artf,out,ts=sys.argv[1],sys.argv[2],sys.argv[3],json.loads(sys.argv[4])
    open(out,"w").write(page(motion,artf,f"""const ts={ts};let w=document.getElementById('wrap');w.innerHTML='';w.style='display:grid;grid-template-columns:1fr 1fr;gap:6px';
let once=1;for(const t of ts){{const d=document.createElement('div'),s=document.createElementNS(NS,'svg');const p=document.createElement('p');p.style='margin:0;color:#fff;font:12px system-ui';p.textContent=t+' s';d.append(p,s);w.append(d);const f=mountFilm(s,parseFilm(SRC),ART,T);if(once){{once=0;console.log('PROBLEMS '+JSON.stringify(f.problems));console.log('AUDIT '+JSON.stringify(f.audit()))}}
s.querySelectorAll('[id]').forEach(e=>{{}});f.draw(t)}}""",*sys.argv[5:6]))
