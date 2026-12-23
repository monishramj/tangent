# caramel venv, after heard.py. Choose the take that says the right words first and sounds cleanest second, then build the narration track.
import sys,json,glob,re,difflib;sys.path.insert(0,"..")
import numpy as np,soundfile as sf;from hnr import q
tag=sys.argv[1];F=json.load(open(tag+"-film.json"))["beats"];sr=48000;out=[np.zeros(int(.4*sr),dtype=np.float32)];t=.4;segs=[];nz=lambda s:re.sub(r"[^a-z0-9 ]","",s.lower().replace("-"," ")).split()
redo=[];H=json.load(open(f"heard-{tag}.json"))
for i,b in enumerate(F):
    best=None
    for f in sorted(glob.glob(f"au-{tag}/{i}-*.wav")):
        s,sr=sf.read(f,dtype="float32");s=s if s.ndim==1 else s[:,0];n=[float(x) for x in re.findall(r"[\d.]+",re.sub("creak<110Hz","",q(s,sr)))]
        h=nz(H[f]);w=nz(b["say"])
        wrong=len(w)-sum(m.size for m in difflib.SequenceMatcher(None,w,h,False).get_matching_blocks());sc=wrong*12+n[1]+n[3]
        if best is None or sc<best[0]:best=(sc,f,s,wrong,n)
    sc,f,s,wrong,n=best;print(i+1,f,"wrong words",wrong,"rough %d creak %d"%(n[1],n[3]))
    if wrong>1:redo.append(i+1)
    k=int(.012*sr);on=np.where(np.convolve(np.abs(s),np.ones(k)/k,"same")>.008)[0];s=s[max(0,on[0]-int(.03*sr)):on[-1]+int(.06*sr)].copy();k=int(.015*sr);s[:k]*=np.linspace(0,1,k);s[-k:]*=np.linspace(1,0,k)
    sf.write(f"au-{tag}/beat{i}.wav",s,sr);segs.append([round(t,3),round(t+len(s)/sr,3)]);g=min(2.6,max(.25,b["breath"]));out+=[s,np.zeros(int(g*sr),dtype=np.float32)];t+=len(s)/sr+int(g*sr)/sr
sf.write(f"au-{tag}/all.wav",np.concatenate(out),sr);json.dump(segs,open(f"au-{tag}/segs.json","w"));print("total",round(t,1),"listen to lines",redo)
