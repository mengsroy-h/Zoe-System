// Temporary QA lab: a pretend Bluetooth label printer that answers like a Niimbot and keeps the picture it was told to print. Never merged.
export function fakePrinter({ model = 4096, name = 'B1-H123456' } = {}) {
    const P = window.__printer = { labels: [], dots: [], log: [], drop: 0, fail: 0, connects: 0, cancel: false, page: 0, started: 0, busy: 0, paper: 1e9, out: 0 };
    const listeners = new Set(); const gone = new Set();
    let cur = null;
    const reply = (cmd, data) => {
        let sum = cmd ^ data.length; data.forEach((x) => { sum ^= x; });
        const bytes = Uint8Array.from([0x55, 0x55, cmd, data.length, ...data, sum, 0xaa, 0xaa]);
        setTimeout(() => { if (!gatt.connected) return; for (const f of listeners) f({ target: { value: new DataView(bytes.buffer) } }); }, 2);
    };
    const row = (r, times, black) => { for (let i = 0; i < times; i++) cur.rows[r + i] = black; };
    const handle = (cmd, d) => {
        P.log.push(cmd);
        if (cmd === 0xc1) return reply(0xc2, [1]);
        if (cmd === 0x40) {
            if (d[0] === 8) return reply(0x48, [model >> 8, model & 255]);
            if (d[0] === 11) return reply(0x4b, [...'LAB0000001'].map((c) => c.charCodeAt(0)));
            if (d[0] === 13) return reply(0x4d, [1, 2, 3, 4, 5, 6]);
            if (d[0] === 10) return reply(0x4a, [4]);
            return reply(0x40 + d[0], d[0] === 9 || d[0] === 12 ? [1, 2] : [1]);
        }
        if (cmd === 0xdc) return reply(0xdd, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0, 0]);
        if (cmd === 0x1a) return reply(0x1b, [0]);
        if (cmd === 0x1c) return reply(0x1d, [0]);
        if (cmd === 0x21) return reply(0x31, [1]);
        if (cmd === 0x23) return reply(0x33, [1]);
        if (cmd === 0x01) { P.started++; P.page = 0; P.total = d.length > 1 ? d[0] * 256 + d[1] : 1; return reply(0x02, [1]); }
        if (cmd === 0x20) return reply(0x30, [1]);
        if (cmd === 0x03) { cur = { rows: [], h: 0, w: 0 }; return reply(0x04, [1]); }
        if (cmd === 0x13) { cur.h = d[0] * 256 + d[1]; cur.w = d[2] * 256 + d[3]; return reply(0x14, [1]); }
        if (cmd === 0x15) return reply(0x16, [1]);
        if (cmd === 0x84) return row(d[0] * 256 + d[1], d[2], []);
        if (cmd === 0x85) { const b = []; for (let i = 6; i < d.length; i++) for (let k = 0; k < 8; k++) if (d[i] & (128 >> k)) b.push((i - 6) * 8 + k); return row(d[0] * 256 + d[1], d[5], b); }
        if (cmd === 0x83) { const b = []; for (let i = 6; i + 1 < d.length; i += 2) b.push(d[i] * 256 + d[i + 1]); return row(d[0] * 256 + d[1], d[5], b); }
        if (cmd === 0xe3) {
            if (P.labels.length >= P.paper) { P.out = 1; return reply(model === 4096 ? 0xe4 : 0xdb, [model === 4096 ? 1 : 8]); }
            if (P.drop && --P.drop === 0) { setTimeout(() => gatt.drop(), 5); return undefined; }
            const c = document.createElement('canvas'); c.width = cur.w; c.height = cur.h; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#000';
            let dots = 0; cur.rows.forEach((r, y) => r.forEach((px) => { x.fillRect(px, y, 1, 1); dots++; }));
            P.labels.push(c.toDataURL('image/png')); P.dots.push([cur.w, cur.h, dots, Math.max(0, ...cur.rows.map((r) => (r.length ? r[r.length - 1] : 0)))]);
            P.page++; return reply(0xe4, [1]);
        }
        if (cmd === 0xa3) { if (P.out) return reply(0xb3, [0, 0, 0, 0, 0, 0, 8, 0, 0, 0]); if (P.fail) { P.fail--; return reply(0xb3, [0, 0, 0, 0, 0, 0, P.code || 1, 0, 0, 0]); } return reply(0xb3, [P.page >> 8, P.page & 255, 100, 100]); }
        if (cmd === 0x86) return reply(0xd3, [1]);
        if (cmd === 0xf3) return reply(0xf4, [1]);
        if (cmd === 0xda) return reply(0xea, [1]);
        if (cmd === 0x58) return reply(0x68, [d[0] || 0, d[1] || 0, 1]);
        return reply(0x00, [0]);
    };
    let rest = [];
    const write = async (buf) => {
        if (!gatt.connected) throw new DOMException('GATT Server is disconnected.', 'NetworkError');
        if (P.busy) await new Promise((r) => setTimeout(r, P.busy));
        rest.push(...new Uint8Array(buf.buffer ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) : buf));
        for (;;) {
            while (rest.length && !(rest[0] === 0x55 && (rest.length < 2 || rest[1] === 0x55))) rest.shift();
            if (rest.length < 7) return;
            const n = rest[3]; if (rest.length < n + 7) return;
            const f = rest.splice(0, n + 7); handle(f[2], f.slice(4, 4 + n));
        }
    };
    const ch = { uuid: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f', properties: { notify: true, writeWithoutResponse: true }, addEventListener: (_, f) => listeners.add(f), removeEventListener: (_, f) => listeners.delete(f),
        startNotifications: async () => ch, stopNotifications: async () => ch, writeValueWithoutResponse: write };
    const service = { uuid: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', getCharacteristics: async () => [ch] };
    const gatt = { connected: false, connect: async () => { gatt.connected = true; P.connects++; rest = []; return gatt; }, getPrimaryServices: async () => [service],
        disconnect: () => { if (!gatt.connected) return; gatt.connected = false; listeners.clear(); setTimeout(() => [...gone].forEach((f) => f({ target: dev })), 0); }, drop: () => gatt.disconnect() };
    const dev = { id: 'lab', name, gatt, addEventListener: (_, f) => gone.add(f), removeEventListener: (_, f) => gone.delete(f) };
    P.gatt = gatt;
    Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { requestDevice: async () => { if (P.cancel) throw new DOMException('User cancelled the requestDevice() chooser.', 'NotFoundError'); return dev; }, getAvailability: async () => true } });
}
