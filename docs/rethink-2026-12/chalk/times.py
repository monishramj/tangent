import json,sys
print([x for a,b in json.load(open(sys.argv[1]+"-timing.json"))["segs"] for x in(round(a+(b-a)*.35,1),round(b-.1,1),round(b+.8,1))])
