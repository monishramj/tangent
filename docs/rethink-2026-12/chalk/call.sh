# call.sh name model effort promptfile [system]
export CLAUDE_CODE_DISABLE_CLAUDE_MDS=1 CLAUDE_CODE_DISABLE_AUTO_MEMORY=1 DISABLE_PROMPT_CACHING=1
claude -p --model $2 --effort $3 --tools "" --strict-mcp-config --setting-sources "" --disable-slash-commands --no-session-persistence --output-format json --system-prompt "${5:-You are an award-winning animation director. Output only what is asked.}" < $4 > $1.json 2>$1.err
python3 -I - $1 <<'P'
import json,sys
f=sys.argv[1];d=json.load(open(f+".json"));u=d["usage"];open(f+".txt","w").write(d["result"]);print(f,"in",u["input_tokens"],"out",u["output_tokens"],"think",[m.get("thinkingTokens") for m in d["modelUsage"].values()],"$%.4f"%d["total_cost_usd"],d["duration_ms"]//1000,"s")
P
