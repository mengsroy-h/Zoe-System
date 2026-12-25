import json
S='/tmp/claude-0/s/055719161725/scratchpad'
src=open(S+'/pr510/ZoeW/src/domain/pickup.ts',encoding='utf-8').read()
R="return entry.keys.some((key) => !seen.has(key) && !ended.includes(key) && (landed || entry.allowedAddKeys.includes(key) && !present.has(key)));"
L=[
["complete group dropped","return own?.changes && own.found.size === own.changes ?","return own?.changes ?"],
["drop: not ended","stored.closePlan.targets.filter((target) => ended.includes(target.key) && !held","stored.closePlan.targets.filter((target) => !held"],
["drop: held ones","ended.includes(target.key) && !held.includes(target.key) && !counted(target.key)","ended.includes(target.key) && !counted(target.key)"],
["drop: counted ones","ended.includes(target.key) && !held.includes(target.key) && !counted(target.key)","ended.includes(target.key) && !held.includes(target.key)"],
["wait: landed ignored",R,R.replace("landed || ","")],
["wait: every plan as landed","landed = entry.closePlan !== undefined && entry.outcome === undefined;","landed = entry.closePlan !== undefined;"],
["wait: no-plan entry as landed","landed = entry.closePlan !== undefined && entry.outcome === undefined;","landed = entry.outcome === undefined;"],
["wait: seen ones",R,R.replace("!seen.has(key) && ","")],
["wait: ended ones",R,R.replace("!ended.includes(key) && ","")],
["wait: present ones",R,R.replace(" && !present.has(key)","")],
["wait: not admitted",R,R.replace("entry.allowedAddKeys.includes(key) && ","")],
["in flight: only not-applied","(stored.outcome === 'not-applied' || stored.closePlan !== undefined)\n","stored.outcome === 'not-applied'\n"],
["in flight: only plans","(stored.outcome === 'not-applied' || stored.closePlan !== undefined)\n","stored.closePlan !== undefined\n"],
]
miss=[x[0] for x in L if src.count(x[1])!=1]
print(len(L),'not exactly once:',miss)
json.dump(L,open(S+'/qa/mut952c.json','w'),ensure_ascii=False)
