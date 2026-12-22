/**
 * **ផែនទីទៅប្រភពពិត** (`audit-source-map.json`) ៖ checker វាស់ឯកសារដែល build បង្កើត (`app.js` · `sw.js` ·
 * `components.js` · `style.css` · `index.html` prerender · `assets/*.js`) ដែល **គ្មានក្នុង project** ➜ លេខបន្ទាត់
 * របស់វាមិនជួយអ្នកកែទេ។ ផែនទីនេះភ្ជាប់បន្ទាត់នីមួយៗទៅ `ZoeW/src/…:<បន្ទាត់>` ពិត ហើយកត់កន្លែងប្រកាសនៃ
 * function · ថេរ · វាលឃ្លាំង · id · class ➜ `tools/audit-tools/source-locator.js` អានវាពេល checker រាយការណ៍កំហុស។
 *
 * ⛔ ផែនទីមកពីការតាមដានតួអក្សរ (`TracedText`) ឬ source map របស់ esbuild/Vite ➜ មិនមែនការស្វែងរកអត្ថបទ។ ករណីលើកលែង
 *    តែមួយ ៖ `index.html` (លទ្ធផលនៃការគូរ) ➜ បន្ទាត់ភ្ជាប់តាម id · class · អត្ថបទរបស់ធាតុ។
 */
import { createHash } from 'node:crypto';
import { SourceMap } from 'node:module';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ZOEW = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../ZoeW');
const ts = createRequire(path.join(ZOEW, 'package.json'))('typescript');

export function createSourceMap() {
    const files = [];
    const hashes = [];
    const sources = [];
    const byName = new Map();
    const views = {};
    const names = Object.create(null);
    const ids = Object.create(null);
    const classes = Object.create(null);
    const texts = new Map();

    const fileOf = (rel) => {
        const id = byName.get(rel);
        if (id === undefined) throw new Error('audit-source-map ៖ ឯកសារមិនទាន់ចុះបញ្ជី ' + rel);
        return id;
    };
    const note = (table, key, at) => {
        const list = table[key] || (table[key] = []);
        if (!list.some((old) => old[0] === at[0] && old[1] === at[1])) list.push(at);
    };

    /** ចុះបញ្ជីឯកសារប្រភព និងកន្លែងប្រកាសឈ្មោះទាំងអស់ក្នុងវា (`[ឯកសារ, បន្ទាត់, 1 = function]`) */
    const addFile = (rel, source) => {
        const id = files.length;
        files.push(rel);
        sources.push(source.split('\n'));
        hashes.push(createHash('sha1').update(source.replace(/\r\n/g, '\n')).digest('hex').slice(0, 12));
        byName.set(rel, id);
        if (rel.endsWith('.css')) {
            const bare = source.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
            bare.split('\n').forEach((line, i) => {
                if (/^\s*[\w-]+\s*:[^{]*;?\s*$/.test(line)) return;
                for (const m of line.matchAll(/([.#])(-?[A-Za-z_][\w-]*)/g)) note(m[1] === '#' ? ids : classes, m[2], [id, i + 1]);
            });
            return;
        }
        if (!/\.tsx?$/.test(rel)) return;
        const sf = ts.createSourceFile(rel, source, ts.ScriptTarget.Latest, true, rel.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
        const at = (node, isFunction) => {
            const where = [id, sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1];
            return isFunction ? where.concat(1) : where;
        };
        const nested = [];
        const visit = (node, depth) => {
            if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) {
                if (depth === 0) note(names, node.name.text, at(node.name, true)); else nested.push([node.name.text, at(node.name, true)]);
            }
            if (ts.isVariableStatement(node)) {
                for (const d of node.declarationList.declarations) {
                    if (!ts.isIdentifier(d.name)) continue;
                    const fn = d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer));
                    if (depth === 0) note(names, d.name.text, at(d.name, fn)); else if (fn) nested.push([d.name.text, at(d.name, true)]);
                }
            }
            if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'createStore' && node.arguments.length > 1 &&
                ts.isObjectLiteralExpression(node.arguments[1])) {
                for (const p of node.arguments[1].properties) if (p.name && ts.isIdentifier(p.name)) note(names, p.name.text, at(p.name));
            }
            if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && node.initializer) {
                const strings = [];
                const collect = (n) => { if (ts.isStringLiteralLike(n)) strings.push(n); else ts.forEachChild(n, collect); };
                collect(node.initializer);
                if (node.name.text === 'id') for (const s of strings) note(ids, s.text, at(s));
                if (node.name.text === 'className') for (const s of strings) for (const c of s.text.split(/\s+/).filter(Boolean)) note(classes, c, at(s));
            }
            if ((ts.isJsxText(node) || ts.isStringLiteralLike(node)) && node.text.trim().length > 3) {
                const text = node.text.replace(/\s+/g, ' ').trim();
                const start = ts.isJsxText(node) ? node.pos + (node.text.length - node.text.trimStart().length) : node.getStart(sf);
                const list = texts.get(text) || [];
                list.push([id, sf.getLineAndCharacterOfPosition(start).line + 1]);
                texts.set(text, list);
            }
            const inner = depth + (ts.isFunctionLike(node) || ts.isBlock(node) ? 1 : 0);
            ts.forEachChild(node, (child) => visit(child, inner));
        };
        visit(sf, 0);
        for (const [name, where] of nested) if (!names[name]) note(names, name, where);
    };

    /** segment ៖ `[បន្ទាត់ចាប់ផ្តើមក្នុងទិដ្ឋភាព, ឯកសារ, [បន្ទាត់ប្រភព…]]` (0 = គ្មានប្រភព) */
    const addSegment = (view, from, rel, lines) => {
        (views[view] || (views[view] = [])).push([from, fileOf(rel), lines]);
    };

    /** source map ស្តង់ដារ ➜ បន្ទាត់ប្រភពរបស់បន្ទាត់នីមួយៗ (តួអក្សរដំបូងដែលមិនមែនចន្លោះ) */
    const linesFromMap = (code, map) => {
        const sm = new SourceMap(typeof map === 'string' ? JSON.parse(map) : map);
        return code.split('\n').map((line, i) => {
            const col = line.search(/\S/);
            if (col < 0) return 0;
            const entry = sm.findEntry(i, col);
            return entry && entry.originalLine !== undefined && entry.generatedLine === i ? entry.originalLine + 1 : 0;
        });
    };

    /** `index.html` prerender ៖ ធាតុ ➜ JSX ដែលគូរវា (id ➜ អត្ថបទ ➜ class) */
    const addMarkup = (view, html, rootLine, headRel) => {
        const only = (list) => (list && list.length === 1 ? list[0] : null);
        const rows = html.split('\n');
        const closing = [];
        const shipped = sources[fileOf(headRel)];
        let head = 0;
        const segs = [];
        rows.forEach((row, i) => {
            const inRoot = i + 1 > rootLine.start && i + 1 < rootLine.end;
            if (!inRoot) {
                const text = row.trim();
                if (!text) return;
                let found = shipped.findIndex((l, k) => k >= head && l.trim() === text);
                if (found < 0) found = shipped.findIndex((l) => l.trim().startsWith(text.slice(0, 24)));
                if (found >= 0) { head = found; segs.push([i + 1, headRel, [found + 1]]); }
                return;
            }
            const idAt = /\sid="([^"]+)"/.exec(row);
            const tag = /^\s*<([a-z][\w-]*)/.exec(row);
            const own = idAt && (ids[idAt[1]] || []).filter((a) => files[a[0]].endsWith('.tsx'));
            let at = own && own.length ? own[0] : null;
            if (!at) {
                const text = row.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
                at = only(texts.get(text));
            }
            if (!at) for (const c of ((/\sclass="([^"]+)"/.exec(row) || [])[1] || '').split(/\s+/).filter(Boolean)) {
                at = only((classes[c] || []).filter((a) => files[a[0]].endsWith('.tsx')));
                if (at) break;
            }
            const depth = row.length - row.trimStart().length;
            while (closing.length && closing[closing.length - 1].depth >= depth) closing.pop();
            if (!at && closing.length) at = closing[closing.length - 1].at;
            if (at && tag) closing.push({ depth, at });
            if (at) segs.push([i + 1, files[at[0]], [at[1]]]);
        });
        for (const [from, rel, lines] of segs) addSegment(view, from, rel, lines);
        return segs.length;
    };

    return {
        addFile, addSegment, addMarkup, linesFromMap,
        lineOf: (rel, line) => sources[fileOf(rel)][line - 1],
        views, names, ids, classes, files,
        toJSON: () => ({ version: 1, files, hashes, views, names, ids, classes })
    };
}

/** source map របស់ bundle Vite ➜ ទម្រង់តូច (គ្មាន `sourcesContent`) ដែលផ្លូវប្រភពជា `ZoeW/…` */
export function compactBundleMap(map, assetDir) {
    return {
        version: 3, names: map.names, mappings: map.mappings,
        sources: map.sources.map((s) => {
            const full = path.posix.normalize(path.posix.join(assetDir, s || ''));
            const cut = full.search(/(?:^|\/)(src|node_modules|public)\//);
            return cut < 0 ? full : 'ZoeW/' + full.slice(cut).replace(/^\//, '');
        })
    };
}
