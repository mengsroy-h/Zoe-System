// បណ្តោះអាសន្ន ៖ សំណើសរសេរតូចៗឥតឈប់លើ WebSocket ផ្ទាល់ ➜ batch ច្រើនបំផុតក្នុងមួយវិនាទី
const PORT = Number(process.env.PORT), N = Number(process.env.N || 6), W = Number(process.env.W || 3), T = Number(process.env.T || 30) * 1000, NS = 'demo-wire-' + process.pid, OP = process.env.OP || 'm';
const own = { Authorization: 'Bearer owner' };
const put = async (p, body) => { const r = await fetch(`http://127.0.0.1:${PORT}/${p}.json?ns=${NS}`, { method: 'PUT', headers: own, body }); if (!r.ok) throw new Error(p + ' ' + r.status); };
await put('.settings/rules', JSON.stringify({ rules: { a: { $k: { '.read': true, '.write': true } } } }));
let sent = 0, ok = 0, bad = 0, closed = 0; const t0 = Date.now(); let firstClose = 0; const texts = {};
const client = (c) => new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/.ws?v=5&ns=${NS}`); let r = 0, ready = false;
    const fire = () => { r++; sent++; const p = '/a/' + c + '_' + (r % 7); ws.send(JSON.stringify({ t: 'd', d: { r, a: OP, b: OP === 'm' ? { p: '/', d: { [p.slice(1)]: { v: r } } } : { p, d: { v: r } } } })); };
    ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.t === 'c') { if (m.d.t === 'h' && !ready) { ready = true; for (let i = 0; i < W; i++) fire(); } else if (m.d.t !== 'h') texts['c ' + JSON.stringify(m.d).slice(0, 90)] = 1; return; }
        if (m.d && m.d.r) { if (m.d.b.s === 'ok') ok++; else { bad++; texts[m.d.b.s + ' ' + String(m.d.b.d).slice(0, 80)] = 1; } if (Date.now() - t0 < T && !(process.env.ONCE && closed)) fire(); else ws.close(); }
    };
    ws.onclose = () => { if (Date.now() - t0 < T) { closed++; firstClose ||= Date.now() - t0; } resolve(); };
    ws.onerror = () => {};
});
await Promise.all(Array.from({ length: N }, (_, c) => client(c)));
console.log(JSON.stringify({ sent, ok, bad, closed, firstCloseMs: firstClose, ms: Date.now() - t0, perSec: Math.round(ok / ((Date.now() - t0) / 1000)), texts }));
process.exit(0);
