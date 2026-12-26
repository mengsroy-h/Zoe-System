// mgone.cjs <measure root> <guard file> <env> <index…> : build single money mutations like money-guardian and run one guard on each
const fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process');
const [, , ROOT, guard, env, ...idx] = process.argv; const acorn = require('/tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW/node_modules/acorn');
const src = fs.readFileSync('/tmp/claude-0/s/055719161725/scratchpad/pr510/tools/audit-tools/money-guardian-test.js', 'utf8'); const ast = acorn.parse(src, { ecmaVersion: 'latest' });
const n = ast.body.find((x) => x.type === 'VariableDeclaration' && x.declarations.some((d) => d.id.name === 'MUTATIONS')); const all = eval('(' + src.slice(n.declarations[0].init.start, n.declarations[0].init.end) + ')');
const SRC = fs.readFileSync(path.join(ROOT, 'ZoeW/app.js'), 'utf8');
for (const i of idx.map(Number)) { const m = all[i]; const views = JSON.parse(fs.readFileSync(path.join(ROOT, 'ZoeW/audit-module-views.json'), 'utf8')); if (SRC.split(m.from).length !== 2) { console.log(i, 'NOT APPLICABLE'); continue; }
  const owner = Object.keys(views).filter((k) => views[k].includes(m.from)); if (owner.length !== 1) { console.log(i, 'owners', owner); continue; } views[owner[0]] = views[owner[0]].replace(m.from, m.to);
  const dir = fs.mkdtempSync(path.join('/tmp/claude-0/s/055719161725/scratchpad/qa/mg', 'm' + i + '-')); fs.mkdirSync(path.join(dir, 'ZoeW')); fs.writeFileSync(path.join(dir, 'ZoeW/app.js'), SRC.replace(m.from, m.to)); fs.writeFileSync(path.join(dir, 'ZoeW/audit-module-views.json'), JSON.stringify(views));
  fs.copyFileSync(path.join(ROOT, 'firebase-database.rules.json'), path.join(dir, 'firebase-database.rules.json'));
  const r = spawnSync('node', [path.join(ROOT, 'tools/audit-tools', guard)], { env: { ...process.env, [env]: dir }, encoding: 'utf8', cwd: ROOT, timeout: 110000 }); const out = r.stdout + r.stderr;
  console.log(i, 'exit', r.status, m.name.slice(0, 80)); console.log(out.split('\n').filter((l) => /❌|FAIL/.test(l)).slice(0, 6).join('\n').slice(0, 1200)); }
