import soundfile as sf,numpy as np,sys
def q(s,sr):
    s=s if s.ndim==1 else s[:,0];st=max(1,sr//16000);from scipy.signal import resample_poly;x=resample_poly(s,16000,sr);n=640;H=[];F=[]
    for i in range(0,len(x)-n*2,320):
        w=x[i:i+n*2]*np.hanning(n*2)
        if np.sqrt(np.mean(w**2))<.03:continue
        a=np.correlate(w,w,'full')[n*2-1:];a/=a[0];l=40+np.argmax(a[40:400]);H.append(a[l]);F.append(16000/l)
    H,F=np.array(H),np.array(F);v=H>.35
    return f"harmonicity {np.median(H):.2f}  rough frames {np.mean(H<.45)*100:.0f}%  pitch {np.median(F[v]):.0f}Hz  creak<110Hz {np.mean(F[v]<110)*100:.0f}%"
if __name__=="__main__":
    for f in sys.argv[1:]:
        s,sr=sf.read(f,dtype="float32");print(f.split('/')[-2:],q(s,sr))
