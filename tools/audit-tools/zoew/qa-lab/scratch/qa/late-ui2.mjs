// transitive version: which functions open a window / move focus / change page (directly or through others), and who calls them after a wait
import { readFileSync } from 'node:fs'; import { execSync } from 'node:child_process'; import { createRequire } from 'node:module';
const root = process.argv[2]; const require = createRequire(root + '/package.json'); const ts = require('typescript');
const files = execSync(`rg --files ${root}/src -g '*.ts' -g '*.tsx'`).toString().trim().split('\n');
const BASE = new Set(['openModalHelper', 'setModalDisplay', 'focusField', 'switchAppPage', 'alert', 'confirm']);
const fns = new Map(); const srcs = [];
const nameOfCall = (n) => ts.isIdentifier(n.expression) ? n.expression.text : ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : '';
for (const f of files) { const src = ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS); srcs.push([f, src]);
    const add = (name, node) => { const calls = new Set(); const w = (m) => { if (ts.isCallExpression(m)) calls.add(nameOfCall(m)); ts.forEachChild(m, w); }; w(node); fns.set(name, { calls, f }); };
    ts.forEachChild(src, (n) => { if (ts.isFunctionDeclaration(n) && n.name && n.body) add(n.name.text, n.body); if (ts.isVariableStatement(n)) for (const d of n.declarationList.declarations) if (d.initializer && ts.isFunctionLike(d.initializer)) add(d.name.getText(), d.initializer); }); }
const moves = new Map([...BASE].map((b) => [b, b])); let grew = true;
while (grew) { grew = false; for (const [n, x] of fns) if (!moves.has(n)) for (const c of x.calls) if (moves.has(c) && (BASE.has(c) || fns.has(c))) { moves.set(n, c); grew = true; break; } }
const path = (n) => { const l = [n]; while (!BASE.has(l[l.length - 1]) && l.length < 8) l.push(moves.get(l[l.length - 1])); return l.join('>'); };
if (process.argv[3] === 'count') { console.log(moves.size + ' functions move the screen'); process.exit(); }
for (const [f, src] of srcs) {
    const fnOf = (n) => { while (n && !ts.isFunctionLike(n)) n = n.parent; return n; };
    const nameOf = (n) => { let p = n, best = '?'; while (p) { if ((ts.isFunctionDeclaration(p)) && p.name) best = p.name.getText(); else if (ts.isVariableDeclaration(p) && p.initializer && ts.isFunctionLike(p.initializer) && best === '?') best = p.name.getText(); p = p.parent; } return best; };
    const visit = (n) => { if (ts.isCallExpression(n)) { const name = nameOfCall(n); if (moves.has(name) && !/^(alert|confirm)$/.test(name) && (BASE.has(name) || fns.has(name))) { const why = []; let fn = fnOf(n);
        const awaited = (scope) => { let hit = 0; const w = (m) => { if (m.pos >= n.pos) return; if (m !== scope && ts.isFunctionLike(m)) return; if (ts.isAwaitExpression(m) && m.end <= n.pos) hit = src.getLineAndCharacterOfPosition(m.getStart()).line + 1; ts.forEachChild(m, w); }; ts.forEachChild(scope, w); return hit; };
        let hops = 0; while (fn && hops++ < 6) { const a = awaited(fn); if (a) why.push('await@' + a); const p = fn.parent; if (p && ts.isCallExpression(p)) { const q = p.expression.getText().split('.').pop().slice(0, 30); if (/^(then|catch|finally|setTimeout|requestAnimationFrame|armLateCommit|withPriceOperationLock|notifyIfSlow|withTimeout)$/.test(q)) why.push(q); } fn = fnOf(fn.parent); }
        if (why.length) console.log(f.replace(root + '/src/', '') + ':' + (src.getLineAndCharacterOfPosition(n.getStart()).line + 1) + '  ' + nameOf(n) + '  ' + path(name) + '   <- ' + [...new Set(why)].join(', ')); } }
        ts.forEachChild(n, visit); }; visit(src); }
