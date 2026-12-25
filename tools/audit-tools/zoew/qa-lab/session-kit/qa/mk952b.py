import json
S='/tmp/claude-0/s/055719161725/scratchpad'
src=open(S+'/pr510/ZoeW/src/domain/pickup.ts',encoding='utf-8').read()
D="""ended.includes(target.key) && !held.includes(target.key) && !counted(target.key)), resumeIsCurrent)) return;"""
L=[
["complete group dropped","return own?.changes && own.found.size === own.changes ?","return own?.changes ?"],
["closed receipt: closedAt","&& barcode.isClosed === true && proof.closedAt === barcode.closedAt;\n        }).map","&& barcode.isClosed === true;\n        }).map"],
["owed: nothing","const owed = pickupClosedReceiptKeys(stored, truth.history, truth.trash).filter((key) => stored.keys.includes(key));","const owed: string[] = [];"],
["owed: foreign keys","const owed = pickupClosedReceiptKeys(stored, truth.history, truth.trash).filter((key) => stored.keys.includes(key));","const owed = pickupClosedReceiptKeys(stored, truth.history, truth.trash);"],
["in flight: closes and reopens do not wait","(stored.outcome === 'not-applied' || stored.closePlan !== undefined)\n","stored.outcome === 'not-applied'\n"],
["in flight: only unfinished counts wait","(stored.outcome === 'not-applied' || stored.closePlan !== undefined)\n","(stored.outcome === 'not-applied' || stored.closePlan !== undefined && stored.pickupDone !== true)\n"],
["in flight: closes only","(stored.outcome === 'not-applied' || stored.closePlan !== undefined)\n","(stored.outcome === 'not-applied' || stored.closePlan?.desiredClosed === true)\n"],
["reopen: re-added money missing","marks.filter((mark) => mark.closed && !counted(mark.key)).map((mark) => mark.key)]]\n","[]]]\n"],
["reopen: ordinary mirror","const groups: any[] = settled && !stored.closePlan.desiredClosed\n","const groups: any[] = false\n"],
["drop: unlanded too","if (planned && landed && !resetChanged && !stored.closePlan.desiredClosed && !await dropEndedCollected(","if (planned && !resetChanged && !stored.closePlan.desiredClosed && !await dropEndedCollected("],
["drop: after a Reset","if (planned && landed && !resetChanged && !stored.closePlan.desiredClosed && !await dropEndedCollected(","if (planned && landed && !stored.closePlan.desiredClosed && !await dropEndedCollected("],
["drop: closes too","if (planned && landed && !resetChanged && !stored.closePlan.desiredClosed && !await dropEndedCollected(","if (planned && landed && !resetChanged && !await dropEndedCollected("],
["drop: not ended",D,D.replace("ended.includes(target.key) && ","")],
["drop: held ones",D,D.replace(" && !held.includes(target.key)","")],
["drop: counted ones",D,D.replace(" && !counted(target.key)","")],
["drop: open ones","stored.closePlan.targets.filter((target) => target.closed\n                    && ended","stored.closePlan.targets.filter((target) => true\n                    && ended"],
["held: only the own row","const held = itemId ? pickupCollectedKeys(itemId, stored.keys, truth.history, truth.trash, !transitionUnknown) : [];","const held = itemId ? pickupCollectedKeys(itemId, stored.keys, truth.history, truth.trash, false) : [];"],
["held: unknown looks everywhere","const held = itemId ? pickupCollectedKeys(itemId, stored.keys, truth.history, truth.trash, !transitionUnknown) : [];","const held = itemId ? pickupCollectedKeys(itemId, stored.keys, truth.history, truth.trash, true) : [];"],
]
miss=[x[0] for x in L if src.count(x[1])!=1]
print(len(L),'not exactly once:',miss)
json.dump(L,open(S+'/qa/mut952b.json','w'),ensure_ascii=False)
