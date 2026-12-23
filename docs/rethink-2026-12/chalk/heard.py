# whisper venv: write down what each take actually says
import mlx_whisper,glob,json,sys;tag=sys.argv[1]
json.dump({f:mlx_whisper.transcribe(f,path_or_hf_repo="mlx-community/whisper-base.en-mlx",language="en")["text"] for f in sorted(glob.glob(f"au-{tag}/[0-9]*-*.wav"))},open(f"heard-{tag}.json","w"))
