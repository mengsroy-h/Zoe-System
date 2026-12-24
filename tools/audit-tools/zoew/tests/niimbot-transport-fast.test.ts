/**
 * សំណើម្ចាស់គម្រោង ៖ «print label ឲ្យលឿនបំផុត» ៖ APK ផ្ញើជួររូបស្លាក Niimbot ច្រើនជួរក្នុងការសរសេរ Bluetooth មួយដង (⚡) ៖
 * បៃដែលទៅដល់ម៉ាស៊ីនដូចការផ្ញើម្តងមួយជួរទាំងស្រុង (លំដាប់ដដែល · គ្មានកញ្ចប់ណាត្រូវកាត់ពាក់កណ្តាល) · ការសរសេរនីមួយៗមិនលើស MTU ·
 * កញ្ចប់ដែលរង់ចាំចម្លើយ (pageEnd · heartbeat) រុញជួរដែលនៅសល់ចេញមុនខ្លួនឯង · MTU មិនដឹង ➜ ផ្ញើម្តងមួយជួរដូចមុន ·
 * ការសរសេរធ្លាក់ ➜ ជួរដែលនៅសល់មិនទៅជាមួយកញ្ចប់បន្ទាប់ · Bluetooth លឿន (HIGH) ពេលព្រីន ហើយត្រឡប់ BALANCED ក្រោយទំនេរ។
 * បណ្ណាល័យ NiimBlue ពិត (PacketGenerator · protocol.sendAll) ជាមួយ BleClient ក្លែង។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const writes: Uint8Array[] = [];
const priorities: number[] = [];
let notify: ((v: DataView) => void) | null = null;
let mtu: number | Error = 247;
let failWriteAt = -1;
let bluetoothOn: boolean | Error = true;
let asked = 0;
let onInitialize: () => void = () => {};
let chooserCancelled = false;

vi.mock('../../../../ZoeW/src/platform/native', async (orig) => ({
    ...(await orig<typeof import('../../../../ZoeW/src/platform/native')>()),
    isNativeAndroid: () => true
}));

vi.mock('@capacitor-community/bluetooth-le', () => ({
    ConnectionPriority: { CONNECTION_PRIORITY_BALANCED: 0, CONNECTION_PRIORITY_HIGH: 1, CONNECTION_PRIORITY_LOW_POWER: 2 },
    BleClient: {
        initialize: async () => { onInitialize(); },
        isEnabled: async () => { if (bluetoothOn instanceof Error) throw bluetoothOn; return bluetoothOn; },
        requestDevice: async () => { asked++; if (chooserCancelled) throw new Error('requestDevice cancelled'); return { deviceId: 'dev-1', name: 'B1-TEST' }; },
        connect: async () => {},
        disconnect: async () => {},
        getServices: async () => [{
            uuid: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
            characteristics: [{ uuid: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f', properties: { notify: true, writeWithoutResponse: true } }]
        }],
        getMtu: async () => { if (mtu instanceof Error) throw mtu; return mtu; },
        requestConnectionPriority: async (_id: string, p: number) => { priorities.push(p); },
        startNotifications: async (_d: string, _s: string, _c: string, cb: (v: DataView) => void) => { notify = cb; },
        writeWithoutResponse: async (_d: string, _s: string, _c: string, v: DataView) => {
            if (writes.length === failWriteAt) { failWriteAt = -1; throw new Error('write failed'); }
            const bytes = new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength));
            writes.push(bytes);
            reply(bytes);
        }
    }
}));

import * as lib from '@mmote/niimbluelib';
import { securityState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { noteAppLockAway, relockAppAfterAway } from '../../../../ZoeW/src/features/app-lock';
import {
    createNiimbotClient, niimbotFastLink, niimbotPackLimit, niimbotRowFrame, NiimbotRowPacker, NIIMBOT_LINK_IDLE_MS, NIIMBOT_PACK_MAX_BYTES
} from '../../../../ZoeW/src/platform/niimbot-transport';

function frames(bytes: Uint8Array): Uint8Array[] {
    const out: Uint8Array[] = [];
    let i = 0;
    while (i < bytes.length) {
        if (bytes[i] !== 0x55 || bytes[i + 1] !== 0x55) throw new Error('frame start at ' + i);
        const len = bytes[i + 3];
        const end = i + 4 + len + 3;
        if (bytes[end - 2] !== 0xaa || bytes[end - 1] !== 0xaa) throw new Error('frame end at ' + end);
        out.push(bytes.slice(i, end));
        i = end;
    }
    return out;
}

function reply(written: Uint8Array) {
    for (const f of frames(written)) {
        const cmd = f[2];
        const ids = (lib.commandsMap as Record<number, number[] | null>)[cmd];
        if (!ids || !ids.length) continue;
        const resp = new lib.NiimbotPacket(ids[0], [1]).toBytes();
        setTimeout(() => notify && notify(new DataView(resp.buffer, resp.byteOffset, resp.byteLength)), 0);
    }
}

function pagePackets(rows: number, cols = 384): lib.NiimbotPacket[] {
    const bytesPerRow = cols / 8;
    const list: lib.NiimbotPacket[] = [lib.PacketGenerator.pageStart(), lib.PacketGenerator.setPageSize6b(rows, cols, 1)];
    for (let r = 0; r < rows; r++) {
        const data = new Uint8Array(bytesPerRow);
        for (let b = 0; b < bytesPerRow; b++) data[b] = (r * 7 + b * 13) & 0xff;
        list.push(lib.PacketGenerator.printBitmapRow(r, 1, data, cols));
    }
    list.push(lib.PacketGenerator.printEmptySpace(rows, 4));
    list.push(lib.PacketGenerator.pageEnd());
    return list;
}

const concat = (parts: Uint8Array[]) => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
};

async function connected(packing: boolean) {
    vi.spyOn(lib.NiimbotAbstractClient.prototype, 'negotiateAndGetPrinterInfo').mockResolvedValue(undefined as any);
    const client = await createNiimbotClient();
    if (!client) throw new Error('no client');
    client.setPacketInterval(0);
    client.setHeartbeatAutoStart(false);
    await client.connect();
    const link = niimbotFastLink(client);
    if (link) link.setRowPacking(packing);
    writes.length = 0;
    return { client, link };
}

beforeEach(() => {
    writes.length = 0;
    priorities.length = 0;
    notify = null;
    mtu = 247;
    failWriteAt = -1;
    bluetoothOn = true;
    asked = 0;
    onInitialize = () => {};
    chooserCancelled = false;
});

afterEach(() => {
    vi.useRealTimers();
});

describe('ផ្នែកសុទ្ធ', () => {
    it('ស្គាល់តែកញ្ចប់ជួររូប (0x83 · 0x84 · 0x85 · 0x8a · 0x8d) ដែលមានក្បាល/កន្ទុយ Niimbot', () => {
        expect(niimbotRowFrame(lib.PacketGenerator.printBitmapRow(0, 1, new Uint8Array(48), 384).toBytes())).toBe(true);
        expect(niimbotRowFrame(lib.PacketGenerator.printEmptySpace(0, 3).toBytes())).toBe(true);
        expect(niimbotRowFrame(lib.PacketGenerator.pageEnd().toBytes())).toBe(false);
        expect(niimbotRowFrame(lib.PacketGenerator.pageStart().toBytes())).toBe(false);
        expect(niimbotRowFrame(new Uint8Array([0x55, 0x55, 0x85, 0x00, 0x00, 0x00, 0x00]))).toBe(false);
        expect(niimbotRowFrame(new Uint8Array(0))).toBe(false);
    });

    it('ទំហំការសរសេរ = MTU − 3 មិនលើស 240 · MTU តូច ឬមិនដឹង ➜ 0 (ផ្ញើម្តងមួយជួរ)', () => {
        expect(niimbotPackLimit(23)).toBe(0);
        expect(niimbotPackLimit(-1)).toBe(0);
        expect(niimbotPackLimit(NaN)).toBe(0);
        expect(niimbotPackLimit(67)).toBe(64);
        expect(niimbotPackLimit(185)).toBe(182);
        expect(niimbotPackLimit(512)).toBe(NIIMBOT_PACK_MAX_BYTES);
    });

    it('ប្រមូលកញ្ចប់ ➜ បៃដូចដើម · គ្មានកញ្ចប់កាត់ពាក់កណ្តាល · មិនលើសដែនកំណត់ លើកលែងកញ្ចប់ធំតែមួយ', () => {
        const packer = new NiimbotRowPacker(100);
        const input = [30, 30, 30, 50, 120, 10, 10].map((n, i) => new Uint8Array(n).fill(i + 1));
        const out: Uint8Array[] = [];
        for (const f of input) { const full = packer.add(f); if (full) out.push(full); }
        const last = packer.flush();
        if (last) out.push(last);
        expect(packer.pending()).toBe(0);
        expect(concat(out)).toEqual(concat(input));
        expect(out.map((o) => o.length)).toEqual([90, 50, 120, 20]);
    });
});

describe('APK ៖ ផ្ញើតាម BleClient ពិត (NiimBlue ពិត)', () => {
    it('⚡ ៖ បៃទៅម៉ាស៊ីនដូចម្តងមួយជួរ ១០០% ប៉ុន្តែការសរសេរតិចជាងច្រើន ហើយមិនលើស MTU', async () => {
        const packets = pagePackets(120);
        const stream = concat(packets.map((p) => p.toBytes()));

        const slow = await connected(false);
        await slow.client.protocol.sendAll(pagePackets(120));
        const slowWrites = writes.length;
        expect(concat(writes)).toEqual(stream);
        expect(slowWrites).toBe(packets.length);
        await slow.client.disconnect();

        const fast = await connected(true);
        expect(fast.link?.rowPackLimit()).toBe(240);
        await fast.client.protocol.sendAll(pagePackets(120));
        expect(concat(writes)).toEqual(stream);
        expect(writes.length).toBeLessThan(slowWrites / 2.5);
        for (const w of writes) {
            expect(w.length).toBeLessThanOrEqual(240);
            expect(concat(frames(w))).toEqual(w);
        }
        expect(frames(writes[0])).toHaveLength(1);
        expect(lib.Utils.bufToHex(writes[writes.length - 1]).replace(/\s/g, '')).toBe(lib.Utils.bufToHex(lib.PacketGenerator.pageEnd().toBytes()).replace(/\s/g, ''));
        await fast.client.disconnect();
    });

    it('heartbeat (កញ្ចប់រង់ចាំចម្លើយ) ចូលកណ្តាលជួរ ➜ ជួរមុនវាចេញមុន · លំដាប់ដដែល', async () => {
        const { client } = await connected(true);
        const rows = pagePackets(10).slice(2, 8);
        const heartbeat = lib.PacketGenerator.getPrinterStatusData();
        const run = (async () => {
            for (const p of rows.slice(0, 3)) await client.sendPacketWaitResponse(p);
            await client.sendPacketWaitResponse(heartbeat, 500).catch(() => undefined);
            for (const p of rows.slice(3)) await client.sendPacketWaitResponse(p);
            await client.sendPacketWaitResponse(lib.PacketGenerator.pageEnd());
        })();
        await run;
        expect(concat(writes)).toEqual(concat([...rows.slice(0, 3), heartbeat, ...rows.slice(3), lib.PacketGenerator.pageEnd()].map((p) => p.toBytes())));
        expect(writes.length).toBe(4);
        await client.disconnect();
    });

    it('MTU មិនដឹង ➜ គ្មាន ⚡ (rowPackLimit 0) ➜ ម្តងមួយជួរ ទោះបើកក៏ដោយ', async () => {
        mtu = new Error('getMtu failed');
        const { client, link } = await connected(true);
        expect(link?.rowPackLimit()).toBe(0);
        expect(link?.rowPacking()).toBe(false);
        const packets = pagePackets(20);
        await client.protocol.sendAll(packets);
        expect(writes.length).toBe(packets.length);
        await client.disconnect();
    });

    it('ការសរសេរធ្លាក់ ➜ ជួរដែលនៅសល់មិនទៅជាមួយកញ្ចប់បន្ទាប់', async () => {
        const { client } = await connected(true);
        const packets = pagePackets(60);
        failWriteAt = 3;
        await expect(client.protocol.sendAll(packets, 300)).rejects.toThrow();
        const before = writes.length;
        await client.sendPacketWaitResponse(lib.PacketGenerator.pageEnd());
        expect(writes.length).toBe(before + 1);
        expect(writes[writes.length - 1]).toEqual(lib.PacketGenerator.pageEnd().toBytes());
        await client.disconnect();
    });

    it('ផ្តាច់ ➜ សម្អាតជួរដែលនៅសល់ · ភ្ជាប់ម្តងទៀត ➜ គ្មានជួរចាស់', async () => {
        const { client } = await connected(true);
        for (const p of pagePackets(4).slice(2, 5)) await client.sendPacketWaitResponse(p);
        expect(writes.length).toBe(0);
        await client.disconnect();
        await client.connect();
        writes.length = 0;
        await client.sendPacketWaitResponse(lib.PacketGenerator.pageEnd());
        expect(writes).toEqual([lib.PacketGenerator.pageEnd().toBytes()]);
        await client.disconnect();
    });

    it('Bluetooth HIGH ពេលភ្ជាប់ និងពេលព្រីន ➜ BALANCED ក្រោយទំនេរ ➜ HIGH វិញពេលព្រីនបន្ទាប់', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { client, link } = await connected(true);
        expect(priorities).toEqual([1]);
        link!.linkBusy();
        expect(priorities).toEqual([1]);
        await vi.advanceTimersByTimeAsync(NIIMBOT_LINK_IDLE_MS - 1);
        expect(priorities).toEqual([1]);
        link!.linkBusy();
        await vi.advanceTimersByTimeAsync(NIIMBOT_LINK_IDLE_MS + 1);
        expect(priorities).toEqual([1, 0]);
        link!.linkBusy();
        expect(priorities).toEqual([1, 0, 1]);
        vi.useRealTimers();
        await client.disconnect();
    });
});

describe('A898 ៖ Bluetooth របស់ទូរស័ព្ទបិទ', () => {
    it('បិទ ➜ មិនបើកបញ្ជីរកម៉ាស៊ីនទទេ · ប្រាប់មូលហេតុ', async () => {
        const client = await createNiimbotClient();
        bluetoothOn = false;
        await expect(client!.connect()).rejects.toThrow(/bluetooth.*disabled/i);
        expect(asked).toBe(0);
        expect(client!.isConnected()).toBe(false);
    });
    it('បើក ឬសួរមិនបាន ➜ បើកបញ្ជីដូចធម្មតា', async () => {
        for (const state of [true, new Error('not implemented')]) {
            bluetoothOn = state; asked = 0;
            const { client } = await connected(false);
            expect(asked).toBe(1);
            await client.disconnect();
        }
    });
});

describe('A900 ៖ សោ App ពេលភ្ជាប់ម៉ាស៊ីនព្រីន', () => {
    const unlocked = () => Object.assign(securityState, { appIsLocked: false, appLockVeiled: false, appLockAwayNoted: false });
    const leaveAndReturn = () => {
        noteAppLockAway();
        relockAppAfterAway();
        const locked = securityState.appIsLocked;
        unlocked();
        return locked;
    };
    beforeEach(() => {
        appLocalStore.setItem('zoew_security_pin_hash', 'test-hash');
        appLocalStore.setItem('zoew_app_lock_v1', '1');
        securityState.appLockExcuseAt = 0;
        unlocked();
    });
    afterEach(() => {
        appLocalStore.removeItem('zoew_security_pin_hash');
        appLocalStore.removeItem('zoew_app_lock_v1');
        securityState.appLockExcuseAt = 0;
        unlocked();
    });

    it('⛔ សិទ្ធិ Bluetooth មានរួច ➜ ភ្ជាប់រួច ចេញពី App ➜ ត្រឡប់មកវិញ ចាក់សោ', async () => {
        const { client } = await connected(false);
        expect(leaveAndReturn()).toBe(true);
        await client.disconnect();
    });

    it('⛔ មិនជ្រើសម៉ាស៊ីន ឬ Bluetooth បិទ ➜ ចាក់សោដដែល', async () => {
        const client = await createNiimbotClient();
        chooserCancelled = true;
        await expect(client!.connect()).rejects.toThrow(/cancel/);
        expect(leaveAndReturn()).toBe(true);
        bluetoothOn = false;
        await expect(client!.connect()).rejects.toThrow(/disabled/);
        expect(leaveAndReturn()).toBe(true);
    });

    it('ប្រអប់សុំសិទ្ធិ Bluetooth ផ្អាក App ➜ មិនចាក់សោ', async () => {
        const during: boolean[] = [];
        onInitialize = () => { during.push(leaveAndReturn()); };
        const { client } = await connected(false);
        expect(during).toEqual([false]);
        expect(leaveAndReturn()).toBe(true);
        await client.disconnect();
    });
});
