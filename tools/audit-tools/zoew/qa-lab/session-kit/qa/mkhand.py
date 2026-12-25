# mkhand.py <PR head sha> "<A932 sentence>" : write HANDOFF.md of the lab branch from my work notes and the present state
import re,sys
S='/tmp/claude-0/s/055719161725/scratchpad'; raw=open(S+'/qa/summary-raw.md',encoding='utf-8').read()
sec=lambda a,b: raw[raw.index(a):raw.index(b)]
two=sec('## 2. Key Technical Concepts','## 3. Files and Code Sections'); three=sec('## 3. Files and Code Sections','## 4. Errors and fixes')
four=sec('## 4. Errors and fixes','## 5. Problem Solving'); five=sec('## 5. Problem Solving','### Handover facts gathered in this window'); seven=sec('## 7. Pending Tasks','## 8. Current Work')
g=three.index('### Git state (now)'); a932=three.index('### A932 —'); a930=three.index('### What A930 + A927 repair contain')
keepA=three[a932:a930]; keepA=keepA[:keepA.index('**Tests**')]+'\n'; res=three[three.index('**Known residuals to record**'):]; res=res[:res.index('\n')]
three=three[:g]+keepA.replace(' (app code, in work)',' (done)')+res.replace('**Known residuals to record**','**Known residuals (also in HISTORY)**')+'\n\n'+three[a930:]
seven=seven[seven.index('**The whole work that the other account must finish:**'):]
cons=raw[raw.index('### Standing constraints to keep'):raw.index('## 2. Key Technical Concepts')]
keep=[l for l in cons.split('\n') if l.startswith('- ') or l.startswith('  `')]
drop=('- Designated branch','- Date now','- Harness repeatedly','- **Removal safety check**','- Do not spawn subagents','- Network:','- Privacy (verbatim)','- GitHub only through')
cons='\n'.join(l for l in keep if not l.startswith(drop))
extra="""- Public repository, private people: never write the owner's e-mail, tokens or shop data in a file, commit, comment or outside request. Fake data only; no writes to real Supabase, Netlify, Sentry or ZTO, also not through connected tools.
- Follow your own session's system rules for the designated branch, commit trailers, GitHub access and removals; the lines about them below are how the earlier session worked."""
head=open(S+'/qa/hand-head.md',encoding='utf-8').read(); state=open(S+'/qa/hand-state.md',encoding='utf-8').read().replace('@HEAD@',sys.argv[1]).replace('@A932@',sys.argv[2])
out=head+'\n'+state+'\n## 2. Rules this work kept\n\n'+extra+'\n'+cons+'\n\n'+two.replace('## 2. Key Technical Concepts','## 3. Key technical facts (measured or read in the code)')+three.replace('## 3. Files and Code Sections','## 4. Files, labs and scripts')+four.replace('## 4. Errors and fixes','## 5. Errors made and lessons')+five.replace('## 5. Problem Solving','## 6. Results, open questions, and what was left on purpose')+'## 7. The same list with the old task numbers (section 1 is newer)\n\n'+seven
out=out.replace(S,'$S').replace('hunmengsroy','<owner e-mail name>')
out=re.sub(r'\n- \*\*User feedback\*\*:[^\n]*','',out)
bad=re.findall(r'[\w.+-]+@(?:gmail|outlook|yahoo)[\w.]*|gh[pousr]_[A-Za-z0-9]{20,}|eyJhbGciOi[\w.-]{20,}',out); assert not bad,bad
open(S+'/pr510/tools/audit-tools/zoew/qa-lab/session-kit/HANDOFF.md','w',encoding='utf-8').write(out); print(len(out),'characters',len(out.encode()),'bytes'); print('\n'.join(h[:100] for h in re.findall(r'^#+ .*$',out,re.M)))
