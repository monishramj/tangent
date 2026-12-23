# check.sh tag sheet.png auditfile : Haiku looks at the frames, Sonnet edits the cue sheet
export CLAUDE_CODE_DISABLE_CLAUDE_MDS=1 CLAUDE_CODE_DISABLE_AUTO_MEMORY=1 DISABLE_PROMPT_CACHING=1
cp "$2" $1-sheet.png
python3 - $1 <<'P'
import json,sys,os
t=sys.argv[1];T=json.load(open(t+"-timing.json"));F=json.load(open(t+"-film.json"))["beats"]
open(t+"-eye.in","w").write(f"Read the image {os.path.abspath(t+'-sheet.png')} : frames of an animated explainer, each with its time above it. The look is meant to be minimal: white shapes and quiet grey outlines on black, one orange accent. The bottom strip is left empty on purpose.\nNarration, and what should be on screen:\n"+"\n".join(f"{a}-{b} s: {F[i]['say']} [{F[i]['see']} Then: {F[i]['during_breath']}]" for i,(a,b) in enumerate(T["segs"]))+"\nYou are the last check before release. List only mistakes a viewer would notice: something said that is not shown, a thing in the wrong place, a subject that is tiny, off to one side or cropped by the frame edge, labels touching things or covered, leftovers from an earlier idea, a sentence contradicted by the picture. Be concrete. At most 8 lines, worst first, each: TIME | what is wrong | what it should look like.")
P
claude -p --model haiku --tools Read --allowedTools Read --strict-mcp-config --setting-sources "" --disable-slash-commands --no-session-persistence --output-format json < $1-eye.in > $1-eye.json
python3 ../repair.py $1 $1-motion.in $1-motion.txt $1-eye.json "$(cat $3)"
bash call.sh $1-fix sonnet medium $1-fix.in
cp $1-motion.txt $1-motion-first.txt; python3 applyfix.py $1-motion-first.txt $1-fix.txt $1-motion.txt
python3 -c "import json;d=json.load(open('$1-eye.json'));print('eye \$%.4f'%d['total_cost_usd']);print(d['result'][-1800:])"
