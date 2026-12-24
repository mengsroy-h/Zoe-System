// Temporary QA lab: measures one layer of the page. Runs inside the browser. Never merged.
export function measureLayer({ sel, touch }) {
    const root = sel ? document.querySelector(sel) : document.body; const out = []; if (!root) return [['missing', String(sel)]];
    const cs = new Map(); const style = (e) => { let c = cs.get(e); if (!c) { c = getComputedStyle(e); cs.set(e, c); } return c; };
    const label = (e) => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '')) + ' «' + (e.textContent || e.placeholder || e.value || '').trim().replace(/\s+/g, ' ').slice(0, 34) + '»';
    const shown = (e) => { for (let n = e; n && n !== document; n = n.parentElement) { const c = style(n); if (c.display === 'none' || c.visibility !== 'visible' || Number(c.opacity) < 0.05) return false; } const r = e.getBoundingClientRect(); return r.width > 0.5 && r.height > 0.5; };
    const add = (kind, e, more = '') => out.push([kind, (typeof e === 'string' ? e : label(e)) + (more ? ' ' + more : '')]);
    if (document.documentElement.scrollWidth > innerWidth + 1) add('page wider than the screen', String(document.documentElement.scrollWidth) + '>' + innerWidth);
    const box = root.querySelector('.modal-content');
    if (box && root.classList.contains('modal')) { const r = box.getBoundingClientRect(); const scrolls = root.scrollHeight > root.clientHeight + 1 && /auto|scroll/.test(style(root).overflowY); if (r.left < -0.5 || r.right > innerWidth + 0.5 || (!scrolls && (r.top < -0.5 || r.bottom > innerHeight + 0.5))) add('dialog outside the screen', [r.left, r.top, r.right, r.bottom].map(Math.round).join(',')); }
    // ---- text
    const parse = (t) => { const m = /rgba?\(([^)]+)\)/.exec(t); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; } const k = /color\(srgb ([^)]+)\)/.exec(t); if (k) { const p = k[1].split(/[ /]+/).filter(Boolean).map(Number); return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: p.length > 3 ? p[3] : 1 }; } return null; };
    const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const backs = (e) => { const layers = []; for (let n = e; n; n = n.parentElement) { const c = style(n); const grads = (c.backgroundImage.match(/rgba?\([^)]+\)/g) || []).map(parse); const flat = parse(c.backgroundColor); if (grads.length) layers.push(grads); if (flat && flat.a > 0) { layers.push([flat]); if (flat.a > 0.995) break; } if (grads.length && grads.every((g) => g.a > 0.995)) break; }
        let base = [{ r: 255, g: 255, b: 255, a: 1 }]; if (document.documentElement.dataset.theme === 'dark' || matchMedia('(prefers-color-scheme: dark)').matches) base = [{ r: 17, g: 17, b: 17, a: 1 }];
        for (const l of layers.reverse()) { const next = []; for (const b of base) for (const f of l) next.push(over(f, b)); base = next.slice(0, 12); } return base; };
    const seen = new Set(); const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const small = new Map(), weak = new Map();
    while (walker.nextNode()) {
        const node = walker.currentNode, text = node.nodeValue.trim(), e = node.parentElement; if (!text || !e || /^(SCRIPT|STYLE|OPTION|NOSCRIPT)$/.test(e.tagName) || !shown(e)) continue;
        const range = document.createRange(); range.selectNodeContents(node); const rects = [...range.getClientRects()].filter((r) => r.width > 0.5); if (!rects.length) continue;
        const L = Math.min(...rects.map((r) => r.left)), R = Math.max(...rects.map((r) => r.right)), T = Math.min(...rects.map((r) => r.top)), B = Math.max(...rects.map((r) => r.bottom)); const c = style(e);
        for (let n = e; n && n !== document.body; n = n.parentElement) { const k = style(n), r = n.getBoundingClientRect(); const ell = k.textOverflow === 'ellipsis' || Number(k.webkitLineClamp) > 0;
            const hx = k.overflowX !== 'visible', hy = k.overflowY !== 'visible'; if (hx && !/auto|scroll/.test(k.overflowX) && (R > r.right + 1.5 || L < r.left - 1.5)) { add(ell ? 'text shortened with …' : 'text cut sideways', e, Math.round(R - r.right) + 'px'); break; }
            if (hy && !/auto|scroll/.test(k.overflowY) && !ell && (B > r.bottom + 4 || T < r.top - 4)) { add('text cut at top or bottom', e, 'by ' + label(n).slice(0, 40) + ' ' + Math.round(Math.max(B - r.bottom, r.top - T)) + 'px'); break; }
            if (/auto|scroll/.test(k.overflowX + k.overflowY)) break; if (k.position === 'fixed') break; }
        const own = e.getBoundingClientRect(); if (c.display !== 'inline' && (R > own.right + 2 || L < own.left - 2) && c.overflowX === 'visible' && !seen.has(e)) add('text sticks out of its box', e, Math.round(Math.max(R - own.right, own.left - L)) + 'px');
        const size = parseFloat(c.fontSize); if (size < 11 && /[\p{L}\p{N}]/u.test(text)) small.set(label(e).replace(/ «.*/, ''), [size, text.slice(0, 24)]);
        const off = e.closest('button,input,select,textarea,fieldset'); if (/[\p{L}\p{N}]/u.test(text) && !(off && off.disabled) && !seen.has(e)) { let fg = parse(c.color); if (fg) { let op = 1; for (let n = e; n; n = n.parentElement) op *= Number(style(n).opacity); fg = { ...fg, a: fg.a * op }; const worst = Math.min(...backs(e).map((b) => ratio(over(fg, b), b))); const big = size >= 24 || (size >= 18.6 && Number(c.fontWeight) >= 700); if (worst < (big ? 3 : 4.5)) { const key = label(e).replace(/ «.*/, ''); if (!weak.has(key) || weak.get(key)[0] > worst) weak.set(key, [worst, text.slice(0, 26), c.color, size]); } } }
        seen.add(e);
    }
    for (const [k, v] of small) add('very small text', k, v[0] + 'px «' + v[1] + '»');
    for (const [k, v] of weak) add('weak colour', k, v[0].toFixed(2) + ' «' + v[1] + '» ' + v[2] + ' ' + v[3] + 'px');
    // ---- things a finger presses
    const acts = [...root.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], summary, label')].filter((e) => shown(e) && (e.tagName !== 'LABEL' || e.htmlFor || e.querySelector('input')));
    const ids = {}; root.querySelectorAll('[id]').forEach((e) => { ids[e.id] = (ids[e.id] || 0) + 1; }); for (const i in ids) if (ids[i] > 1) add('same id twice', '#' + i);
    const tiny = new Map(); const names = new Set();
    for (const e of acts) {
        const said = (e.getAttribute('aria-label') || e.title || e.textContent || e.placeholder || (e.labels && e.labels[0] && e.labels[0].textContent) || (e.getAttribute('aria-labelledby') && 'x') || '').trim();
        if (!said && !(e.type === 'file')) add('no name for a screen reader', e, e.outerHTML.slice(0, 90)); names.add(said);
        const r0 = e.getBoundingClientRect(); if ((r0.width < 24 || r0.height < 24) && !/checkbox|radio|file/.test(e.type || '') && e.tagName !== 'LABEL') { const k = label(e).replace(/ «.*/, ''); if (!tiny.has(k)) tiny.set(k, Math.round(r0.width) + 'x' + Math.round(r0.height) + ' «' + said.slice(0, 20) + '»'); }
        else if (touch && Math.min(r0.width, r0.height) < 32 && !/checkbox|radio|file/.test(e.type || '') && e.tagName !== 'LABEL') { const k = 'touch:' + label(e).replace(/ «.*/, ''); if (!tiny.has(k)) tiny.set(k, Math.round(r0.width) + 'x' + Math.round(r0.height) + ' «' + said.slice(0, 20) + '»'); }
    }
    for (const [k, v] of tiny) add(k.startsWith('touch:') ? 'small button (under 32)' : 'tiny button (under 24)', k.replace('touch:', ''), v);
    const scrollers = [...root.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth + 2 && /auto|scroll/.test(style(e).overflowX) && shown(e)); for (const e of scrollers) add('scrolls sideways', e, e.scrollWidth + '>' + e.clientWidth);
    const tops = [...root.querySelectorAll('*')].concat(root).filter((e) => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(style(e).overflowY)).map((e) => [e, e.scrollTop]);
    for (const e of acts) { if (e.disabled || e.tagName === 'LABEL' || /checkbox|radio|file/.test(e.type || '')) continue; e.scrollIntoView({ block: 'center', inline: 'center' }); const r = e.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) { add('cannot be reached', e, [x, y].map(Math.round).join(',')); continue; } const hit = document.elementFromPoint(x, y); if (!hit || !(e.contains(hit) || hit.contains(e))) add('covered', e, 'by ' + (hit ? label(hit) : 'nothing')); }
    for (const [e, t] of tops) e.scrollTop = t;
    return out;
}
