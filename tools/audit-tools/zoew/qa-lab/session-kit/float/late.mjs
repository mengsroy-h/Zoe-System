import { createRequire } from 'node:module';
const require = createRequire('/tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW/package.json');
const ts = require('typescript'); const root = '/tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW';
const cfg = ts.getParsedCommandLineOfConfigFile(root + '/tsconfig.app.json', {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} });
const program = ts.createProgram(cfg.fileNames, cfg.options); const ck = program.getTypeChecker();
const thenable = (n) => { const t = ck.getTypeAtLocation(n); if (t.flags & ts.TypeFlags.Any) return false; const parts = t.isUnion() ? t.types : [t]; return parts.some((x) => x.getProperty && x.getProperty('then')); };
const fnOf = (n) => { let p = n.parent; while (p && !ts.isFunctionLike(p) && !ts.isSourceFile(p)) p = p.parent; return p; };
for (const sf of program.getSourceFiles()) { if (!sf.fileName.includes('/ZoeW/src/')) continue; const rel = sf.fileName.split('/ZoeW/src/')[1];
    const at = (n) => rel + ':' + (sf.getLineAndCharacterOfPosition(n.getStart()).line + 1);
    const visit = (n) => {
        if (ts.isVariableDeclaration(n) && n.initializer && ts.isIdentifier(n.name) && !ts.isAwaitExpression(n.initializer) && !ts.isArrowFunction(n.initializer) && !ts.isFunctionExpression(n.initializer) && thenable(n.initializer)) {
            const f = fnOf(n), sym = ck.getSymbolAtLocation(n.name); const uses = [], waits = [];
            const walk = (m) => { if (ts.isIdentifier(m) && m !== n.name && ck.getSymbolAtLocation(m) === sym) uses.push(m); if (ts.isAwaitExpression(m) && m.getStart() > n.end && fnOf(m) === f) waits.push(m); ts.forEachChild(m, walk); }; walk(f);
            const first = uses.sort((a, b) => a.getStart() - b.getStart())[0]; const before = first ? waits.filter((w) => w.end < first.getStart()) : waits;
            if (!first || before.length || fnOf(first) !== f) console.log((first ? before.length ? 'AWAIT-BEFORE' : 'IN-CLOSURE  ' : 'NEVER-USED  ') + ' ' + at(n) + '  ' + n.getText().replace(/\s+/g, ' ').slice(0, 130) + (first ? '  → ' + at(first).split(':')[1] : ''));
        }
        ts.forEachChild(n, visit);
    }; visit(sf);
}
