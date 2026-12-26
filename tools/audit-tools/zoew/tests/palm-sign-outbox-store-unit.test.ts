// @vitest-environment node
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { addSignJob, listSignJobs, openSignJob, replaceSignJob, sealSignJob, SIGN_OUTBOX_MAX, SIGN_OUTBOX_SIGNED_MAX, type SignEnvelope, type SignJob } from '../../../../ZoeW/src/services/palm-sign-outbox-store';
import { deriveLookupSecretKey } from '../../../../ZoeW/src/services/crypto';

// គំរូ transaction នេះដំណើរការ API រក្សាទុកពិត ដោយមិនបើក browser។
// វាមិនជំនួសតេស្ត IndexedDB ពិតក្នុង CI ទេ។
function database() {
    const committed = new Map<string, SignEnvelope>();
    let quota = false;
    const indexedDB = { open: () => {
        const request: any = {};
        queueMicrotask(() => {
            request.result = { close: () => {}, transaction: () => {
                const pending = new Map(structuredClone([...committed]));
                let aborted = false;
                let timer: ReturnType<typeof setTimeout>;
                const tx: any = { abort: () => {
                    if (aborted) return;
                    aborted = true; clearTimeout(timer); queueMicrotask(() => tx.onabort?.());
                } };
                const op = (read: () => unknown) => {
                    const result: any = {};
                    clearTimeout(timer);
                    queueMicrotask(() => {
                        if (aborted) return;
                        try { result.result = read(); result.onsuccess?.(); }
                        catch (error) { tx.error = error; tx.abort(); }
                        if (!aborted) timer = setTimeout(() => {
                            committed.clear(); for (const [id, value] of pending) committed.set(id, structuredClone(value));
                            tx.oncomplete?.();
                        }, 0);
                    });
                    return result;
                };
                const write = (row: SignEnvelope) => {
                    if (quota) throw new Error('QuotaExceededError');
                    pending.set(row.id, structuredClone(row));
                };
                tx.objectStore = () => ({ transaction: tx,
                    index: () => ({ count: (owner: string) => op(() => [...pending.values()].filter((row) => row.owner === owner).length),
                        getAllKeys: (owner: string) => op(() => [...pending.values()].filter((row) => row.owner === owner).map((row) => row.id)),
                        getAll: (owner: string) => op(() => structuredClone([...pending.values()].filter((row) => row.owner === owner))) }),
                    get: (id: string) => op(() => structuredClone(pending.get(id))),
                    add: (row: SignEnvelope) => op(() => { if (pending.has(row.id)) throw new Error('ConstraintError'); write(row); }),
                    put: (row: SignEnvelope) => op(() => write(row)),
                    delete: (id: string) => op(() => pending.delete(id))
                });
                return tx;
            } };
            request.onsuccess?.();
        });
        return request;
    } };
    return { indexedDB, committed, setQuota: (value: boolean) => { quota = value; } };
}
let db: ReturnType<typeof database>;
let key: CryptoKey;
const owner = 'synthetic-shop/synthetic-user';
async function envelope(n: number, signed = false) {
    const job: SignJob = { ...(signed ? { signedCleanupConfirmed: true, signedVerifiedAt: 1700000000000, signedCleanupAt: 1700086400000 } : {}), code: '7713050000' + String(n).padStart(4, '0'), itemId: 'item', requestId: crypto.randomUUID(),
        signMan: 'សុខា', photo: '/9j/AAECAwQF/9k=', dispatchProof: 'proof', signature: 'config', parcelIdentity: 'original', reservationProtocol: 'original-reservation-v1', originalFingerprint: 'f'.repeat(64), originalSHA256: 'e'.repeat(64),
        phase: 'queued', attempts: 0, message: '' };
    return sealSignJob(owner, key, job);
}
beforeEach(async () => {
    db = database(); vi.stubGlobal('indexedDB', db.indexedDB); vi.stubGlobal('crypto', webcrypto);
    key = await webcrypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) as CryptoKey;
});
afterEach(() => { vi.unstubAllGlobals(); });
it('៤០ ការងារ៖ ការងារថ្មីបរាជ័យដោយមិនលុប ciphertext ឬរូបដើមចាស់', async () => {
    for (let n = 0; n < SIGN_OUTBOX_MAX; n++) expect(await addSignJob(await envelope(n), () => true)).toBe(true);
    const before = structuredClone([...db.committed]);
    await expect(addSignJob(await envelope(SIGN_OUTBOX_MAX), () => true)).rejects.toThrow();
    expect([...db.committed]).toEqual(before);
    expect(await listSignJobs(owner)).toHaveLength(40);
    expect((await Promise.all((await listSignJobs(owner)).map((row) => openSignJob(row, key)))).every((job) => job.photo === '/9j/AAECAwQF/9k=')).toBe(true);
});
it('quota បរាជ័យ៖ មិនសន្មតថា commit ហើយរូបដែលរក្សាទុករួចមិនប្រែ', async () => {
    expect(await addSignJob(await envelope(1), () => true)).toBe(true);
    const before = structuredClone([...db.committed]); db.setQuota(true);
    await expect(addSignJob(await envelope(2), () => true)).rejects.toThrow('QuotaExceededError');
    expect([...db.committed]).toEqual(before);
});
it('អានឡើងវិញ៖ រូបអ៊ិនគ្រីបនៅដដែល ហើយ CAS ចាស់/ម្ចាស់ចាស់មិនលុប', async () => {
    const row = await envelope(1); await addSignJob(row, () => true);
    const restored = (await listSignJobs(owner))[0];
    expect(await openSignJob(restored, key)).toMatchObject({ photo: '/9j/AAECAwQF/9k=' });
    expect(JSON.stringify(restored)).not.toContain('/9j/AAECAwQF/9k=');
    expect(await replaceSignJob(restored, { ...restored, due: 100 }, () => true)).toBe(true);
    expect(await replaceSignJob(restored, null, () => true)).toBe(false);
    const latest = (await listSignJobs(owner))[0];
    expect(await replaceSignJob(latest, null, () => false)).toBe(false);
    expect(await replaceSignJob({ ...latest, owner: 'foreign' }, null, () => true)).toBe(false);
    expect(await listSignJobs(owner)).toHaveLength(1);
    expect(await replaceSignJob(latest, null, () => true)).toBe(true);
    expect(await listSignJobs(owner)).toHaveLength(0);
});
it('ការងារដែលអានបាន តែទម្រង់ខូច ➜ បដិសេធ (outbox:shape) មិនយកទៅ Sign', async () => {
    const good = await openSignJob(await envelope(1), key);
    const read = async (patch: object) => openSignJob(await sealSignJob(owner, key, { ...good, ...patch } as SignJob), key).then(() => 'ok', (error) => error.message);
    const attempt = { requestId: 'r1', at: 1700000000000 };
    expect(await read({ restartHistory: [attempt] }), 'control').toBe('ok');
    const broken: object[] = [{ photo: '' }, { requestId: '' }, { itemId: '' }, { phase: 'sent' }, { attempts: null }, { originalSHA256: 'x' }, { originalFingerprint: 'x' }, { reservationProtocol: 'old' },
        { signQueuedAt: 0 }, { signQueuedAt: 'now' }, { signedCleanupConfirmed: 'yes' }, { restartIntent: { requestId: good.requestId, originalFingerprint: 'f'.repeat(64), pending: true } },
        { restartHistory: {} }, { restartHistory: Array(6).fill(attempt) }, { restartHistory: [null] }, { restartHistory: [attempt, { ...attempt, requestId: '' }] }, { restartHistory: [{ ...attempt, at: 0 }] },
        { recovery: { archivedAt: 0, previousPhase: 'queued', previousMessage: '' } }, { recovery: { archivedAt: 1, previousPhase: 'sent', previousMessage: '' } }];
    for (const patch of broken) expect(await read(patch), JSON.stringify(patch).slice(0, 90)).toBe('outbox:shape');
});
it('CAS ABA៖ ការងារ barcode ដដែលបង្កើតថ្មី មិនអាចត្រូវលុបដោយ proof របស់ការងារចាស់', async () => {
    const first = await envelope(1); await addSignJob(first, () => true);
    await replaceSignJob(first, { ...first, due: 1 }, () => true);
    const old = (await listSignJobs(owner))[0];
    const originalOld = await openSignJob(old, key);
    expect(old.revision).toBe(2);
    expect(await replaceSignJob(old, null, () => true)).toBe(true);
    const second = await sealSignJob(owner, key, { ...originalOld, requestId: crypto.randomUUID(), photo: '/9j/AAECAwQG/9k=' });
    expect(second.id).toBe(old.id);
    await addSignJob(second, () => true);
    await replaceSignJob(second, { ...second, due: 2 }, () => true);
    const fresh = (await listSignJobs(owner))[0];
    expect(fresh.revision).toBe(old.revision);
    expect((await openSignJob(fresh, key)).requestId).not.toBe(originalOld.requestId);
    expect(await replaceSignJob(old, null, () => true)).toBe(false);
    expect(await replaceSignJob(old, { ...old, due: 3 }, () => true)).toBe(false);
    const kept = (await listSignJobs(owner))[0];
    expect(kept).toEqual(fresh);
    expect(await openSignJob(kept, key)).toMatchObject({ photo: '/9j/AAECAwQG/9k=' });
    expect(await replaceSignJob(fresh, null, () => true)).toBe(true);
});
it.each(['iv', 'cipher'] as const)('CAS ពិនិត្យ snapshot %s ទាំងមូល មិនត្រឹមតែលេខ revision', async field => {
    const row = await envelope(1); await addSignJob(row, () => true);
    const altered = structuredClone(db.committed.get(row.id)!);
    if (field === 'iv') altered.iv[0] ^= 1;
    else new Uint8Array(altered.cipher)[0] ^= 1;
    db.committed.set(row.id, altered);
    expect(await replaceSignJob(row, null, () => true)).toBe(false);
    expect((await listSignJobs(owner))[0]).toEqual(altered);
});
it('ភ្លេច PIN ៖ ការងារ ៤០ ដែល PIN ថ្មីអានមិនបាន មិនស៊ីកន្លែងការងារថ្មី · Barcode ដដែលមិនជំនួស · ការផ្ទុកមានព្រំដែន · ciphertext ចាស់មិនប្រែ ហើយ PIN ដើមអានវិញបាន', async () => {
    const oldKey = (await deriveLookupSecretKey('1111'))!; const newKey = (await deriveLookupSecretKey('2222'))!; const laterKey = (await deriveLookupSecretKey('3333'))!;
    key = oldKey;
    for (let n = 0; n < SIGN_OUTBOX_MAX; n++) expect(await addSignJob(await envelope(n), () => true, oldKey)).toBe(true);
    const before = structuredClone([...db.committed]);
    key = newKey;
    const attempt = async (n: number, k: CryptoKey) => addSignJob(await envelope(n), () => true, k).catch((error) => error.message);
    expect(await attempt(0, newKey)).toBe(false);
    for (let n = 0; n < SIGN_OUTBOX_MAX; n++) expect(await attempt(100 + n, newKey)).toBe(true);
    await expect(addSignJob(await envelope(200), () => true, newKey)).rejects.toThrow();
    key = laterKey;
    await expect(addSignJob(await envelope(300), () => true, laterKey)).rejects.toThrow();
    expect(await listSignJobs(owner)).toHaveLength(SIGN_OUTBOX_MAX * 2);
    for (const [id, row] of before) expect(db.committed.get(id)).toEqual(row);
    const readable = async (k: CryptoKey) => (await Promise.all((await listSignJobs(owner)).map((row) => openSignJob(row, k).then(() => 1, () => 0)))).reduce((a: number, b: number) => a + b, 0);
    expect(await readable(oldKey)).toBe(SIGN_OUTBOX_MAX);
    expect(await readable(newKey)).toBe(SIGN_OUTBOX_MAX);
}, 20000);
it('ការងារ Sign ដែល ZTO បញ្ជាក់រួច (រង់ចាំលុប ២៤ ម៉ោង) មិនស៊ីកន្លែងការងារថ្មី ៤០ · មានព្រំដែនផ្ទាល់ខ្លួន', async () => {
    for (let n = 0; n < SIGN_OUTBOX_MAX; n++) expect(await addSignJob(await envelope(n, true), () => true, key)).toBe(true);
    for (let n = 0; n < SIGN_OUTBOX_MAX; n++) expect(await addSignJob(await envelope(1000 + n), () => true, key)).toBe(true);
    await expect(addSignJob(await envelope(2000), () => true, key)).rejects.toThrow();
    expect(await listSignJobs(owner)).toHaveLength(SIGN_OUTBOX_MAX * 2);
}, 20000);
it('ការងារ Sign ដែលបញ្ជាក់រួចពេញព្រំដែនផ្ទាល់ខ្លួន ➜ ការងារថ្មីរង់ចាំការលុប ២៤ ម៉ោង (ការផ្ទុកមានព្រំដែន)', async () => {
    const seeded: string[] = [];
    for (let n = 0; n < SIGN_OUTBOX_SIGNED_MAX; n++) { const row = await envelope(n, true); db.committed.set(row.id, row); seeded.push(row.id); }
    await expect(addSignJob(await envelope(5000), () => true, key)).rejects.toThrow();
    db.committed.delete(seeded[0]);
    expect(await addSignJob(await envelope(5001), () => true, key)).toBe(true);
    expect(await listSignJobs(owner)).toHaveLength(SIGN_OUTBOX_SIGNED_MAX);
}, 20000);

// ឃ្លាំងដែលមិនឆ្លើយ ឬបើកមិនបាន ៖ ជួរ Sign ត្រូវដឹងភ្លាមថា «អានមិនបាន» — មិនមែន «គ្មានការងារ» ហើយមិនព្យួរ
const broken = (fail: 'hang' | 'open' | 'blocked' | 'write') => {
    let closed = 0;
    let answer: (() => void) | undefined;
    const db = { close: () => { closed++; }, transaction: () => {
        const tx: any = { abort: () => {}, objectStore: () => ({ index: () => ({ getAll: () => { queueMicrotask(() => tx.onerror()); return {}; } }) }) };
        return tx;
    } };
    vi.stubGlobal('indexedDB', { open: () => {
        const request: any = { result: db };
        answer = () => request.onsuccess();
        queueMicrotask(() => {
            if (fail === 'open') request.onerror();
            else if (fail === 'blocked') request.onblocked();
            else if (fail === 'write') answer!();
        });
        return request;
    } });
    return { closed: () => closed, late: () => answer!() };
};
it.each(['open', 'blocked', 'write'] as const)('ឃ្លាំងជួរ Sign ធ្លាក់ (%s) ➜ ប្រាប់មូលហេតុភ្លាម មិនរង់ចាំពិដាន', async (fail) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const store = broken(fail);
    await expect(listSignJobs(owner)).rejects.toThrow('outbox:' + fail);
    expect([store.closed(), vi.getTimerCount()]).toEqual([fail === 'write' ? 1 : 0, 0]);
    vi.useRealTimers();
});
it('ឃ្លាំងជួរ Sign មិនឆ្លើយ ➜ ប្រាប់ថាអានមិនបានត្រឹម ៥ វិនាទី · ចម្លើយយឺតត្រូវបិទចោល', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const store = broken('hang');
    let said = '';
    const read = listSignJobs(owner).then(() => { said = 'អានបាន'; }, (error) => { said = error.message; });
    await vi.advanceTimersByTimeAsync(4999);
    expect(said).toBe('');
    await vi.advanceTimersByTimeAsync(1);
    await read;
    expect([said, store.closed()]).toEqual(['outbox:timeout', 0]);
    store.late();
    expect(store.closed()).toBe(1);
    vi.useRealTimers();
});
