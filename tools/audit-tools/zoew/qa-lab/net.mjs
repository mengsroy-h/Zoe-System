// Temporary QA lab: the internet of ONE phone. ok · down (refused) · hang (nothing goes or comes, then the connection is reset) · stall (everything arrives late, in order)
// · lost (the server does the work, the answer never arrives) · losthang (the same, and the phone is left waiting). Never merged.
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
// lag: the usual time for a question and its answer, as on a real phone line (each way takes 25–75 % of it, order kept)
export function makeLine(isServer, isWrite, lag = 0) {
    const half = () => lag * (0.25 + Math.random() * 0.5); const later = (e, way, f) => { if (!lag) { f(); return; } const at = Math.max(e[way] || 0, Date.now() + half()); e[way] = at; /* two timers of the same moment can fire in the wrong order on a busy machine: each one sends the oldest message that waits */ const q = e['q' + way] = e['q' + way] || []; q.push(f); setTimeout(() => { const g = q.shift(); if (!e.dead) g(); }, at - Date.now()); };
    const st = { lastWrite: 0, names: [], mode: 'ok', held: [], sockets: new Set(), armed: null, writes: 0, hits: [], onHit: null };
    const drop = (e) => { if (e.dead) return; e.dead = true; st.sockets.delete(e); try { e.ws.close(); } catch { /* */ } try { e.server.close(); } catch { /* */ } };
    const flush = async () => { const l = st.held.splice(0); for (const h of l) await h().catch(() => {}); };
    st.set = async (mode) => { const was = st.mode; st.mode = mode; if (mode === 'down') for (const e of [...st.sockets]) drop(e);
        if (mode === 'ok' && was !== 'ok') { if (was === 'stall') { for (const e of [...st.sockets]) { for (const f of e.late.splice(0)) f(); } } else for (const e of [...st.sockets]) if (e.hurt) drop(e); await flush(); } };
    // the n-th write that leaves the phone from now on meets the bad line
    st.arm = (mode, n) => { st.armed = { mode, n }; st.writes = 0; }; st.disarm = () => { st.armed = null; };
    // only: a pattern that the text of the write must hold to be counted for arm() (LAB_HIT in storm.mjs)
    const seen = (what, body = '') => { if (!what) return; st.lastWrite = Date.now(); st.names.push(what); if (st.trace) st.trace(what, body, st.mode); if (st.only && !st.only.test(body)) return; st.writes++; if (st.armed && st.writes === st.armed.n) { const m = st.armed.mode; st.armed = null; st.hits.push(m + '@' + what); void st.set(m); if (st.onHit) st.onHit(); } };
    st.routes = async (r, u) => { if (!isServer(u)) return false; const q = r.request(); if (q.method() !== 'OPTIONS') seen(isWrite(u, q.postData() || ''), q.postData() || ''); if (lag && q.method() !== 'OPTIONS') await nap(half()); const m = st.mode; if (m === 'ok') { if (!lag || q.method() === 'OPTIONS') return false; try { const a = await r.fetch({ timeout: 30000 }); await nap(half()); if (st.mode === 'down') await r.abort('connectionreset'); else await r.fulfill({ response: a }); } catch { await r.abort('connectionreset').catch(() => {}); } return true; }
        if (m === 'down') { await r.abort('internetdisconnected').catch(() => {}); return true; }
        if (m === 'hang') { st.held.push(() => r.abort('connectionreset')); return true; }
        if (m === 'stall') { st.held.push(() => r.continue()); return true; }
        if (q.method() === 'OPTIONS') return false;
        try { await r.fetch({ timeout: 15000 }); } catch { /* */ }
        if (m === 'lost') await r.abort('connectionreset').catch(() => {}); else st.held.push(() => r.abort('connectionreset')); return true; };
    st.prepare = async (ctx) => { await ctx.routeWebSocket(() => true, (ws) => { const u = ws.url(); if (!isServer(u)) { ws.connectToServer(); return; } if (st.mode === 'down' || st.mode === 'hang') { setTimeout(() => { try { ws.close(); } catch { /* */ } }, st.mode === 'hang' ? 9000 : 30); return; }
        const e = { ws, server: ws.connectToServer(), late: [], hurt: false, dead: false }; st.sockets.add(e);
        ws.onMessage((m) => { if (e.dead) return; seen(isWrite(u, String(m)), String(m)); const x = st.mode; if (x === 'stall') { e.late.push(() => e.server.send(m)); return; } if (x === 'down' || x === 'hang') { e.hurt = true; return; } if (x !== 'ok') e.hurt = true; later(e, 'up', () => e.server.send(m)); });
        e.server.onMessage((m) => { if (e.dead) return; const x = st.mode; if (x === 'stall') { e.late.push(() => e.ws.send(m)); return; } if (x !== 'ok') { e.hurt = true; return; } later(e, 'down', () => ws.send(m)); });
        ws.onClose((c, why) => { if (!e.dead) { e.dead = true; st.sockets.delete(e); try { e.server.close({ code: c === 1000 || c >= 3000 ? c : undefined, reason: why }); } catch { /* */ } } }); e.server.onClose(() => { if (!e.dead) drop(e); }); }); };
    return st;
}
export const port = (u) => { try { return new URL(u).port; } catch { return ''; } };
// what leaves the phone as a write, and its short name
export const supabaseWrite = (u, body) => { const m = u.match(/\/rest\/v1\/rpc\/([a-z0-9_]+)/); return m && /write|commit|execute|cleanup/.test(m[1]) && !/status/.test(m[1]) ? m[1] : ''; };
export const firebaseWrite = (u, body) => { let out = ''; for (const x of body.matchAll(/"a":"(p|m)","b":\{"p":"\/?([^"]*)"/g)) out = out || x[1] + ':' + x[2].split('/')[0]; return out; };
// a phone that knows it is offline (navigator.onLine); it survives a reload
export const ONLINE = `(() => { const off = () => { try { return sessionStorage.getItem('__labOff') === '1'; } catch { return false; } }; Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get() { return !off(); } }); window.__labLine = (on) => { sessionStorage.setItem('__labOff', on ? '0' : '1'); window.dispatchEvent(new Event(on ? 'online' : 'offline')); }; })();`;
