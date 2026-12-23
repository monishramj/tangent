import json,re,sys
tag,stage=sys.argv[1],sys.argv[2];F=json.load(open(tag+"-film.json"))
KIT="""You draw the pieces for a minimalist black-and-white explainer film as hand-written SVG. House style, follow exactly:
- Flat shapes only: no gradients, no glossy highlights, no filters, no <image>, no CSS, no scripts, no patterns of detail. Only g, path, circle, ellipse, rect.
- The stage is black #0C0C0D. Use ONLY these colours: white #F5F5F4 (the main face of a thing), light grey #C9C9C7 (its one shaded side, a single simple shape), mid grey #6F6F6D (secondary things), dark grey #2A2A2C (large containers, insides, backgrounds of things) and #0C0C0D (eyes, holes, print). Never an accent colour; the engine adds it by repainting white parts.
- Say it with one strong silhouette. 3-10 shapes per piece. Rounded corners, generous curves, the same confident line weight (6-8) wherever a line is needed. If a detail doesn't help recognition, leave it out.
- Things that play different roles must differ by silhouette at a glance, and by shade.
- Living things may have two small oval black eyes and nothing else on the face.
"""
MATHS=r"""Maths (the engine computes every position, slope and number from the function, so never work them out or type them yourself)
In PLACE:
axes ID x y w h xmin xmax ymin ymax     x,y is the bottom centre of the box; the axis lines are drawn inside it
mark ID AXES value "text"               small tick on the x axis with its text under it
plot ID AXES "2x^2+1" from to           a white curve; x is the variable; + - * / ^ and sin cos exp ln sqrt are known. Add   with DOT   and it only grows as far as DOT has travelled
dot ID PLOT xvalue                      solid dot riding on the curve;  add   ring   for a hollow one
through ID DOT1 DOT2 length             the straight line through two dots, live as they move; when they meet it is the tangent
tangent ID DOT length                   the tangent at one dot, live
step ID DOT1 DOT2 "run" "climb"         the two sides of the slope triangle, parts run and rise, hidden until on
area ID PLOT from to                    shaded area under the curve
drop ID DOT                             dashed line from a dot down to the axis
num ID x y size "slope {slope LINE}"    live number: {slope LINE} {x DOT} {y DOT} {gap LINE} {area AREA}; add a digit for the decimals, {slope LINE 1}
math ID x y size "LaTeX"                typeset equation centred on x,y; size 90-120 (a character is about half that wide, so a long one needs 1000 units). Name a term with [[name|tex]], e.g. "\frac{[[top|2xh]]}{[[bot|h]]}" . Real LaTeX, single backslashes. No text sentences in it.
In STEPS:
show ID       axes and curves draw themselves, an equation writes itself
move DOT value seconds                  the dot slides along its curve; everything attached follows
morph EQ1 EQ2                           equation EQ1 turns into EQ2: terms with the same name or the same symbol travel to their new place, the rest fades. Afterwards it is still called EQ1 but looks like EQ2 and has EQ2's term names. Never show EQ2 itself
morph PLOT1 PLOT2                       the curve bends into the other function; dots and areas on it follow
light EQ.name | off EQ.name | strike EQ.name     a term lights up, disappears, or is crossed out (follow a strike with the morph that removes it)
put mascot DOT                          he stands on the dot and rides along with it
Layout: the graph gets the left or centre 60 percent, big (at least 800 wide, 600 high); the equation or number gets its own black area beside it, never on top of a curve or a line's path. Long lines leave the box, so mind what they cross. Give the same quantity the same accent in the picture and in the equation at the same moment. Do not use piece/bar/label for anything these can draw.

"""
beats="\n".join(f"{i+1}. {b['see']} Then: {b['during_breath']}" for i,b in enumerate(F["beats"]))
if stage=="art":
    d=[x for x in F["drawings"] if not re.search("tangenter|mascot|bars|curve|graph|chart|tick",x["id"])]
    open(tag+"-art.in","w").write(KIT+f"""
Draw every piece the film below needs, as separate <svg id="NAME" viewBox="0 0 W H" data-spots="name:x,y name:x,y"> elements. NAME is one lowercase word without digits.
- Sizes are relative to a 1600x900 film frame: a hero drawing that the camera explores is 900-1200 wide; actors that move around are 120-200; something shown by the dozen is 60-100.
- The piece stands on its bottom edge and is transparent outside its silhouette, drawn right to the edges of its viewBox (no empty margin).
- Things that move independently of each other are separate pieces (each shape of a set is its own piece). Something that only lights up, opens or disappears in place is a nested <g id="NAME-part">; parts that start invisible are named <g id="NAME-glowSOMETHING">.
- A container that holds actors has its near edge in <g id="NAME-front"> so actors sit inside it, and one spot per place.
- data-spots lists the points where other pieces sit, dock or enter, in viewBox units (a spot is where the visitor's bottom centre goes).
- Do not draw charts, axes, tick marks, arrows, labels, a background, or the mascot; the engine makes those.
Drawings wanted: {json.dumps(d)}
What happens to them:
{beats}
At most 10 pieces. Output only the <svg> elements.
""")
if stage=="motion":
    A=open(f"{tag}-art.txt").read() if __import__('os').path.exists(f"{tag}-art.txt") else '';P=[]
    for m in re.finditer(r'<svg([^>]*)>([\s\S]*?)</svg>',A):
        i=re.search(r'id="([\w-]+)"',m[1])[1];w,h=re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"',m[1]).groups();sp=re.search(r'data-spots="([^"]*)"',m[1]);parts=re.findall(rf'<g[^>]*id="{i}-([\w]+)"',m[2])
        P.append(f"{i} {w}x{h}{' (surroundings)' if float(w)>=700 else ''}."+(f" spots (from its top left, unscaled): {sp[1]}." if sp and sp[1] else "")+(f" parts: {' '.join(parts)}." if parts else ""))
    n="\n".join(f"{i+1}. {b['say']}\n   ({b['treatment']}) {b['see']}\n   silence of {min(2.6,max(.25,b['breath']))} s after it: {b['during_breath']}" for i,b in enumerate(F["beats"]))
    open(tag+"-motion.in","w").write("""You animate a narrated, minimalist black-and-white explainer. The art is drawn and an engine does the acting: every move already has anticipation, arcs, weight and settle, and living things blink. You decide staging, timing and camera.

THE WORLD is a big black canvas; y grows downward. At zoom 1 the camera frame is 1600 wide and 900 tall. Leave the bottom 90 units of any frame empty. Different ideas may live in different areas of the world.

PIECES (natural size, scaled when placed; x,y is always the bottom centre). Parts named glow... are hidden until on.
"""+"\n".join(P)+"""
mascot 150x200, the Tangenter: a chibi stick figure with a huge round head. Place him at scale 1.4-2 so his face reads.

Output two blocks of plain text, nothing else.

PLACE (one per line)
piece ID NAME x y scale         an actor; the same piece can be placed many times under different IDs
point ID x y                    a named spot
bar ID x y w h #F5F5F4          chart bar standing on x,y (white, or #6F6F6D for a quiet one)
line ID #F5F5F4 "svg path"      a line in world units, drawn on when shown (axes in #6F6F6D)
label ID x y size "text"        white text centred on x,y; size 34-56, at most 3 words
Everything is hidden until shown. No two things may overlap unless one sits in the other.

STEPS (one per line, in order)
BEAT CUE VERB ...
BEAT is a bare number. CUE is either "words", 1-4 consecutive words copied exactly from that beat (the move lands as they are spoken), or end+N, N seconds after the beat's last word, for what plays out in the silence.
cam x y zoom                    glide so that x,y is the centre of the frame (first step of the scene sets the opening frame; zoom 0.7-1.8)
show ID... [at ID.spot|point]   arrives; bars grow, lines are drawn
hide ID...                      leaves quietly
put ID TARGET                   hops in an arc and lands with weight; TARGET is a point, a spot written ACTOR.spot, or another actor to stand on
kick ID left|right              gets knocked up and out, tumbling away; to use it again: show ID at ...
on ID.part | off ID.part        a part appears / disappears
slide ID dx dy                  glides by this much; the mascot walks
light ID | light ID.part        its white parts turn the accent colour; dim ID turns it back
pulse ID | shake ID             draw the eye | a shudder
mood ID happy|shock|wince|carry|point    mascot acting: carry = both arms up, point = arm toward the right
look ID TARGET                  mascot's eyes follow

Look
- Pieces marked (surroundings) are shown as quiet chalk outlines on black; everything else is an actor, a solid white shape. Few actors at once, big, with plenty of black around them. Never scale surroundings below 0.6.
- A lit part or actor is the single thing to watch, and whatever a sentence is about should be lit while it is said. A part that is only an outline (glow...) is switched on AND lit with the same cue.
- Two white actors that touch melt into one shape. Light one of them before they meet, or keep them apart.
- Actors never pass in front of labels or other actors on their way in: show them where they belong, or bring them in from the empty side.
- The mascot, when he is used, is a performer: at least 260 units tall on screen, on a surface (the top edge of a thing, a bar, the ground), close to the action, looking at it, changing mood when something happens. He is hidden again when his part is over.
- A label has 60 units of clear black around it and names what is right above it. When it stops being true, it goes.
- Bar charts: bars at most 180 wide and 350 high, the bar that matters white, the others #6F6F6D, a label under each.

"""+(MATHS if any(b["treatment"]=="math" for b in F["beats"]) else "")+"""Rhythm
- One thing moves at a time. Give each move at least 0.7 s before the next one starts, and let an important change sit still for half a second.
- Never pile several events on the same words. If a beat has more to show than its words can carry, play the rest in its silence with end+0.2, end+1.0 and so on, inside the seconds you are given.
- 2-4 steps per beat is normal. Setup steps for the same instant may share a cue.
- At most ONE thing is lit in the accent at any time; dim the old one first.
- The camera moves rarely, at most once per beat, and is still while something important happens. The subject fills at least half the frame width.
- Everything on screen must agree with the narration at every moment. Hide what the previous idea leaves behind.

<narration>
"""+n+"""
</narration>
Output PLACE then STEPS.
""")
