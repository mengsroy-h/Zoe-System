S='/tmp/claude-0/s/055719161725/scratchpad'
p=S+'/pr510/ZoeW/src/domain/pickup.ts'; s=open(p,encoding='utf-8').read()
def one(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:120]); s=s.replace(a,b)
one("""    const seen = new Set(pickupTruthMarks(entry.date, entry.keys, truth.history, truth.trash).map((mark) => mark.key));
    const present = new Set(presentKeys || []);
    return entry.keys.some((key) => entry.allowedAddKeys.includes(key) && !seen.has(key) && !present.has(key) && !ended.includes(key));
""","""    const seen = new Set(pickupTruthMarks(entry.date, entry.keys, truth.history, truth.trash).map((mark) => mark.key));
    const present = new Set(presentKeys || []), landed = entry.closePlan !== undefined && entry.outcome === undefined;
    return entry.keys.some((key) => !seen.has(key) && !ended.includes(key) && (landed || entry.allowedAddKeys.includes(key) && !present.has(key)));
""")
open(p,'w',encoding='utf-8').write(s)
