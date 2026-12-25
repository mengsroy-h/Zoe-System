// lists every call that opens/closes a window, moves the page or the focus AFTER an await / inside a then / timer of the same function
import { readFileSync } from 'node:fs'; import { execSync } from 'node:child_process'; import { createRequire } from 'node:module';
const root = process.argv[2]; const require = createRequire(root + '/package.json'); const ts = require('typescript');
const files = execSync(`rg --files ${root}/src -g '*.ts' -g '*.tsx'`).toString().trim().split('\n');
const UI = /^(openModalHelper|closeModal|openViewListModal|setModalDisplay|focusField|switchAppPage|open[A-Z]\w*Modal|close[A-Z]\w*Modal|setEntryScanMode|closeAllModals)$/;
for (const f of files) {
    const src = ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const fnOf = (n) => { while (n && !ts.isFunctionLike(n)) n = n.parent; return n; };
    const nameOf = (n) => { let p = n; while (p) { if ((ts.isFunctionDeclaration(p) || ts.isMethodDeclaration(p)) && p.name) return p.name.getText(); if (ts.isVariableDeclaration(p) && p.parent.parent.parent && ts.isSourceFile(p.parent.parent.parent)) return p.name.getText(); p = p.parent; } return '?'; };
    const visit = (n) => {
        if (ts.isCallExpression(n)) {
            const name = ts.isIdentifier(n.expression) ? n.expression.text : ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : '';
            if (UI.test(name)) {
                const why = []; let fn = fnOf(n);
                const awaited = (scope) => { let hit = 0; const w = (m) => { if (m.pos >= n.pos) return; if (m !== scope && ts.isFunctionLike(m)) return; if (ts.isAwaitExpression(m) && m.end <= n.pos) hit = src.getLineAndCharacterOfPosition(m.getStart()).line + 1; ts.forEachChild(m, w); }; ts.forEachChild(scope, w); return hit; };
                let hops = 0; while (fn && hops++ < 6) {
                    const a = awaited(fn); if (a) { why.push('await@' + a); }
                    const p = fn.parent; if (p && ts.isCallExpression(p)) { const q = p.expression.getText().split('.').pop().slice(0, 30); if (/^(then|catch|finally|setTimeout|requestAnimationFrame|armLateCommit|withPriceOperationLock|notifyIfSlow)$/.test(q)) why.push(q); }
                    fn = fnOf(fn.parent);
                }
                if (why.length) console.log(f.replace(root + '/src/', '') + ':' + (src.getLineAndCharacterOfPosition(n.getStart()).line + 1) + '  ' + nameOf(n) + '  ' + n.getText().replace(/\s+/g, ' ').slice(0, 90) + '   <- ' + [...new Set(why)].join(', '));
            }
        }
        ts.forEachChild(n, visit);
    }; visit(src);
}
