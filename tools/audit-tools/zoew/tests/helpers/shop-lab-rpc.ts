/**
 * RPC ដែល server Supabase ធ្វើក្នុង transaction តែមួយ សម្រាប់ហាងសាកល្បង (`shop-lab.ts`) ៖
 *   · `zoe_purge_execute_v1` · `zoe_purge_status_v1` ៖ លុបចោលពិតពីធុងសំរាម (✖️ និងស្វ័យប្រវត្តិ) ➜ ជំហានដូច `private.zoe_purge_*_v1`។
 *   · `zoe_pickup_cleanup_v1` ៖ សម្អាត «យករួច» ➜ ជំហានដូច `private.zoe_pickup_cleanup_item_v1`។
 * ការសរសេរឆ្លងច្បាប់ពិតតាម `Shop.write()` ដដែល។
 * ⛔ SQL ពិតវាស់ដាច់ដោយឡែក ៖ `supabase-registry-purge.pg.test.ts` · `supabase-pickup-cleanup.pg.test.ts`។
 */
import { createHash } from 'node:crypto';
import { canonicalBarcodeRegistryKey } from '../../../../../ZoeW/src/domain/barcode-key';
import type { Shop } from './shop-lab';

type Json = any;
type Step = [string[], Json][];

const HISTORY = 'zoew_scan_history_cod_dod', TRASH = 'zoew_recently_deleted_cod_dod', CONSUMED = 'zoew_trash_consumptions', REGISTRY = 'zoew_barcode_registry',
    RELEASES = 'zoew_registry_releases', COLLECTED = 'zoew_daily_collected_cod_dod';
const TWO_HOURS = 7_200_000;

/** ចម្លើយបដិសេធរបស់ server (`SbRpcError` បង្កើតក្នុង context នៃ App)។ */
export class ServerRefusal extends Error { constructor(message: string, readonly code: string, readonly status: number) { super(message); } }

export const sameText = (value: Json): string => value === null || value === undefined || typeof value !== 'object' ? JSON.stringify(value ?? null)
    : '{' + Object.keys(value).filter((key) => value[key] !== undefined).sort().map((key) => JSON.stringify(key) + ':' + sameText(value[key])).join(',') + '}';
const at = (shop: Shop, ...segs: string[]) => shop.raw(segs.join('/'));
const listed = (row: Json) => Object.entries(row?.barcodes || {}).sort(([x], [y]) => Number(x) - Number(y)) as [string, Json][];

/** `private.zoe_purge_packet_v1` */
function purgePacket(ops: Json[]) {
    const bad = () => new ServerRefusal('invalid-purge-packet', '22023', 400);
    if (!Array.isArray(ops) || ops.length < 4 || ops.some((op) => Object.keys(op).sort().join() !== 'k,p,v' || op.k !== 'set' || op.p.length !== 2 || ![TRASH, CONSUMED, REGISTRY, RELEASES].includes(op.p[0]))) throw bad();
    const entries = new Map(ops.map((op) => [op.p.join('/'), op.v ?? null])), sources = ops.filter((op) => op.p[0] === TRASH && op.v === null);
    const receipts = ops.filter((op) => op.p[0] === RELEASES).map((op) => op.v).sort((x, y) => x.id < y.id ? -1 : 1), first = receipts[0], sourceId = sources[0]?.p[1];
    if (entries.size !== ops.length || sources.length !== 1 || !first || ops.length !== 2 + 2 * receipts.length) throw bad();
    const shared = (receipt: Json) => sameText(Object.fromEntries(['v', 'generation', 'releasedBy', 'scope', 'trashId', 'deletedAt', 'rowBirth', 'rowCount'].map((key) => [key, receipt[key]])));
    for (const receipt of receipts) {
        const id = receipt.kind === 'scan' ? /^scan_[a-f0-9]{32}$/ : /^release_[a-f0-9]{32}$/;
        if (receipt.v !== 2 || !id.test(receipt.id) || receipt.kind === 'legacy' && receipt.actorUid !== receipt.releasedBy || receipt.trashId !== sourceId || receipt.rowCount !== receipts.length
            || receipt.registryKey !== canonicalBarcodeRegistryKey(receipt.code) || shared(receipt) !== shared(first) || entries.get(REGISTRY + '/' + receipt.registryKey) !== null) throw bad();
    }
    for (const field of ['id', 'registryKey', 'slot']) if (new Set(receipts.map((receipt) => receipt[field])).size !== receipts.length) throw bad();
    if (sameText(entries.get(CONSUMED + '/' + sourceId)) !== sameText({ v: 1, sourceId, generation: first.generation, kind: 'purge', actorUid: first.releasedBy, scope: first.scope, deletedAt: first.deletedAt, rowBirth: first.rowBirth })) throw bad();
    const preimage = JSON.stringify(['zoew-registry-purge-v1', 2, sourceId, first.generation, first.releasedBy, first.scope, first.deletedAt, first.rowBirth, receipts.length,
        receipts.map((receipt) => [receipt.id, receipt.kind, receipt.actorUid, receipt.code, receipt.registryKey, receipt.birth, receipt.slot])]);
    return { sourceId, first, receipts, hash: createHash('sha256').update(preimage).digest('hex') };
}

/** `private.zoe_purge_source_v1` ➜ ធុងសំរាមនៅដដែលតាមបង្កាន់ដៃ · `private.zoe_purge_expand_v1` ➜ លុបវាលនីមួយៗ ជាមួយវិញ្ញាបនបត្រ។ */
function purgeSteps(shop: Shop, { sourceId, first, receipts }: ReturnType<typeof purgePacket>, ops: Json[]): Step {
    const source = at(shop, TRASH, sourceId), slots = listed(source).map(([slot]) => slot), bySlot = new Map(receipts.map((receipt) => [receipt.slot, receipt]));
    const changed = !source || source.deletedAt !== first.deletedAt || (source.createdAt ?? 0) !== first.rowBirth || (source.trashGeneration ?? 0) !== first.generation || source.count !== first.rowCount || slots.length !== first.rowCount
        || listed(source).some(([slot, barcode]) => { const receipt = bySlot.get(slot); return !receipt || barcode.code !== receipt.code || (barcode.createdAt ?? 0) !== receipt.birth || (barcode.scanIntent ? receipt.kind !== 'scan' || barcode.scanIntent !== receipt.id : receipt.kind !== 'legacy'); });
    if (changed) throw new ServerRefusal('purge-source-conflict', 'PT409', 409);
    const certificate = { first: slots[0], members: Object.fromEntries(slots.map((slot, i) => [slot, { o: i, id: bySlot.get(slot)!.id, ...(i ? { p: slots[i - 1] } : {}), ...(i < slots.length - 1 ? { n: slots[i + 1] } : {}) }])),
        keys: Object.fromEntries(receipts.map((receipt) => [receipt.registryKey, receipt.id])) };
    return [...ops.filter((op) => op.p[0] !== TRASH).map((op) => [op.p, op.p[0] === CONSUMED ? { ...op.v, ...certificate } : op.v ?? null] as Step[number]),
        ...slots.map((slot) => [[TRASH, sourceId, 'barcodes', slot], null] as Step[number]), ...Object.keys(source).filter((field) => field !== 'barcodes').map((field) => [[TRASH, sourceId, field], null] as Step[number])];
}

/** `zoe_purge_execute_v1` (`write`) · `zoe_purge_status_v1` (អានតែម្យ៉ាង)។ */
export function purge(shop: Shop, uid: string, args: Json, now: number, write: boolean): Json {
    if (args.p_expected_tenant !== 'tenant-' + shop.name) throw new ServerRefusal('tenant-mismatch', 'PT409', 409);
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(args.p_op_id)) throw new ServerRefusal('invalid-op-id', '22023', 400);
    const packet = purgePacket(args.p_ops), { first, sourceId } = packet;
    if (first.releasedBy !== uid) throw new ServerRefusal('forbidden', '42501', 403);
    const bound = (proof: string) => ({ v: 1, outcome: proof === 'none' ? 'unknown' : 'applied', tenant: 'tenant-' + shop.name, actorUid: uid, opId: args.p_op_id, hash: packet.hash,
        sourceId, generation: first.generation, deletedAt: first.deletedAt, rowBirth: first.rowBirth, rowCount: first.rowCount, proof });
    const answer = (proof: string, more: Json = {}) => ({ ok: true, seq: shop.seq, docs: [], now, purge: bound(proof), ...more }), prior = shop.ops.get(args.p_op_id);
    if (prior) {
        if (sameText(prior.purge) !== sameText(bound('operation'))) throw new ServerRefusal('purge-context-conflict', 'PT409', 409);
        return answer('operation', write ? { replayed: true } : {});
    }
    if (!write) return answer(packet.receipts.every((receipt) => sameText(at(shop, RELEASES, receipt.id)) === sameText(receipt)) ? 'release-set' : 'none');
    shop.write(uid, purgeSteps(shop, packet, args.p_ops));
    shop.ops.set(args.p_op_id, { ok: true, seq: shop.seq, purge: bound('operation'), sent: sameText(args.p_ops) });
    return answer('operation');
}

const stamp = (value: Json) => typeof value === 'number' ? value : null;
const cents = (value: number) => Math.round(value * 100) / 100;
const dayOf = (ms: number) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10);
const summed = (barcodes: Json[]) => { const sum = (key: string) => cents(barcodes.reduce((all, barcode) => all + (Number(barcode[key]) || 0), 0)); return { cod: sum('cod'), dod: sum('dod'), price: cents(sum('cod') + sum('dod')) }; };

/** `private.zoe_pickup_cleanup_item_v1` */
export function cleanupPickup(shop: Shop, uid: string, item: Json, now: number): Json {
    const { opId, itemId, mode, trashId } = item, said = (status: string, more: Json = {}) => ({ opId, itemId, status, ...more });
    if (shop.ops.has(opId + '_1')) return said('replayed', { trashId });
    const row = at(shop, HISTORY, itemId), cutoff = dayOf(now - 6 * 86400000);
    if (!row) return said('gone');
    const settled = row.pricePending?.phase === 'settled' && ['committed', 'compensated'].includes(row.pricePending.outcome);
    if (row.scanPending || row.pricePending && !settled || row.clearClaim || row.restoreClaimId || row.restoreClaimToken) return said('busy');
    const barcodes = listed(row).map(([, barcode]) => barcode), ripe = (barcode: Json) => {
        const closedAt = stamp(barcode.closedAt), signedAt = stamp(barcode.ztoSignedAt), claimedAt = stamp(barcode.trashClaimAt);
        const due = barcode.isClosed === true && (mode === 'palm' ? !!signedAt && signedAt > 0 && signedAt <= now && now - signedAt >= TWO_HOURS
            : !!closedAt && closedAt > 0 && (mode === 'cookie' ? now - closedAt >= TWO_HOURS : now - closedAt > TWO_HOURS));
        if (!due || typeof barcode.trashClaim === 'string' && claimedAt && claimedAt > 0 && claimedAt - now <= 600000 && now - claimedAt <= 86400000) return false;
        if (mode !== 'palm') return true;
        if (!closedAt || closedAt <= 0) return false;
        const leaf = at(shop, COLLECTED, dayOf(closedAt), canonicalBarcodeRegistryKey(barcode.code));
        return dayOf(closedAt) < cutoff || !!leaf && Object.keys(leaf).length === 2 && leaf.c === cents(Math.max(Number(barcode.cod) || 0, 0)) && leaf.d === cents(Math.max(Number(barcode.dod) || 0, 0));
    };
    const picked = barcodes.filter(ripe), kept = barcodes.filter((barcode) => !picked.includes(barcode)), codes = picked.map((barcode) => barcode.code), whole = !kept.length;
    if (!picked.length) return said('idle');
    if (sameText([...codes].sort()) !== sameText([...item.codes].sort())) return said('changed');
    if (whole ? trashId !== itemId : trashId === itemId || !/^id_[0-9]+_[0-9a-z]+$/.test(trashId)) return said('bad_request', { reason: 'trashId' });
    if (at(shop, TRASH, trashId)) return said('slot_taken');
    if (at(shop, CONSUMED, trashId)) return said('held');
    const moved = picked.map(({ trashClaim: _claim, trashClaimAt: _at, ...barcode }) => ({ ...barcode, isFromDeletion: true }));
    const { clearClaim: _clear, restoreClaim: _restore, restoreClaimId: _id, restoreClaimToken: _token, restoreAddedCodes: _codes, pricePending: _price, scanPending: _scan, ...plain } = row;
    const trash = { ...plain, id: trashId, barcodes: moved, deletedAt: now, isFromDeletion: true, trashReason: 'pickup', trashGeneration: 1, trashMode: mode,
        ...(whole ? {} : { ...summed(moved), count: moved.length, barcode: moved[0].code, isClosed: true, closedAt: Math.max(...moved.map((barcode) => Number(barcode.closedAt) || 0)) || now }),
        ...(mode === 'palm' || moved.some((barcode) => (stamp(barcode.ztoSignedAt) || 0) > 0) ? { restoreBlocked: true } : {}) };
    const open = kept.some((barcode) => barcode.isClosed !== true);
    const left = whole ? null : { ...row, barcodes: kept, count: kept.length, barcode: kept[0].code, ...summed(kept), isClosed: !open,
        closedAt: open ? null : Math.max(...kept.map((barcode) => stamp(barcode.closedAt) || 0)) || row.closedAt || now };
    shop.atomic(() => { shop.write(uid, [[[HISTORY, itemId], left]]); shop.write(uid, [[[TRASH, trashId], trash]]); });
    shop.ops.set(opId + '_1', { ok: true, seq: shop.seq, sent: sameText(item) });
    return said('applied', { trashId, whole, codes, deletedAt: now, trashGeneration: 1 });
}
