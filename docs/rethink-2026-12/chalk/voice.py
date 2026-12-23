import sys,json,os,time; sys.path[:0]=[sys.argv[1],".."]; from pathlib import Path; import caramel as C,soundfile as sf,numpy as np
from hnr import q; import re
tag=sys.argv[2];D=Path("au-"+tag).resolve();D.mkdir(exist_ok=True);F=json.load(open(tag+"-film.json"))["beats"];e=C.CaramelEngine();out=[];t=.4;segs=[];sr=48000
out=[np.zeros(int(.4*sr),dtype=np.float32)]
for i,b in enumerate(F):
    best=None
    for sd in (7,42,2024,697):
        p=D/f"{i}-{sd}.wav";p.exists() or (e.generate(b["say"],voice="caramel-2-female",seed=sd,steps=16,output=p,best_of=4),time.sleep(6));s,sr=sf.read(p,dtype="float32");s=s if s.ndim==1 else s[:,0]
        n=[float(x) for x in re.findall(r"[\d.]+",re.sub("creak<110Hz","",q(s,sr)))];bad=n[1]+n[3]
        if best is None or bad<best[0]:best=(bad,sd,s,n)
        if bad<18:break
    _,sd,s,n=best;f=int(.012*sr);a=np.abs(s);on=np.where(np.convolve(a,np.ones(f)/f,"same")>.008)[0];s=s[max(0,on[0]-int(.03*sr)):on[-1]+int(.06*sr)].copy();k=int(.015*sr);s[:k]*=np.linspace(0,1,k);s[-k:]*=np.linspace(1,0,k)
    sf.write(D/f"beat{i}.wav",s,sr);segs.append([round(t,3),round(t+len(s)/sr,3)]);g=min(2.6,max(.25,b["breath"]))
    out+=[s,np.zeros(int(g*sr),dtype=np.float32)];t+=len(s)/sr+int(g*sr)/sr;print(i+1,"seed",sd,"rough %d%% creak %d%%"%(n[1],n[3]),flush=True)
sf.write(D/"all.wav",np.concatenate(out),sr);json.dump(segs,open(D/"segs.json","w"));print("total",round(t,1),flush=True)
