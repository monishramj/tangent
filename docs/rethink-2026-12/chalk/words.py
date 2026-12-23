import json,mlx_whisper,re,sys,difflib
tag=sys.argv[1];B=[b["say"] for b in json.load(open(tag+"-film.json"))["beats"]];segs=json.load(open(f"au-{tag}/segs.json"));T=[];nz=lambda w:re.sub(r"[^a-z0-9]","",w.lower())
for i,s in enumerate(B):
    r=mlx_whisper.transcribe(f"au-{tag}/beat{i}.wav",path_or_hf_repo="mlx-community/whisper-base.en-mlx",word_timestamps=True,language="en")
    h=[(nz(x["word"]),float(x["start"])) for g in r["segments"] for x in g["words"]];w=[nz(x) for x in s.split()];t=[None]*len(w)
    for a,b,n in difflib.SequenceMatcher(None,w,[x[0] for x in h],False).get_matching_blocks():
        for k in range(n):t[a+k]=h[b+k][1]
    miss=[s.split()[k] for k in range(len(w)) if t[k] is None];D=segs[i][1]-segs[i][0];t[0]=t[0] or 0
    for k in range(len(t)):
        if t[k] is None:
            j=next((j for j in range(k,len(t)) if t[j] is not None),None);t[k]=t[k-1]+((t[j] if j else D)-t[k-1])/((j or len(t))-k+1)
    T.append([round(segs[i][0]+x,2) for x in t]);miss and print(i+1,"unmatched",miss,"heard:",r["text"])
json.dump({"says":B,"t":T,"segs":segs},open(tag+"-timing.json","w"));print("words ok")
