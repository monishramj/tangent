# pipe.py tag model stage : builds the next prompt from the previous stage's output (nothing topic-specific in here)
import json,re,sys
tag,stage=sys.argv[1],sys.argv[2];kit=open("kit.txt").read().split("Palette:")[0]
def js(f):
    s=open(f).read();return json.loads(s[s.index("{"):s.rindex("}")+1])
F=js(f"{tag}-film.txt")
if stage=="art":
    d=[x for x in F["drawings"] if not re.search("tango|mascot",x["id"])]
    n="\n".join(f"{i+1}. {b['see']}" for i,b in enumerate(F["beats"]))
    open(f"{tag}-art.in","w").write(kit+f"""Background is deep indigo #1B1F3B to #2C3163, so pieces must stand out on it: mid to light, warm, saturated. Meaning colours: {json.dumps(F['colours'])}. Text on pieces only if a label is truly part of the object.

Draw every piece the film below needs, as separate <svg id="NAME" viewBox="0 0 W H" data-spots="name:x,y name:x,y"> elements. NAME is one lowercase word without digits.
- Sizes are relative to a 1600x900 film frame: a hero drawing that the camera explores is 900-1300 wide; actors that move around are 110-220; something shown by the dozen is 60-110.
- The piece stands on its bottom edge and is transparent outside its silhouette.
- Anything that lights up, opens or moves by itself is <g id="NAME-part">; parts that start invisible are named <g id="NAME-glowSOMETHING">.
- data-spots lists the points where other pieces sit, dock or enter, in viewBox units (a spot is where the visitor's bottom centre goes).
- Actors that are alive (cells, animals, people) get character through shape, not clothes; simple dark oval eyes are welcome.
- Do not draw charts, arrows, labels, a background, or Tango the mascot; the engine makes those.
Drawings wanted: {json.dumps(d)}
What happens to them:
{n}
Use at most 9 pieces and 10-30 shapes each. Output only the <svg> elements.
""")
if stage=="motion":
    A=open(f"{tag}-art.txt").read();P=[]
    for m in re.finditer(r'<svg([^>]*)>([\s\S]*?)</svg>',A):
        i=re.search(r'id="([\w-]+)"',m[1])[1];w,h=re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"',m[1]).groups();sp=re.search(r'data-spots="([^"]*)"',m[1])
        parts=[p for p in re.findall(rf'<g[^>]*id="{i}-([\w]+)"',m[2])]
        P.append(f"{i} {w}x{h}."+(f" spots (from its top left, unscaled): {sp[1]}." if sp and sp[1] else "")+(f" parts: {' '.join(parts)}." if parts else ""))
    P.append("mascot 180x200, Tango.")
    s=open("motion.txt").read();a=s.index("PIECES (");b=s.index("Output two blocks")
    s=s[:a]+"PIECES (natural size, scaled when placed; x,y is always the bottom centre). Parts named glow... are hidden until on.\n"+"\n".join(P)+"\n\n"+s[b:]
    s=s.replace("TARGET is a point, or another actor to stand on","TARGET is a point, a spot written ACTOR.spot, or another actor to stand on").replace("for example five requests on the belt","for example a crowd").replace("slides walls away and back","fades things away and back").replace(", or two never","").replace("clear blocks and lamps first","clear the old state first")
    n="\n".join(f"{i+1}. {b['say']}\n   ({b['treatment']}) {b['see']}" for i,b in enumerate(F["beats"]))
    s=re.sub(r"<narration>[\s\S]*</narration>",lambda _:"<narration>\n"+n+"\n</narration>",s);open(f"{tag}-motion.in","w").write(s)
    T,t=[],0;segs=[]
    for b in F["beats"]:
        w=b["say"].split();x=[]; t0=t
        for q in w:x.append(round(t,2));t+=.16+.045*len(q)+(.22 if q[-1] in ",;:" else .4 if q[-1] in ".?!" else 0)
        T.append(x);segs.append([t0,t]);t+=.35
    json.dump({"says":[b["say"] for b in F["beats"]],"t":T,"segs":segs},open(f"{tag}-timing.json","w"))
