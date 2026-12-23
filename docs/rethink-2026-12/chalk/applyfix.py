import sys,re
L=open(sys.argv[1]).read().split("\n");nz=lambda s:re.sub(r"\s+"," ",s.strip());at=None;miss=[];n=0
for e in open(sys.argv[2]).read().split("\n"):
    m=re.match(r"^\s*([-+=])\s+(.*)$",e)
    if not m:continue
    k,x=m[1],m[2]
    if k in "-=":
        i=next((i for i,l in enumerate(L) if nz(l)==nz(x)),None)
        if i is None:miss.append(x);continue
        if k=="-":L.pop(i);at=i;n+=1
        else:at=i+1
    else:
        if at is None:miss.append(x);continue
        L.insert(at,x);at+=1;n+=1
open(sys.argv[3],"w").write("\n".join(L));print(n,"edits; not found:",miss)
