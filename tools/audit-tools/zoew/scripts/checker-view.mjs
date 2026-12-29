/**
 * **ទិដ្ឋភាពអត្ថបទសម្រាប់ checker** ៖ សាង `app.js` ដែលមានរូបរាងដូច `app.js` ដើម ពីប្រភព TypeScript
 * ពិត — សម្រាប់ checker ក្នុង `tools/audit-tools/` ដែលស្រង់ function · ថេរ · ប្លុកកូដ **តាមអត្ថបទ** ចូល `vm`។
 *
 * ⛔ ឯកសារនេះ **មិនដែលរត់** (`index.html` ផ្ទុក build របស់ Vite) — វាជាអត្ថបទសម្រាប់វាស់ប៉ុណ្ណោះ។
 *
 * ការប្តូរទាំងអស់ **ជាមេកានិច** ហើយ **មិនបន្ថែម/ដកតក្កវិជ្ជា** ៖
 *
 *   ១. **លុបតែ syntax របស់ type** ពីអត្ថបទដើម (`: T` · `as T` · `!` · `<T>` · `interface` · `type` ·
 *      `import type`) — តួអក្សរផ្សេងទៀត **ដដែលបេះបិទ** (quote · ជួរ · `if (x) return y;` មួយជួរ)។
 *      ⛔ ផ្ទៀងផ្ទាត់ **token ទល់ token** ជាមួយ `stripTypeScriptTypes()` របស់ Node (អ្នកលុប type ឯករាជ្យ)
 *      ➜ ខុសមួយ token ➜ បោះកំហុស (មិនមែនទិដ្ឋភាពខុសដោយស្ងាត់)។
 *   ២. `import.meta.env.*` ➜ តម្លៃដែល Vite ជំនួសពេល build ផលិតកម្ម (`PROD` · `DEV` · `MODE` · `VITE_*`)។
 *   ៣. ដក comment (`app.js` ដើមគ្មាន comment — ច្បាប់ ៣) · ដក `import`/`export` (ពាក្យ `export ` តែប៉ុណ្ណោះ)។
 *   ៤. `<ឃ្លាំង>.<វាល>` ➜ `<វាល>` សម្រាប់តែ state ដើម (`runtime/generated-state.json`) — ឃ្លាំងជា Proxy ដែល
 *      សរសេរ/អានវាលដដែល។
 *   ៥. indent +៤ (App ដើមជា script កម្រិតកំពូល indent ៤) — លើកលែងជួរក្នុង template literal។
 *   ៦. **ស្រទាប់ចូល DOM របស់ React ➜ សមមូលដើម** (`VIEW_OVERRIDES`) ៖ `elementOf(name)` ➜
 *      `document.getElementById(name)` (ឈ្មោះ ref = id របស់ធាតុ — `refSelectorsFromJsx()` ផ្ទៀងផ្ទាត់ពី JSX
 *      ពិត ហើយធាតុដែលគ្មាន id ប្រើ selector ពិតរបស់វា) · `commitNow()`/`renderNow()` ➜ ទទេ (App ដើមកែ
 *      DOM ផ្ទាល់ ➜ គ្មានអ្វីត្រូវ «ចុះ») · ស្ថានភាពប្រអប់ (`core/modals.ts`) ➜ `style.display` · `data-close` ·
 *      `data-nodismiss` របស់ធាតុ (អ្វីដែល `<Modal>` គូរ)។ ⛔ មានតែ function ទាំងនេះ — តក្កវិជ្ជាអាជីវកម្មមិនប៉ះ។
 */
import ts from 'typescript';
import * as acorn from 'acorn';
import { stripTypeScriptTypes } from 'node:module';

function colonBefore(src, at) {
    let i = at - 1;
    while (i >= 0 && /\s/.test(src[i])) i--;
    if (src[i] === ':') return i;
    if (src[i] === '?' ) return i;
    return -1;
}

/** ជួរអក្សរ (start · end) ដែលត្រូវលុប — syntax របស់ type តែប៉ុណ្ណោះ */
function typeRanges(sf, src) {
    const ranges = [];
    const add = (a, b) => { if (b > a) ranges.push([a, b]); };
    const wholeStatement = (node) => {
        let end = node.getEnd();
        if (src[end] === '\n') end++;
        let start = node.getStart(sf);
        while (start > 0 && (src[start - 1] === ' ' || src[start - 1] === '\t')) start--;
        add(start, end);
    };
    const annotation = (typeNode, extraStartNode) => {
        const c = colonBefore(src, typeNode.getStart(sf));
        if (c < 0) throw new Error('រក `:` មុន type មិនឃើញ ៖ ' + sf.fileName + ':' + sf.getLineAndCharacterOfPosition(typeNode.getStart(sf)).line);
        let start = c;
        if (extraStartNode) start = Math.min(start, extraStartNode.getStart(sf));
        add(start, typeNode.getEnd());
    };
    const typeParams = (list) => {
        if (!list || !list.length) return;
        let a = list.pos - 1;
        while (src[a] !== '<') a--;
        let b = list.end;
        while (src[b] !== '>') b++;
        add(a, b + 1);
    };
    const visit = (node) => {
        if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) { wholeStatement(node); return; }
        if (ts.isImportDeclaration(node) && node.importClause && node.importClause.isTypeOnly) { wholeStatement(node); return; }
        if (ts.isExportDeclaration(node) && node.isTypeOnly) { wholeStatement(node); return; }
        if (ts.isImportSpecifier(node) && node.isTypeOnly) {
            let a = node.getStart(sf);
            let b = node.getEnd();
            while (src[b] === ' ') b++;
            if (src[b] === ',') { b++; while (src[b] === ' ') b++; }
            else { while (a > 0 && src[a - 1] === ' ') a--; if (src[a - 1] === ',') a--; }
            add(a, b);
            return;
        }
        if (ts.isFunctionDeclaration(node) && !node.body) { wholeStatement(node); return; }
        if (node.modifiers) {
            for (const m of node.modifiers) {
                if (m.kind === ts.SyntaxKind.DeclareKeyword) { wholeStatement(node); return; }
                if ([ts.SyntaxKind.PrivateKeyword, ts.SyntaxKind.PublicKeyword, ts.SyntaxKind.ProtectedKeyword,
                    ts.SyntaxKind.ReadonlyKeyword, ts.SyntaxKind.AbstractKeyword, ts.SyntaxKind.OverrideKeyword].includes(m.kind)) {
                    let b = m.getEnd();
                    while (src[b] === ' ') b++;
                    add(m.getStart(sf), b);
                }
            }
        }
        if (ts.isEnumDeclaration(node) || ts.isModuleDeclaration(node)) {
            throw new Error('syntax TypeScript ដែលលុបមិនបាន (enum/namespace) ៖ ' + sf.fileName);
        }
        if (ts.isParameter(node) && ts.isIdentifier(node.name) && node.name.text === 'this') {
            // parameter `this: T` មានតែក្នុង TypeScript ➜ លុបទាំងមូល (បូក comma ខាងក្រោយ)
            let b = node.getEnd();
            while (src[b] === ' ') b++;
            if (src[b] === ',') { b++; while (src[b] === ' ') b++; }
            add(node.getStart(sf), b);
            return;
        }
        if ((ts.isParameter(node) || ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) && node.type) {
            annotation(node.type, ts.isParameter(node) ? node.questionToken : undefined);
        } else if (ts.isParameter(node) && node.questionToken) {
            add(node.questionToken.getStart(sf), node.questionToken.getEnd());
        }
        if ((ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) && node.exclamationToken) {
            add(node.exclamationToken.getStart(sf), node.exclamationToken.getEnd());
        }
        if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) ||
            ts.isMethodDeclaration(node) || ts.isGetAccessor(node) || ts.isSetAccessor(node))) {
            if (node.type) annotation(node.type);
            typeParams(node.typeParameters);
        }
        if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
            typeParams(node.typeParameters);
            for (const h of node.heritageClauses || []) {
                if (h.token === ts.SyntaxKind.ImplementsKeyword) {
                    let a = h.getStart(sf);
                    while (src[a - 1] === ' ') a--;
                    add(a, h.getEnd());
                }
            }
        }
        if ((ts.isCallExpression(node) || ts.isNewExpression(node) || ts.isTaggedTemplateExpression(node) ||
            ts.isExpressionWithTypeArguments(node)) && node.typeArguments) typeParams(node.typeArguments);
        if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
            add(node.expression.getEnd(), node.getEnd());
        }
        if (ts.isNonNullExpression(node)) add(node.getEnd() - 1, node.getEnd());
        if (ts.isTypeAssertionExpression(node)) add(node.getStart(sf), node.expression.getStart(sf));
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return ranges;
}

/**
 * អត្ថបទដែល **ចងចាំទីតាំងដើម** ៖ `pos[i]` = ទីតាំងតួអក្សរទី i ក្នុងឯកសារប្រភព។ រាល់ការប្តូរឆ្លងកាត់ `edit()` ➜ ផែនទី
 * បន្ទាត់ (`lineMap()`) មកពីការតាមដានពិត មិនមែនការទាយ ➜ checker ប្រាប់ `ZoeW/src/…:<បន្ទាត់>` ត្រឹមត្រូវ។
 */
export class TracedText {
    constructor(source) {
        this.source = source;
        this.text = source;
        this.pos = new Int32Array(source.length);
        for (let i = 0; i < source.length; i++) this.pos[i] = i;
    }

    /** `[ចាប់ផ្តើម, ចប់, អត្ថបទជំនួស?]` ៖ ជួរដែលជាន់គ្នារួមគ្នា · អត្ថបទជំនួសទទួលទីតាំងនៃកន្លែងដែលវាជំនួស */
    edit(edits) {
        if (!edits.length) return this;
        edits.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
        const { text, pos } = this;
        const kept = [];
        const slices = [];
        let size = 0;
        let at = 0;
        const keep = (from, to) => { if (to > from) { kept.push(text.slice(from, to)); slices.push(pos.subarray(from, to)); size += to - from; } };
        for (const [a, b, replacement] of edits) {
            if (b < at || (b === at && a < b)) continue;
            keep(at, a);
            if (replacement) {
                kept.push(replacement);
                slices.push(new Int32Array(replacement.length).fill(a < pos.length ? pos[a] : this.source.length));
                size += replacement.length;
            }
            at = b;
        }
        keep(at, text.length);
        const next = new Int32Array(size);
        let to = 0;
        for (const part of slices) { next.set(part, to); to += part.length; }
        this.text = kept.join('');
        this.pos = next;
        return this;
    }

    replace(re, replacement) {
        re.lastIndex = 0;
        return this.edit([...this.text.matchAll(re)].map((m) => [m.index, m.index + m[0].length, typeof replacement === 'function' ? replacement(...m) : replacement]));
    }

    /** បន្ទាត់ក្នុងប្រភព (ចាប់ពី ១) របស់បន្ទាត់នីមួយៗក្នុងអត្ថបទ · បន្ទាត់ទទេ ➜ 0 */
    lineMap() {
        const starts = [0];
        for (let i = 0; i < this.source.length; i++) if (this.source[i] === '\n') starts.push(i + 1);
        const lineOf = (offset) => {
            let low = 0;
            let high = starts.length - 1;
            while (low < high) {
                const mid = (low + high + 1) >> 1;
                if (starts[mid] <= offset) low = mid; else high = mid - 1;
            }
            return low + 1;
        };
        const out = [];
        let at = 0;
        for (const line of this.text.split('\n')) {
            const first = line.search(/\S/);
            out.push(first < 0 ? 0 : lineOf(this.pos[at + first]));
            at += line.length + 1;
        }
        return out;
    }
}

function tokens(code) {
    const out = [];
    for (const t of acorn.tokenizer(code, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true })) {
        out.push(t.type.label + ':' + String(t.value && t.value.pattern !== undefined ? '/' + t.value.pattern + '/' + t.value.flags : t.value));
    }
    // ⛔ comma ខាងចុងមុន `}` `)` `]` គ្មានន័យ (ឧ. `import { a, type B }` ➜ Node ទុក `a, }`) ➜ ធ្វើឲ្យស្មើ
    return out.filter((t, i) => !(t === ',:undefined' && /^[})\]]:/.test(out[i + 1] || '')));
}

/** លុប syntax របស់ type ដោយរក្សាអត្ថបទផ្សេងទៀតដដែល — ផ្ទៀងផ្ទាត់ token ទល់ token ជាមួយ Node */
export function eraseTypes(tsSource, fileName) {
    return eraseTypesTraced(tsSource, fileName).text;
}

function eraseTypesTraced(tsSource, fileName) {
    const sf = ts.createSourceFile(fileName, tsSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const traced = new TracedText(tsSource).edit(typeRanges(sf, tsSource));
    const js = traced.text;
    const mine = tokens(js);
    const node = tokens(stripTypeScriptTypes(tsSource, { mode: 'strip' }));
    const n = Math.max(mine.length, node.length);
    for (let i = 0; i < n; i++) {
        if (mine[i] !== node[i]) {
            throw new Error('eraseTypes ៖ token ខុសពី stripTypeScriptTypes ក្នុង ' + fileName + ' (token ' + i + ' ៖ ' + mine[i] + ' ≠ ' + node[i] + ')');
        }
    }
    return traced;
}

const VITE_ENV = { PROD: 'true', DEV: 'false', SSR: 'false', MODE: '"production"', BASE_URL: '"./"' };

function replaceImportMetaEnv(traced) {
    traced.replace(/import\.meta\.env\.([A-Za-z_$][\w$]*)/g, (m, key) => (key in VITE_ENV ? VITE_ENV[key] : 'undefined'));
    if (/import\.meta/.test(traced.text)) throw new Error('checker-view ៖ `import.meta` ដែលមិនស្គាល់នៅសល់');
}

function removeComments(traced) {
    const ranges = [];
    acorn.parse(traced.text, { ecmaVersion: 'latest', sourceType: 'module', onComment: (block, text, start, end) => ranges.push([start, end]) });
    traced.edit(ranges);
    // ជួរដែលនៅសល់តែ whitespace ក្រោយដក comment ➜ ដក · whitespace ខាងចុងជួរ ➜ ដក
    traced.replace(/[ \t]+$/gm, '');
    traced.replace(/(?<=\n\n)\n+/g, '');
}

function stripModuleSyntax(traced, fileName) {
    const js = traced.text;
    const sf = ts.createSourceFile(fileName, js, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const ranges = [];
    for (const st of sf.statements) {
        if (ts.isImportDeclaration(st) || ts.isExportDeclaration(st) || ts.isExportAssignment(st)) {
            let end = st.getEnd();
            if (js[end] === '\n') end++;
            ranges.push([st.getStart(sf), end]);
            continue;
        }
        const mods = ts.canHaveModifiers(st) ? ts.getModifiers(st) : undefined;
        for (const m of mods || []) {
            if (m.kind === ts.SyntaxKind.ExportKeyword || m.kind === ts.SyntaxKind.DefaultKeyword) {
                let end = m.getEnd();
                while (js[end] === ' ') end++;
                ranges.push([m.getStart(sf), end]);
            }
        }
    }
    traced.edit(ranges);
}

function indentOutsideTemplates(traced, fileName) {
    const js = traced.text;
    const sf = ts.createSourceFile(fileName, js, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const spans = [];
    const visit = (n) => {
        if (ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n)) spans.push([n.getStart(sf), n.getEnd()]);
        ts.forEachChild(n, visit);
    };
    visit(sf);
    const inside = (at) => spans.some(([a, b]) => at > a && at < b);
    const indents = [];
    let at = 0;
    for (const line of js.split('\n')) {
        if (line.length && !inside(at)) indents.push([at, at, '    ']);
        at += line.length + 1;
    }
    indents.push([js.length, js.length, '\n']);
    traced.edit(indents);
}

/** module មួយ ➜ អត្ថបទក្នុងទិដ្ឋភាព */
/**
 * វង់ក្រចកដែល type erasure បន្សល់ ៖ `(navigator.onLine as boolean) === false` ➜ `(navigator.onLine) === false`។
 * App ដើមសរសេរ `navigator.onLine === false` ➜ checker ដែលស្វែងរកទម្រង់នោះរកមិនឃើញ។ ដកវង់ក្រចកជុំវិញ
 * **identifier / member chain សុទ្ធ** (គ្មានការហៅ) ⛔ ហើយផ្ទៀងផ្ទាត់ថា AST (acorn ដោយគ្មាន `preserveParens`)
 * **ដូចគ្នាបេះបិទ** មុន/ក្រោយ ➜ វាប្តូរតែការសរសេរ មិនមែនអត្ថន័យ។
 */
function unwrapRedundantParens(traced, fileName) {
    const js = traced.text;
    const opts = { ecmaVersion: 'latest', sourceType: 'module' };
    const simple = (n) => n.type === 'Identifier' || n.type === 'ThisExpression'
        || (n.type === 'MemberExpression' && !n.optional && (!n.computed || n.property.type === 'Literal') && simple(n.object));
    const ranges = [];
    const visit = (n) => {
        if (!n || typeof n.type !== 'string') return;
        if (n.type === 'ParenthesizedExpression' && simple(n.expression)) {
            ranges.push([n.start, n.start + 1], [n.end - 1, n.end]);
        }
        for (const k of Object.keys(n)) {
            const v = n[k];
            if (Array.isArray(v)) v.forEach(visit);
            else if (v && typeof v === 'object' && typeof v.type === 'string') visit(v);
        }
    };
    visit(acorn.parse(js, Object.assign({ preserveParens: true }, opts)));
    if (!ranges.length) return;
    const out = traced.edit(ranges).text;
    const shape = (src) => JSON.stringify(acorn.parse(src, opts), (k, v) => (k === 'start' || k === 'end' || k === 'raw' ? undefined : v));
    if (shape(out) !== shape(js)) throw new Error('unwrapRedundantParens ៖ AST ប្តូរក្នុង ' + fileName);
}

/**
 * ទិដ្ឋភាព **script** (គ្មាន module · គ្មាន indent) ៖ `src/sw/sw.ts` ➜ `sw.js` ដែលអានបាន។ `defines` ៖ `{ __X__: 'literal JS' }`
 * ជំនួស identifier ដូច `define` របស់ esbuild (ការជំនួសតាមអក្សរ លើព្រំដែនពាក្យ)។
 */
export function scriptViewTraced(tsSource, fileName, defines) {
    const traced = eraseTypesTraced(tsSource, fileName);
    unwrapRedundantParens(traced, fileName);
    for (const [name, value] of Object.entries(defines || {})) {
        const re = new RegExp('\\b' + name + '\\b', 'g');
        if (!re.test(traced.text)) throw new Error('scriptView ៖ រក ' + name + ' មិនឃើញក្នុង ' + fileName);
        traced.replace(re, value);
    }
    removeComments(traced);
    return traced.replace(/^\s+/g, '');
}

export function scriptView(tsSource, fileName, defines) {
    return scriptViewTraced(tsSource, fileName, defines).text;
}

export function moduleViewTraced(tsSource, fileName) {
    const traced = eraseTypesTraced(tsSource, fileName);
    unwrapRedundantParens(traced, fileName);
    replaceImportMetaEnv(traced);
    removeComments(traced);
    stripModuleSyntax(traced, fileName);
    traced.replace(/^\n+/g, '');
    indentOutsideTemplates(traced, fileName);
    return traced;
}

export function moduleView(tsSource, fileName) {
    return moduleViewTraced(tsSource, fileName).text;
}

/** `<ឃ្លាំង>.<វាល>` ➜ `<វាល>` សម្រាប់តែ state ដើម */
export function aliasStateFields(text, stateGroups) {
    const storeOf = Object.fromEntries(Object.entries(stateGroups).flatMap(([store, fields]) => fields.map((f) => [f.name, store])));
    const stores = [...new Set(Object.values(storeOf))];
    const aliasRe = new RegExp('(?<![\\w$.])(' + stores.join('|') + ')\\.([A-Za-z_$][\\w$]*)\\b', 'g');
    let count = 0;
    const out = text.replace(aliasRe, (m, store, field) => {
        if (storeOf[field] !== store) return m;
        count++;
        return field;
    });
    const left = [...out.matchAll(aliasRe)].filter((m) => storeOf[m[2]] === m[1]);
    if (left.length) throw new Error('checker-view ៖ `<ឃ្លាំង>.<វាល>` នៅសល់ ' + left.length);
    // `must(fb, 'fb')` = ការអាន `fb` ដដែល + បោះកំហុសដែលមានឈ្មោះពេលវាជា null ➜ checker ឃើញ `fb.update(` ដូចការអានផ្ទាល់
    const read = out.replace(/(?<![\w$.])must\(([A-Za-z_$][\w$]*), (["'])\1\2\)/g, (m, field) => (storeOf[field] || field === 'appLocalStore' || field === 'appSessionStore' ? field : m));
    return { text: read, count };
}

/** ជំនួសតួ function កម្រិតកំពូល `name` ក្នុងអត្ថបទ module (ត្រូវមានពិតម្តងគត់) */
export function overrideFunction(text, name, replacement, originals) {
    const [start, end, body] = overrideEdit(text, name, replacement, originals);
    return text.slice(0, start) + body + text.slice(end);
}

export function overrideEdit(text, name, replacement, originals) {
    const re = new RegExp('^(    )(async )?function ' + name + '\\s*\\(', 'm');
    const m = re.exec(text);
    if (!m) throw new Error('checker-view ៖ រក function ' + name + ' មិនឃើញ (override)');
    const open = text.indexOf('{', text.indexOf(')', m.index));
    let depth = 0;
    let end = -1;
    for (let i = open; i < text.length; i++) {
        if (text[i] === '{') depth++;
        else if (text[i] === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
    }
    if (end < 0) throw new Error('checker-view ៖ តួ function ' + name + ' មិនបិទ');
    if (re.exec(text.slice(end))) throw new Error('checker-view ៖ function ' + name + ' មាន ២ ដង');
    if (originals) originals.push(text.slice(m.index, end));
    return [m.index, end, '    ' + replacement];
}

/**
 * ឈ្មោះ ref ➜ selector ពិត ពី JSX ៖ ធាតុដែលមាន `id="<ឈ្មោះ>"` ➜ `getElementById` (លំនាំដើម) ·
 * ផ្សេងពីនេះ ➜ `#<id>` ឬ `.<class>` ពិតរបស់ធាតុដែលចង ref · រកមិនឃើញ ➜ បោះកំហុស (មិនទាយ)។
 */
export function refSelectorsFromJsx(refNames, tsxSources) {
    const all = tsxSources.join('\n');
    const selectors = {};
    for (const name of refNames) {
        if (new RegExp('id="' + name + '"').test(all)) continue;
        const bind = new RegExp('<([a-z]+)\\b([^>]*?)ref=\\{refTo\\(\'' + name + '\'\\)\\}', 's').exec(all);
        if (!bind) throw new Error('checker-view ៖ ref `' + name + '` គ្មាន id ហើយរកធាតុដែលចងមិនឃើញ');
        const attrs = bind[2];
        const id = /\bid="([^"]+)"/.exec(attrs);
        const cls = /\bclassName="([^" ]+)/.exec(attrs) || /\bclassName=\{[^}]*?'([a-z-]+)/.exec(attrs);
        selectors[name] = id ? '#' + id[1] : cls ? '.' + cls[1] : null;
    }
    return selectors;
}

/**
 * ⛔ `let <វាល> = <តម្លៃដំបូង>;` កម្រិតកំពូល សម្រាប់ state ដើមនីមួយៗ (`generated-state.json`) ៖ `app.js` ដើម
 *    ប្រកាស state ជា `let` កម្រិតកំពូល ហើយ checker ស្រង់ការប្រកាសទាំងនោះ (`^ *let <ឈ្មោះ> = …$`) ចូល `vm`។
 *    ក្នុង App React វាជាវាលរបស់ឃ្លាំង (`createStore(…, { <វាល>: <តម្លៃ> })`) ➜ ការប្រកាសសាងពី **object literal
 *    ពិត** នៃឃ្លាំង (អត្ថបទតម្លៃដំបូងដដែលបេះបិទ) ➜ `aliasStateFields()` ធ្វើឲ្យ `<ឃ្លាំង>.<វាល>` = `<វាល>` រួចហើយ។
 *    ⛔ វាលដែលរកមិនឃើញក្នុង literal ➜ បោះកំហុស (មិនទាយតម្លៃ)។
 */
export function stateDeclarations(stateModuleView, stateGroups, offsets) {
    const ast = acorn.parse(stateModuleView, { ecmaVersion: 'latest', sourceType: 'script' });
    const inits = {};
    const starts = {};
    const visit = (node) => {
        if (!node || typeof node.type !== 'string') return;
        if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'createStore' &&
            node.arguments[0] && node.arguments[0].type === 'Literal' && node.arguments[1] && node.arguments[1].type === 'ObjectExpression') {
            const store = node.arguments[0].value;
            for (const prop of node.arguments[1].properties) {
                if (prop.type !== 'Property' || prop.key.type !== 'Identifier') continue;
                inits[store + '.' + prop.key.name] = stateModuleView.slice(prop.value.start, prop.value.end);
                starts[store + '.' + prop.key.name] = prop.start;
            }
        }
        for (const key of Object.keys(node)) {
            const v = node[key];
            if (Array.isArray(v)) v.forEach(visit);
            else if (v && typeof v.type === 'string') visit(v);
        }
    };
    visit(ast);
    const lines = [];
    for (const [store, fields] of Object.entries(stateGroups)) {
        for (const f of fields) {
            const init = inits[store + '.' + f.name];
            if (init === undefined) throw new Error('checker-view ៖ រកតម្លៃដំបូងរបស់ ' + store + '.' + f.name + ' មិនឃើញ');
            lines.push('    let ' + f.name + ' = ' + init.replace(/\n\s*/g, ' ') + ';');
            if (offsets) offsets.push(starts[store + '.' + f.name]);
        }
    }
    return lines.join('\n') + '\n';
}
