import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { uiState } from '../../../../ZoeW/src/core/state';
import { THEME_PREF_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { normalizeThemePref, storedThemePref, themeIsDark } from '../../../../ZoeW/src/core/theme-pref';
import { listenThemeChanges, setThemePreference } from '../../../../ZoeW/src/ui/theme';
import { createLifecycleScope } from '../../../../ZoeW/src/platform/lifecycle-scope';
import { statusBarLayerSignature } from '../../../../ZoeW/src/app/lifecycle/native-shell';
import { lookupAction } from '../../../../ZoeW/src/core/action-registry';
import { ACTION_ALLOWLIST } from '../../../../ZoeW/src/core/runtime';
import { SideDrawer } from '../../../../ZoeW/src/app/components/SideDrawer';
import { DocumentEffects } from '../../../../ZoeW/src/app/components/shell/DocumentEffects';
import '../../../../ZoeW/src/app/flush';
import { mount, step, unmount } from './native/react-harness';

/*
 * Dark mode (ម្ចាស់គម្រោងស្នើ ៖ ☰ ➜ ឧបករណ៍ ➜ «🎨 រូបរាង» ៖ តាមទូរស័ព្ទ · ភ្លឺ · ងងឹត)
 *
 * ១. ការសម្រេច ៖ គ្មានតម្លៃ/តម្លៃខូច/storage បិទ ➜ «តាមទូរស័ព្ទ» · ជម្រើសរស់លើឧបករណ៍ (`zoew_theme_v1`) ·
 *    «តាមទូរស័ព្ទ» ដើរតាម `prefers-color-scheme` ភ្លាមៗ · ផ្ទាំងផ្សេង (storage event) ដើរតាម។
 * ២. `boot-flags.js` ដាក់ `data-theme` **មុន** stylesheet ដោយសម្រេចដូច App (គ្មានការភ្លឹបពណ៌ស)។
 * ៣. ពណ៌ងងឹតរស់តែក្នុង `@media screen` ➜ ការបោះពុម្ព (PDF · ស្លាក) នៅភ្លឺជានិច្ច។
 * ៤. ⛔ រាល់ច្បាប់ CSS ដែលមានពណ៌សរសេរផ្ទាល់ (ឬប្រើពណ៌ប៊ូតុងជាពណ៌អក្សរ) ក្នុង `app.css` · `react-root.css`
 *    ត្រូវមាន **ការសម្រេចងងឹត** ៖ ច្បាប់ជាន់ក្នុង `theme-dark.css` ឬហេតុផលក្នុង `KEEP` ➜ ពណ៌ថ្មីដែលភ្លេចមិនរអិលចូល។
 * ៥. កម្រិតពន្លឺ (WCAG AA ≥ 4.5) វាស់លើ token ងងឹតពិត រួមទាំងផ្ទៃថ្លា (tint) លាយលើកាត។
 */

const STYLES = path.resolve(__dirname, '../../../../ZoeW/src/styles');
const PUBLIC = path.resolve(__dirname, '../../../../ZoeW/public');
const read = (f: string) => fs.readFileSync(path.join(STYLES, f), 'utf8');
const DARK_PREFIX = ':root[data-theme="dark"]';

let systemDark = false;
const mqListeners = new Set<(e: any) => void>();
const mediaQuery = () => ({
    get matches() { return systemDark; },
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_t: string, fn: (e: any) => void) => { mqListeners.add(fn); },
    removeEventListener: (_t: string, fn: (e: any) => void) => { mqListeners.delete(fn); },
    addListener: (fn: (e: any) => void) => { mqListeners.add(fn); },
    removeListener: (fn: (e: any) => void) => { mqListeners.delete(fn); },
    dispatchEvent: () => true
});
const flipSystem = (dark: boolean) => { systemDark = dark; for (const fn of [...mqListeners]) fn({ matches: dark }); };

beforeEach(() => {
    localStorage.clear();
    systemDark = false;
    mqListeners.clear();
    vi.stubGlobal('matchMedia', vi.fn(mediaQuery));
    window.matchMedia = vi.fn(mediaQuery) as any;
    uiState.themePref = 'system';
    uiState.themeDark = false;
});
afterEach(() => { unmount(); document.body.innerHTML = ''; delete document.documentElement.dataset.theme; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('ការសម្រេច ៖ តាមទូរស័ព្ទ ដើរតាមប្រព័ន្ធ · ភ្លឺ/ងងឹត បង្ខំ · តម្លៃខូច ➜ តាមទូរស័ព្ទ', () => {
    expect([themeIsDark('system', true), themeIsDark('system', false), themeIsDark('light', true), themeIsDark('dark', false)])
        .toEqual([true, false, false, true]);
    expect(['dark', 'light', 'system', 'Dark', '', null, undefined, '1'].map(normalizeThemePref))
        .toEqual(['dark', 'light', 'system', 'system', 'system', 'system', 'system', 'system']);
    expect(storedThemePref()).toBe('system');
    localStorage.setItem(THEME_PREF_KEY, 'dark');
    expect(storedThemePref()).toBe('dark');
    const blocked = { getItem: () => { throw new Error('blocked'); } } as unknown as Storage;
    expect([storedThemePref(blocked), storedThemePref(null)]).toEqual(['system', 'system']);
});

it('☰ ➜ ឧបករណ៍ ➜ «រូបរាង» ៖ ចុច ងងឹត/ភ្លឺ/តាមទូរស័ព្ទ ➜ state · `<html data-theme>` · storage · aria-checked', () => {
    mount(<><DocumentEffects /><SideDrawer /></>);
    const tools = document.getElementById('drawerGroupBodyTools')!;
    const opt = (id: string) => document.getElementById(id)!;
    expect(tools.contains(opt('themePrefDark'))).toBe(true);
    expect(tools.firstElementChild!.contains(opt('themePrefSystem'))).toBe(true);
    const snap = () => ({ pref: uiState.themePref, dark: uiState.themeDark, html: document.documentElement.dataset.theme,
        stored: localStorage.getItem(THEME_PREF_KEY), checked: ['themePrefSystem', 'themePrefLight', 'themePrefDark'].filter((id) => opt(id).getAttribute('aria-checked') === 'true') });
    expect(snap()).toEqual({ pref: 'system', dark: false, html: 'light', stored: null, checked: ['themePrefSystem'] });
    step(() => { opt('themePrefDark').click(); });
    expect(snap()).toEqual({ pref: 'dark', dark: true, html: 'dark', stored: 'dark', checked: ['themePrefDark'] });
    step(() => { opt('themePrefLight').click(); });
    expect(snap()).toEqual({ pref: 'light', dark: false, html: 'light', stored: 'light', checked: ['themePrefLight'] });
    systemDark = true;
    step(() => { opt('themePrefSystem').click(); });
    expect(snap()).toEqual({ pref: 'system', dark: true, html: 'dark', stored: null, checked: ['themePrefSystem'] });
});

it('តាមទូរស័ព្ទ ដើរតាមការប្តូរ Dark mode របស់ប្រព័ន្ធភ្លាមៗ · ជម្រើសបង្ខំមិនរើ · ផ្ទាំងផ្សេងដើរតាម · scope ដកវិញ', () => {
    const scope = createLifecycleScope();
    listenThemeChanges(scope);
    flipSystem(true);
    expect(uiState.themeDark).toBe(true);
    flipSystem(false);
    expect(uiState.themeDark).toBe(false);
    setThemePreference('light');
    flipSystem(true);
    expect({ pref: uiState.themePref, dark: uiState.themeDark }).toEqual({ pref: 'light', dark: false });
    localStorage.setItem(THEME_PREF_KEY, 'dark');
    window.dispatchEvent(new StorageEvent('storage', { key: THEME_PREF_KEY, newValue: 'dark' }));
    expect({ pref: uiState.themePref, dark: uiState.themeDark }).toEqual({ pref: 'dark', dark: true });
    localStorage.removeItem(THEME_PREF_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect({ pref: uiState.themePref, dark: uiState.themeDark }).toEqual({ pref: 'system', dark: true });
    scope.dispose();
    expect(mqListeners.size).toBe(0);
});

it('ការសរសេរ storage បាត់ ៖ ជម្រើសនៅតែអនុវត្តក្នុងវគ្គនេះ ហើយការប្តូរប្រព័ន្ធមិនត្រឡប់វាទៅ «តាមទូរស័ព្ទ»', () => {
    const scope = createLifecycleScope();
    listenThemeChanges(scope);
    setThemePreference('dark');
    localStorage.removeItem(THEME_PREF_KEY);
    flipSystem(true);
    flipSystem(false);
    expect({ pref: uiState.themePref, dark: uiState.themeDark }).toEqual({ pref: 'dark', dark: true });
    scope.dispose();
});

it('សកម្មភាព `setThemePreference` មានក្នុង ACTION_REGISTRY និងកញ្ចក់ ACTION_ALLOWLIST', () => {
    expect(typeof lookupAction('setThemePreference')).toBe('function');
    expect(ACTION_ALLOWLIST).toContain('setThemePreference');
});

it('APK ៖ ការប្តូរពណ៌ប្តូរហត្ថលេខាស្រទាប់ status bar ➜ ពណ៌ icon status/navigation bar ត្រូវវាស់ឡើងវិញ', () => {
    uiState.themeDark = false;
    const light = statusBarLayerSignature();
    uiState.themeDark = true;
    expect(statusBarLayerSignature()).not.toBe(light);
});

it('`boot-flags.js` ដាក់ `data-theme` មុន stylesheet ដោយសម្រេចដូច App គ្រប់ករណី (គ្មានការភ្លឹបពណ៌ស)', () => {
    const src = fs.readFileSync(path.join(PUBLIC, 'boot-flags.js'), 'utf8');
    const html = fs.readFileSync(path.resolve(PUBLIC, '../index.html'), 'utf8');
    expect(html.indexOf('boot-flags.js')).toBeGreaterThan(-1);
    const rows: any[] = [];
    for (const stored of [null, 'system', 'light', 'dark', 'bogus']) {
        for (const sys of [false, true]) {
            localStorage.clear();
            if (stored !== null) localStorage.setItem(THEME_PREF_KEY, stored);
            systemDark = sys;
            delete document.documentElement.dataset.theme;
            new Function(src)();
            rows.push({ stored, sys, got: document.documentElement.dataset.theme, want: themeIsDark(normalizeThemePref(stored), sys) ? 'dark' : 'light' });
        }
    }
    expect(rows.filter((r) => r.got !== r.want)).toEqual([]);
    delete (window as any).matchMedia;
    delete document.documentElement.dataset.theme;
    expect(() => new Function(src)()).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe('light');
});

/* ---------- CSS ---------- */

interface CssRule { selectors: string[]; decls: [string, string][]; media: string[] }

function parseCss(text: string): CssRule[] {
    const src = text.replace(/\/\*[\s\S]*?\*\//g, '');
    const rules: CssRule[] = [];
    const stack: { kind: 'at' | 'rule' | 'frames'; prelude: string }[] = [];
    let buf = '';
    for (let i = 0; i < src.length; i++) {
        const ch = src[i];
        if (ch === '{') {
            const prelude = buf.trim();
            buf = '';
            const inFrames = stack.some((s) => s.kind === 'frames');
            if (prelude.startsWith('@')) stack.push({ kind: /^@(-webkit-)?keyframes/.test(prelude) ? 'frames' : 'at', prelude });
            else stack.push({ kind: inFrames ? 'frames' : 'rule', prelude });
        } else if (ch === '}') {
            const top = stack.pop();
            if (top && top.kind === 'rule') {
                const decls = buf.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
                    const at = d.indexOf(':');
                    return [d.slice(0, at).trim().toLowerCase(), d.slice(at + 1).trim()] as [string, string];
                });
                rules.push({ selectors: splitSelectors(top.prelude), decls, media: stack.filter((s) => s.kind === 'at').map((s) => s.prelude) });
            }
            buf = '';
        } else buf += ch;
    }
    return rules;
}

function splitSelectors(prelude: string): string[] {
    const out: string[] = [];
    let depth = 0, cur = '';
    for (const ch of prelude) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

const COLOR_PROPS = /^(color|background|background-color|background-image|border|border-(top|right|bottom|left)|border(-(top|right|bottom|left))?-color|box-shadow|outline|outline-color|fill|stroke|text-decoration-color|caret-color|accent-color)$/;
const LITERAL_COLOR = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|\b(white|black)\b/i;
const FILL_TOKEN_AS_TEXT = /var\(--(action-primary|action-danger|action-success|action-warning|primary|danger|warning)\)/;

function needsDarkDecision(rule: CssRule): boolean {
    if (rule.media.some((m) => /\bprint\b/.test(m) && !/\bscreen\b/.test(m))) return false;
    return rule.decls.some(([p, v]) => (COLOR_PROPS.test(p) && LITERAL_COLOR.test(v)) || (p === 'color' && FILL_TOKEN_AS_TEXT.test(v)));
}

/* ការសម្រេច «មិនប្តូរពណ៌ក្នុងងងឹត» — ម្នាក់ៗមានហេតុផល ⛔ ធាតុងាប់ (selector លែងមានពណ៌) ធ្លាក់ */
const KEEP_PATTERNS: [RegExp, string][] = [
    [/^#pdfExportPrintArea\b/, 'ផ្ទៃបោះពុម្ព PDF ៖ ក្រដាសសជានិច្ច'],
    [/^\.zto-sync-bc rect$|^\.zto-sync-bc-wrap$/, 'barcode ក្នុងរបា «មិនទាន់បិទ» ៖ បន្ទាត់ខ្មៅលើផ្ទៃស ដើម្បីស្កេនពីអេក្រង់'],
    [/^(#video-container|\.zoom-slider-wrap|\.zoom-slider-wrap span|\.torch-toggle-btn|\.camera-close-btn)$/, 'ផ្ទាំងកាមេរ៉ា ៖ ខ្មៅ/ថ្លាលើវីដេអូរួចហើយ'],
    [/^#ztoPalmSignModal \.palm-sign-(frame|camera-idle|camera-retry)$/, 'ផ្ទាំងកាមេរ៉ា Sign ៖ លើវីដេអូ'],
    [/^\.hardware-scanner-box (label|input|input:focus)$|^\.upload-fallback-row \.file-upload-btn(:active)?$|^\.batch-scan-status$/, 'ក្នុងប្រអប់ស្កេន Barcode ដែលងងឹតរួចហើយក្នុងពណ៌ភ្លឺ'],
    [/^(\.hardware-scanner-box|#video-container|\.zoom-slider-wrap) :focus-visible$/, 'ខ្សែ focus ពណ៌សលើផ្ទៃងងឹត (ប្រអប់ស្កេន · កាមេរ៉ា)'],
    [/^\.brand-logo$|^\.boot-splash-logo$/, 'Logo ក្រហមរបស់ហាង ៖ អត្តសញ្ញាណម៉ាក មិនប្តូរ'],
    [/^\.ptr-indicator\.ready \.ptr-spinner$/, 'spinner សលើរង្វង់ក្រហម (PTR)'],
    [/^\.(mode-remove-btn\.active|locker-cell\.current|locker-custom-row button|trash-restore-btn|trash-purge-btn|si-step|si-btn-danger|date-filter-btn\.active|btn-submit-barcode|search-box button|file-upload-btn|call-btn|fix-phone-btn|btn-toggle-bc-close|batch-scan-stop|scan-queue-go|scan-queue-open|drawer-toggle\.is-on \.drawer-toggle-state)$|^#permission-box button$/,
        'អក្សរសលើប៊ូតុងពណ៌ ៖ fill ងងឹតនៅ ≥ 4.5 (វាស់ក្នុងតេស្តកម្រិតពន្លឺ)'],
    [/^\.(close-btn|btn-toggle-bc-close)\.(is-close-action|is-reopen-action|is-signed-lock)$|^\.trash-restore-btn\.is-zto-final$/, 'អក្សរសលើប៊ូតុង បិទ/បើក/សោ'],
    [/^\.(app-update-refresh|app-update-dismiss|app-lock-submit|toast-success|toast-warn|toast-error|notify-refresh-btn|notify-new-tag|nav-bell-badge|app-crash-reload|terms-gate-agree|terms-gate-leave)$/, 'អក្សរសលើប៊ូតុង/ស្លាកពណ៌'],
    [/^#activationModal \.modal-btns \.activation-(primary|confirm)$|^#configModal \.cfg-scan-btn$/, 'អក្សរសលើប៊ូតុងពណ៌'],
    [/^\.btn-(confirm|info|skip|danger|success|warning)$|^\.btn-primary-action$/, 'អក្សរសលើប៊ូតុងពណ៌ និងស្រមោល glow ពណ៌ដដែល'],
    [/^(\.health-advice)?\.health-(ok|warn|bad)$|^\.mrep-note$/, 'ស៊ុមថ្លា rgba ៖ មើលឃើញលើផ្ទៃទាំង ២'],
    [/^#configModal \.cfg-link-card\.cfg-(fb|sb)( \.cfg-link-card-btn)?$|^#configModal #firebaseConfigInput$|^#configModal \.cfg-supabase$|^#configModal:has\(\.cfg-(fb|sb)\.is-on\) #configSaveBtn$/,
        'ពណ៌ម៉ាក Firebase/Supabase ៖ fill ថ្លា · ស៊ុម · ប៊ូតុងអក្សរងងឹតលើលឿង/បៃតង'],
    [/^\.status-dot\.offline$/, 'ចំណុចប្រផេះ #94a3b8 មើលឃើញលើផ្ទៃទាំង ២'],
    [/^\.scroll-thumb$/, 'របាររមូរប្រផេះថ្លា មើលឃើញលើផ្ទៃទាំង ២'],
    [/^\.terms-gate-confirm$/, 'ផ្ទៃងងឹតថ្លាពីក្រោយប្រអប់ «មិនយល់ព្រម» ៖ ដូចផ្ទៃពីក្រោយ .modal ក្នុងពណ៌ទាំង ២']
];

function darkOverrides(darkRules: CssRule[]): Set<string> {
    const out = new Set<string>();
    for (const r of darkRules) for (const s of r.selectors) {
        if (!s.startsWith(DARK_PREFIX)) continue;
        out.add(s.slice(DARK_PREFIX.length).replace(/^ /, ''));
    }
    return out;
}

it('ពណ៌ងងឹតរស់តែក្នុង `@media screen` ➜ ការបោះពុម្ពនៅភ្លឺ · theme-dark ត្រូវនាំចូលចុងក្រោយ', () => {
    const dark = parseCss(read('theme-dark.css'));
    const themed = dark.filter((r) => r.selectors.some((s) => s.includes('data-theme')));
    expect(themed.flatMap((r) => r.selectors).length).toBeGreaterThan(150);
    expect(themed.filter((r) => !r.media.some((m) => /^@media screen\b/.test(m))).flatMap((r) => r.selectors)).toEqual([]);
    expect(themed.flatMap((r) => r.selectors).filter((s) => !s.startsWith(DARK_PREFIX) && !s.startsWith(':where(' + DARK_PREFIX + ') :where('))).toEqual([]);
    const main = fs.readFileSync(path.resolve(STYLES, '../main.tsx'), 'utf8');
    const imports = [...main.matchAll(/^import '\.\/(styles\/[\w-]+\.css)';$/gm)].map((m) => m[1]);
    expect(imports[imports.length - 1]).toBe('styles/theme-dark.css');
});

it('⛔ រាល់ច្បាប់ពណ៌ក្នុង app.css · react-root.css មានការសម្រេចងងឹត (ជាន់ ឬ KEEP មានហេតុផល) · KEEP គ្មានធាតុងាប់', () => {
    const dark = darkOverrides(parseCss(read('theme-dark.css')));
    const missing: string[] = [];
    const keepUsed = new Set<number>();
    let seen = 0;
    for (const file of ['app.css', 'react-root.css']) {
        for (const rule of parseCss(read(file))) {
            if (!needsDarkDecision(rule)) continue;
            for (const sel of rule.selectors) {
                seen++;
                if (dark.has(sel)) continue;
                const k = KEEP_PATTERNS.findIndex(([re]) => re.test(sel));
                if (k !== -1) { keepUsed.add(k); continue; }
                missing.push(file + ' ៖ ' + sel);
            }
        }
    }
    expect(seen).toBeGreaterThan(200);
    expect(missing).toEqual([]);
    expect(KEEP_PATTERNS.filter((_, i) => !keepUsed.has(i)).map(([, why]) => why)).toEqual([]);
});

/*
 * ⛔ ការជាន់ selector មូលដ្ឋានក្នុងងងឹត (`:root[data-theme] .x` = specificity ៣) ឈ្នះលើ **ស្ថានភាព** របស់វាក្នុងពណ៌ភ្លឺ
 * (`.x.active` · `.x.current` · `.parent.is-on .x` = ២–៣) ➜ ស្ថានភាពបាត់ពណ៌ (វាស់ ៖ «ទាំងអស់» បាត់ពណ៌ខៀវ)។
 * រាល់ច្បាប់ភ្លឺដែលចាប់ធាតុដដែល (compound ចុងក្រោយ ⊇ compound របស់មូលដ្ឋាន) មានពណ៌ ហើយ specificity ≤ ច្បាប់ងងឹត
 * ត្រូវមានច្បាប់ងងឹតរបស់ខ្លួនដែរ។
 */
function lastCompound(sel: string): string[] {
    const parts = sel.replace(/\([^)]*\)/g, '()').split(/\s*[\s>+~]\s*/).filter(Boolean);
    return (parts[parts.length - 1] || '').match(/::[\w-]+|[.#][\w-]+|^[a-z][\w-]*/gi) || [];
}
function specificity(sel: string): number {
    const ids = (sel.match(/#[\w-]+/g) || []).length;
    const classes = (sel.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)(?!not\(|has\(|is\(|where\()[\w-]+/g) || []).length;
    const elements = (sel.replace(/\[[^\]]*\]/g, '').match(/(^|[\s>+~(])[a-z][\w-]*|::[\w-]+/gi) || []).length;
    return ids * 10000 + classes * 100 + elements;
}

it('⛔ ស្ថានភាព (.active · .current · .is-on …) របស់ selector ដែលជាន់ក្នុងងងឹត មិនបាត់ពណ៌', () => {
    const darkRules = parseCss(read('theme-dark.css'));
    const dark = darkOverrides(darkRules);
    const colorDecl = (r: CssRule) => r.decls.some(([p]) => COLOR_PROPS.test(p));
    const bases = [...dark].filter((d) => darkRules.some((r) => colorDecl(r) && r.selectors.includes(DARK_PREFIX + ' ' + d)));
    const lost = new Set<string>();
    for (const file of ['app.css', 'react-root.css']) {
        for (const rule of parseCss(read(file))) {
            if (!colorDecl(rule) || rule.media.some((m) => /\bprint\b/.test(m) && !/\bscreen\b/.test(m))) continue;
            for (const sel of rule.selectors) {
                if (dark.has(sel)) continue;
                const tail = lastCompound(sel);
                for (const base of bases) {
                    if (base === sel) continue;
                    const need = lastCompound(base);
                    if (!need.length || !need.every((t) => tail.includes(t))) continue;
                    if (tail.some((t) => t.startsWith('::')) !== need.some((t) => t.startsWith('::'))) continue;
                    if (!(base.match(/[.#][\w-]+/g) || []).every((t) => sel.includes(t))) continue;
                    if (specificity(sel) > specificity(base) && specificity(sel) <= specificity(DARK_PREFIX + ' ' + base)) lost.add(file + ' ៖ ' + sel + '  (ចាញ់ ' + base + ')');
                }
            }
        }
    }
    expect([...lost]).toEqual([]);
});

/* ---------- កម្រិតពន្លឺ (WCAG 2.x) ---------- */

type Rgba = [number, number, number, number];
function parseColor(v: string): Rgba {
    const hex = v.match(/^#([0-9a-f]{6})$/i);
    if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)).concat(1) as Rgba;
    const rgba = v.match(/^rgba?\(([^)]+)\)$/i);
    if (rgba) { const p = rgba[1].split(',').map((x) => parseFloat(x)); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
    if (v === '#ffffff' || v === 'white') return [255, 255, 255, 1];
    throw new Error('ពណ៌មិនស្គាល់ ៖ ' + v);
}
const over = (top: Rgba, base: Rgba): Rgba => [0, 1, 2].map((i) => top[i] * top[3] + base[i] * (1 - top[3])).concat(1) as Rgba;
const lum = (c: Rgba) => {
    const ch = c.slice(0, 3).map((x) => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};
const ratio = (a: Rgba, b: Rgba) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

it('កម្រិតពន្លឺ token ងងឹត ≥ 4.5 (អក្សរលើកាត/ផ្ទៃ/tint · អក្សរសលើប៊ូតុង) និងពណ៌ COD/DOD នៅខុសគ្នា', () => {
    const root = parseCss(read('theme-dark.css')).find((r) => r.selectors.includes(DARK_PREFIX))!;
    const t = Object.fromEntries(root.decls.filter(([p]) => p.startsWith('--')));
    const c = (name: string) => parseColor(t[name]);
    const white: Rgba = [255, 255, 255, 1];
    const surfaces = ['--body-bg', '--card-bg', '--surface-2', '--surface-3'];
    const texts = ['--text-main', '--text-muted', '--money-collected', '--money-pending', '--money-total', '--money-dod-collected', '--money-dod-pending',
        '--ink-blue', '--ink-red', '--ink-green', '--ink-amber', '--ink-purple', '--ink-orange', '--accent-blue', '--accent-purple', '--success'];
    const low: string[] = [];
    for (const s of surfaces) for (const x of texts) if (ratio(c(x), c(s)) < 4.5) low.push(x + ' / ' + s + ' = ' + ratio(c(x), c(s)).toFixed(2));
    for (const [bg, ink] of [['--tint-amber-bg', '--ink-amber'], ['--tint-green-bg', '--ink-green'], ['--tint-blue-bg', '--ink-blue'],
        ['--tint-purple-bg', '--ink-purple'], ['--tint-red-bg', '--ink-red'], ['--tint-orange-bg', '--ink-orange'], ['--tint-amber-bg', '--money-pending']]) {
        const blend = over(c(bg), c('--card-bg'));
        if (ratio(c(ink), blend) < 4.5) low.push(ink + ' / ' + bg + ' = ' + ratio(c(ink), blend).toFixed(2));
    }
    for (const fill of ['--action-primary', '--action-danger', '--action-success', '--action-warning', '--primary'])
        if (ratio(white, c(fill)) < 4.5) low.push('#fff / ' + fill + ' = ' + ratio(white, c(fill)).toFixed(2));
    expect(low).toEqual([]);
    expect(new Set(['--money-collected', '--money-pending', '--money-dod-collected', '--money-dod-pending'].map((n) => t[n].toLowerCase())).size).toBe(4);
});

it('⛔ style inline ក្នុង JSX មិនប្រើពណ៌ប៊ូតុងជាពណ៌អក្សរ (ងងឹតមិនអាចជាន់ inline) ➜ ប្រើ `--primary-text` · class', () => {
    const SRC = path.resolve(__dirname, '../../../../ZoeW/src');
    const files: string[] = [];
    const walk = (dir: string) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) walk(f); else if (/\.tsx$/.test(e.name)) files.push(f); } };
    walk(SRC);
    expect(files.length).toBeGreaterThan(50);
    const bad: string[] = [];
    let inlineTokens = 0;
    for (const f of files) {
        fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
            for (const m of line.matchAll(/\b(color|background(?:Color)?)\s*:\s*['"]([^'"]+)['"]/g)) {
                if (/var\(--/.test(m[2])) inlineTokens++;
                if ((m[1] === 'color' && FILL_TOKEN_AS_TEXT.test(m[2])) || /^#(fef3c7|fffbeb|f8fafc|f1f5f9|fff|ffffff)$/i.test(m[2])) bad.push(path.relative(SRC, f) + ':' + (i + 1) + ' ' + m[0]);
            }
        });
    }
    expect(inlineTokens).toBeGreaterThan(3);
    expect(bad).toEqual([]);
});

/* ---------- កម្រិតពន្លឺក្នុងពណ៌ភ្លឺ (A956) ---------- */
// lab `lightlook` (axe លើ App ពិត) ៖ ៧៥ កន្លែងក្រោម 4.5 ក្នុងពណ៌ភ្លឺ (សារជោគជ័យ 2.5 · «ភ្ជាប់ Server រួចរាល់» 2.5 · «✔️ ខល» 2.6 · ជួរយកហើយ 2.6 · ស្លាក Barcode 3.4)
// ➜ ពិបាកអានក្រោមពន្លឺថ្ងៃ។ `app.css` ជាប់សោ ➜ token និងច្បាប់ជាន់រស់ក្នុង `theme-dark.css` `:root` និង `react-root.css`។

type LightRule = { color?: string; bg?: string; opacity?: string };
function lightTheme(dark: Record<string, string> = {}) {
    const rules = ['app.css', 'react-root.css', 'theme-dark.css'].flatMap((file) => parseCss(read(file)))
        .filter((rule) => !rule.media.some((m) => /\bprint\b/.test(m) && !/\bscreen\b/.test(m)) && !rule.selectors.some((sel) => sel.includes('data-theme')));
    const tokens = Object.fromEntries(rules.filter((rule) => !rule.media.length && rule.selectors.includes(':root')).flatMap((rule) => rule.decls.filter(([p]) => p.startsWith('--'))));
    Object.assign(tokens, dark);
    const color = (value?: string): Rgba | null => {
        let v = String(value || '').replace(/!important/, '').trim();
        for (let m = v.match(/^var\((--[\w-]+)\)$/); m; m = v.match(/^var\((--[\w-]+)\)$/)) v = tokens[m[1]] || '';
        const short = v.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
        if (short) v = '#' + short.slice(1).map((c) => c + c).join('');
        return /^#[0-9a-f]{6}$|^rgba?\(|^white$/i.test(v) ? parseColor(v) : null;
    };
    const read1 = (rule: CssRule): LightRule => Object.fromEntries(rule.decls.flatMap(([p, v]) => p === 'color' ? [['color', v]] : /^background(-color)?$/.test(p) ? [['bg', v]] : p === 'opacity' ? [['opacity', v]] : []));
    const base = new Map<string, LightRule>(), looks = new Map<string, LightRule>();
    for (const rule of rules) for (const sel of rule.selectors) {
        const at = rule.media.join(' ');
        if (!at) base.set(sel, { ...base.get(sel), ...read1(rule) });
        else looks.set(at + ' ' + sel, { ...base.get(sel), ...looks.get(at + ' ' + sel), ...read1(rule) });
    }
    for (const [sel, look] of base) looks.set(sel, look);
    return { color, looks: [...looks].map(([at, look]) => ({ sel: at.replace(/^@.*\) /, ''), look })) };
}
const LIGHT_KEEP: [RegExp, string][] = [
    [/^\.locker-cell:active$/, 'ពណ៌ពេលម្រាមដៃកំពុងចុច ៖ លេខទូនៅអានបានមុន និងក្រោយ'],
    [/^\.drawer-toggle\.is-unsupported$/, 'មុខងារដែលឧបករណ៍គ្មាន ៖ ជួរស្រអាប់ដោយចេតនា (ធាតុអសកម្ម)'],
    [/^body\.perf-lite \.scan-line$/, 'បន្ទាត់ស្កេន ៖ មិនមែនអក្សរ'],
    [/^#ztoPalmSignModal \.palm-sign-thumb-empty$/, 'រូបតំណាង 📷 (aria-hidden) ៖ មិនមែនអក្សរ']
];

it('⛔ token អក្សរដែលមានពណ៌ពីរ (`--primary-text` · `--warning-text` …) ≥ 4.5 លើផ្ទៃងងឹតដែរ', () => {
    const { color } = lightTheme(Object.fromEntries(parseCss(read('theme-dark.css')).find((r) => r.selectors.includes(DARK_PREFIX))!.decls.filter(([p]) => p.startsWith('--'))));
    const low = ['--text-muted', '--accent-blue', '--success', '--primary-text', '--warning-text'].flatMap((ink) => ['--body-bg', '--card-bg', '--surface-2', '--surface-3'].flatMap((surface) => {
        const r = ratio(color('var(' + ink + ')')!, color('var(' + surface + ')')!);
        return r < 4.5 ? [ink + ' / ' + surface + ' = ' + r.toFixed(2)] : [];
    }));
    expect(low).toEqual([]);
});

it('⛔ ពណ៌ភ្លឺ ៖ token អក្សរ ≥ 4.5 លើផ្ទៃភ្លឺគ្រប់កន្លែងដែល App ដាក់វា', () => {
    const { color } = lightTheme();
    const tints = ['#ffffff', 'var(--body-bg)', '#f1f5f9', '#eef2f7', 'var(--border-color)', 'var(--accent-blue-light)', '#eff6ff', '#fff7ed', 'var(--primary-light)'];
    const low: string[] = [];
    for (const [ink, surfaces] of Object.entries({
        '--text-muted': tints,
        '--accent-blue': ['#ffffff', 'var(--body-bg)', 'var(--accent-blue-light)', '#eff6ff'],
        '--success': ['#ffffff', 'var(--body-bg)', 'var(--success-light)'],
        '--primary-text': ['#ffffff', 'var(--body-bg)', 'var(--primary-light)'],
        '--warning-text': ['#ffffff', 'var(--body-bg)']
    })) for (const surface of surfaces) {
        const ink4 = color('var(' + ink + ')'), under = color(surface);
        const r = ink4 && under ? ratio(ink4, under) : 0;
        if (r < 4.5) low.push(ink + ' / ' + surface + ' = ' + r.toFixed(2));
    }
    expect(low).toEqual([]);
});

it('⛔ ពណ៌ភ្លឺ ៖ រាល់ច្បាប់ដែលដាក់ទាំងអក្សរ និងផ្ទៃ ≥ 4.5 · គ្មានអក្សរស្រអាប់ (opacity < 0.85) ក្រៅពីប៊ូតុងដែលចុចមិនបាន · KEEP គ្មានធាតុងាប់', () => {
    const { color, looks } = lightTheme();
    const low: string[] = [], keepUsed = new Set<number>();
    let pairs = 0;
    for (const { sel, look } of looks) {
        const ink = color(look.color), under = color(look.bg);
        const solid = ink && under && under[3] === 1;
        if (solid) pairs++;
        const why = [
            solid && !/:disabled\b/.test(sel) && ratio(over(ink, under), under) < 4.5 ? ratio(over(ink, under), under).toFixed(2) : '',
            look.opacity && +look.opacity > 0 && +look.opacity < 0.85 && !/:disabled\b/.test(sel) ? 'opacity ' + look.opacity : ''
        ].filter(Boolean).join(' · ');
        if (!why) continue;
        const k = LIGHT_KEEP.findIndex(([re]) => re.test(sel));
        if (k !== -1) keepUsed.add(k); else low.push(sel + ' = ' + why);
    }
    expect(pairs).toBeGreaterThan(80);
    expect(low).toEqual([]);
    expect(LIGHT_KEEP.filter((_, i) => !keepUsed.has(i)).map(([, why]) => why)).toEqual([]);
});

it('⛔ style inline ក្នុង JSX ៖ ពណ៌អក្សរជា token ជានិច្ច (លេខពណ៌ផ្ទាល់មិនដើរតាម theme និងមិនត្រូវវាស់)', () => {
    const SRC = path.resolve(__dirname, '../../../../ZoeW/src');
    const literal = (fs.readdirSync(SRC, { recursive: true }) as string[]).filter((file) => file.endsWith('.tsx')).flatMap((file) =>
        [...fs.readFileSync(path.join(SRC, file), 'utf8').matchAll(/\bcolor\s*:\s*['"](?!var\(|inherit|currentColor)([^'"]+)['"]/g)].map((m) => file + ' ' + m[1]));
    expect(literal).toEqual([]);
});

/* ---------- សៀវភៅណែនាំ (guide.html) ---------- */

const GUIDE = fs.readFileSync(path.join(PUBLIC, 'guide.html'), 'utf8');
const GUIDE_DARK_MEDIA = /^@media screen and \(prefers-color-scheme: dark\)$/;
const guideCss = () => parseCss((GUIDE.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || '');
const guideDark = (rules: CssRule[]) => rules.filter((r) => r.media.some((m) => GUIDE_DARK_MEDIA.test(m)));
const GUIDE_KEEP: [RegExp, string][] = [
    [/^:focus-visible$/, 'ខ្សែ focus លឿង #F59E0B មើលឃើញលើផ្ទៃទាំង ២'],
    [/^\.topbar$|^\.brand-mark$|^\.back-link$/, 'របាក្រហមម៉ាក ៖ អក្សរស និងស៊ុមស លើក្រហមដដែល'],
    [/^footer a$/, 'តំណសលើ footer ងងឹតក្នុងពណ៌ទាំង ២'],
    [/^\.steps > li::before$|^\.swatch$|^\.hex-chip$|^\.neutral$/, 'អក្សរសលើផ្ទៃពណ៌ (fill មិនប្តូរ ➜ វាស់ក្នុងតេស្តកម្រិតពន្លឺ)']
];

it('សៀវភៅណែនាំ ៖ គ្មាន JavaScript · ពណ៌ងងឹតតាម Dark mode របស់ទូរស័ព្ទ (`prefers-color-scheme`) តែលើអេក្រង់ (បោះពុម្ពនៅភ្លឺ)', () => {
    expect(GUIDE).not.toMatch(/<script\b/i);
    expect(GUIDE.slice(GUIDE.indexOf('<body'))).not.toMatch(/style="[^"]*(color|background)/i);
    const rules = guideCss();
    const dark = guideDark(rules);
    expect(dark.flatMap((r) => r.selectors).length).toBeGreaterThan(10);
    expect(rules.filter((r) => r.media.some((m) => /prefers-color-scheme/.test(m)) && !dark.includes(r))).toEqual([]);
    const print = rules.filter((r) => r.media.some((m) => /\bprint\b/.test(m)));
    expect(print.length).toBeGreaterThan(3);
    const style = (GUIDE.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || '';
    expect(style.indexOf('prefers-color-scheme: dark')).toBeLessThan(style.indexOf('@media print'));
});

it('សៀវភៅណែនាំ ៖ រាល់ច្បាប់ពណ៌មានការសម្រេចងងឹត (ជាន់ ឬ KEEP មានហេតុផល) · KEEP គ្មានធាតុងាប់', () => {
    const rules = guideCss();
    const darkRules = guideDark(rules);
    const dark = new Set(darkRules.flatMap((r) => r.selectors));
    const missing: string[] = [];
    const keepUsed = new Set<number>();
    let seen = 0;
    for (const rule of rules) {
        if (darkRules.includes(rule) || !needsDarkDecision(rule)) continue;
        for (const sel of rule.selectors) {
            seen++;
            if (dark.has(sel)) continue;
            const k = GUIDE_KEEP.findIndex(([re]) => re.test(sel));
            if (k !== -1) { keepUsed.add(k); continue; }
            missing.push(sel);
        }
    }
    expect(seen).toBeGreaterThan(15);
    expect(missing).toEqual([]);
    expect(GUIDE_KEEP.filter((_, i) => !keepUsed.has(i)).map(([, why]) => why)).toEqual([]);
});

it('សៀវភៅណែនាំ ៖ កម្រិតពន្លឺក្នុងងងឹត ≥ 4.5 (អក្សរ · តំណ · callout tint · អក្សរសលើផ្ទៃពណ៌)', () => {
    const rules = guideCss();
    const darkRules = guideDark(rules);
    const base = Object.fromEntries(rules.find((r) => r.selectors.includes(':root') && !r.media.length)!.decls);
    const darkRoot = darkRules.find((r) => r.selectors.includes(':root'))!;
    const t: Record<string, string> = { ...base, ...Object.fromEntries(darkRoot.decls) };
    const c = (name: string) => parseColor(t[name].toLowerCase());
    const darkColor = (sel: string, prop: string) => {
        const v = darkRules.find((x) => x.selectors.includes(sel))?.decls.find(([p]) => p === prop)?.[1] || '';
        return parseColor((v.startsWith('var(') ? t[v.slice(4, -1)] : v).toLowerCase());
    };
    const white: Rgba = [255, 255, 255, 1];
    const low: string[] = [];
    const need = (label: string, a: Rgba, b: Rgba) => { if (ratio(a, b) < 4.5) low.push(label + ' = ' + ratio(a, b).toFixed(2)); };
    for (const s of ['--paper', '--canvas']) for (const x of ['--ink', '--muted']) need(x + ' / ' + s, c(x), c(s));
    for (const tint of ['--soft-blue', '--soft-green', '--soft-amber', '--soft-red', '--soft-purple']) need('--ink / ' + tint, c('--ink'), over(c(tint), c('--paper')));
    need('a / --paper', darkColor('a', 'color'), c('--paper'));
    need('.eyebrow / --canvas', darkColor('.eyebrow', 'color'), c('--canvas'));
    need('.checklist ✓ / --paper', darkColor('.checklist li::before', 'color'), c('--paper'));
    need('.equation / soft-purple', darkColor('.equation', 'color'), over(c('--soft-purple'), c('--paper')));
    need('th', c('--ink'), darkColor('th', 'background'));
    need('code', c('--ink'), darkColor('code', 'background'));
    need('.skip-link', darkColor('.skip-link', 'color'), c('--ink'));
    for (const fill of ['--brand', '--primary', '--danger', '--collected', '--pending', '--total']) need('#fff / ' + fill, white, c(fill));
    expect(low).toEqual([]);
});
