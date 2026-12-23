import sys,json,re
tag,motion_in,motion,eyes,audit=sys.argv[1:6]
notes="\n".join(json.load(open(e))["result"] for e in eyes.split(","))
base=open(motion_in).read();base=base[:base.index("Output PLACE then STEPS.")]
open(f"{tag}-fix.in","w").write(base+f"""
You already wrote this cue sheet:
<sheet>
{open(motion).read()}
</sheet>
A geometry check and a supervisor who watched it found these problems (some notes may be mistaken; use your judgement, and keep what already works):
{audit}
{notes}
Things you may use to fix them: bigger scale for small pieces, closer or better centred camera, moving labels, hiding leftovers, starting an action earlier. Moving parts can only be faded, not moved. The mascot sitting on or riding a graph is fine if he covers nothing important.
Output only edits, one per line, nothing else:
- <exact existing line>        removes it
+ <new line>                   put it directly after the line it replaces or follows; a + line goes where the previous - line was, or after a line quoted as = <exact existing line>
Fix the worst problems; do not rewrite the scene.""")
