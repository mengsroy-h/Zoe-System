import { ledgerEventToken, ledgerJournalRecord } from './ledger';
import { boundedRegistryPurgeIntent, registryPurgeIntent } from './registry-purge-proof';
import { SCAN_OPERATIONS_ROOT } from './scan-protocol';
import { scanTransportIntent } from './scan-transport-proof';
import { TRASH_CONSUMPTIONS_ROOT, trashConsumptionValid, type TrashConsumption } from './trash-generation';

type Fields = Record<string, unknown>;
type WriteOp = { k?: unknown; p: string[]; v?: unknown; d?: unknown };
type UnprovenWriteOwner = '' | 'cleanup' | 'purge' | 'scan' | 'price' | 'restore' | 'clear' | 'collected' | 'evidence' | 'sweep' | 'rate';

const HISTORY_ROOT = 'zoew_scan_history_cod_dod';
const TRASH_ROOT = 'zoew_recently_deleted_cod_dod';
const DAILY_ROOT = 'zoew_daily_revenue_cod_dod';
const MONTHLY_ROOT = 'zoew_monthly_revenue_cod_dod';
const COLLECTED_ROOT = 'zoew_daily_collected_cod_dod';
const EVIDENCE_ROOTS = [SCAN_OPERATIONS_ROOT, 'zoew_registry_releases', TRASH_CONSUMPTIONS_ROOT, 'zoew_scan_row_claims'];
const CLAIM_FIELDS = ['restoreClaimId', 'restoreClaimToken', 'restoreAddedCodes'];
const CALL_FIELDS = ['isCalled', 'callMark', 'callMarkTime'];

const plain = (value: unknown): value is Fields => !!value && typeof value === 'object' && !Array.isArray(value);
const amount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const named = (names: readonly string[], part: string | undefined) => part !== undefined && names.includes(part);
const pathOf = (op: unknown) => plain(op) && Array.isArray(op.p) && op.p.length && op.p.every((part: unknown) => typeof part === 'string' && part && !part.includes('/')) ? op.p.join('/') : '';
const incrementOf = (op: WriteOp) => op.k === 'inc' ? op.d : plain(op.v) && plain(op.v['.sv']) ? op.v['.sv'].increment : undefined;

function ledgerEventOwner(ops: WriteOp[], intent: Fields): UnprovenWriteOwner {
    const op = ops.length === 1 ? ops[0] : null;
    const daily = intent.bucket === 'daily';
    return pathOf(op) === (daily ? DAILY_ROOT + '/' + intent.key : MONTHLY_ROOT) && op?.k === 'cas' && intent.kind === 'ledger-event' && (daily || intent.bucket === 'monthly')
        && ['d', 'u'].some((kind) => intent.token === ledgerEventToken(intent.trashId, intent.at, kind))
        && ledgerJournalRecord(op.v, intent)?.op === intent.token ? 'cleanup' : '';
}

export function unprovenWriteOwner(ops: unknown, intent?: unknown): UnprovenWriteOwner {
    if (!Array.isArray(ops) || !ops.length) return '';
    if (intent) return plain(intent) ? ledgerEventOwner(ops, intent) : '';
    const entries = new Map<string, WriteOp>();
    for (const op of ops) {
        const path = pathOf(op);
        if (!path || op.k !== 'set' && op.k !== 'inc' || entries.has(path)) return '';
        entries.set(path, op);
    }
    if (scanTransportIntent(ops)) return 'scan';
    if (registryPurgeIntent(ops) || boundedRegistryPurgeIntent(ops)) return 'purge';
    const rows = [...entries.values()];
    const all = (test: (path: string[], op: WriteOp) => boolean) => rows.every((op) => test(op.p, op));
    const put = (path: string) => entries.get(path)?.v;
    const revenue = (path: string[], op: WriteOp, fields: string[]) => path.length === 3 && (path[0] === DAILY_ROOT || path[0] === MONTHLY_ROOT)
        && named(fields, path[2]) && amount(incrementOf(op));
    if (all((path, op) => path[0] === COLLECTED_ROOT && (path.length === 3 || path.length === 2 && op.v === null) && op.k === 'set')) return 'collected';
    if (all((path, op) => path.length === 2 && named(EVIDENCE_ROOTS, path[0]) && op.k === 'set' && op.v === null)) return 'evidence';
    if (all((path, op) => path.length === 3 && path[0] === 'zoew_settings' && path[1] === 'zto_signed_sweep'
        && named(['activeAt', 'completeAt'], path[2]) && op.k === 'set' && amount(op.v))) return 'sweep';
    if (rows.length === 1 && amount(put('zoew_settings/exchange_rate'))) return 'rate';
    const consumption = rows.map((op) => op.p[0] === TRASH_CONSUMPTIONS_ROOT && op.p.length === 2 ? op.v : null).find((value) => value);
    if (consumption) {
        const { sourceId, targetId, token } = consumption as Partial<TrashConsumption>;
        const finalization = put('zoew_restore_finalizations/' + sourceId);
        return trashConsumptionValid(consumption) && consumption.kind === 'restore' && plain(finalization)
            && finalization.token === token && finalization.targetId === targetId && put(TRASH_ROOT + '/' + sourceId) === null
            && all((path, op) => named(['zoew_restore_finalizations', TRASH_ROOT, TRASH_CONSUMPTIONS_ROOT], path[0]) && path.length === 2 && path[1] === sourceId
                || path[0] === HISTORY_ROOT && path[1] === targetId && op.k === 'set' && (path.length === 2 && op.v === null
                    || path.length === 3 && (named(CLAIM_FIELDS, path[2]) && op.v === null || named(CALL_FIELDS, path[2])))
                || revenue(path, op, ['codDollar', 'dodDollar', 'totalCount'])
                || path.length === 4 && (path[0] === DAILY_ROOT || path[0] === MONTHLY_ROOT) && path[2] === 'ded' && path[3] === sourceId
                    && op.k === 'set' && plain(op.v) && op.v.back === true) ? 'restore' : '';
    }
    const first = rows.find((op) => op.p[0] === HISTORY_ROOT || op.p[0] === TRASH_ROOT);
    const itemId = first ? first.p[1] : '';
    const trashed = put(TRASH_ROOT + '/' + itemId);
    if (rows.length === 1 && plain(trashed) && trashed.id === itemId) return 'cleanup';
    const cleared = put('zoew_clear_history_finalizations/' + itemId);
    if (rows.length === 3 && plain(cleared) && typeof cleared.token === 'string' && plain(trashed) && put(HISTORY_ROOT + '/' + itemId) === null) return 'clear';
    return put(HISTORY_ROOT + '/' + itemId + '/pricePending/phase') === 'history'
        && all((path, op) => path[0] === HISTORY_ROOT && path[1] === itemId && op.k === 'set' && (path.length === 4 && path[2] === 'pricePending' && path[3] === 'phase'
            || path.length === 3 && named(['cod', 'dod', 'price'], path[2]) && amount(op.v)
            || path.length === 5 && path[2] === 'barcodes' && named(['cod', 'dod'], path[4]) && amount(op.v))
            || revenue(path, op, ['codDollar', 'dodDollar'])) ? 'price' : '';
}
