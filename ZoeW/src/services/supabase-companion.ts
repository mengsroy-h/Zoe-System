import { cloneCanonical, exportVal, parsePath } from './supabase-rtdb-nodes';
import type { LedgerJournalIntent } from '../domain/ledger';
import type { SbNode, SbOp, SupabaseDatabase, SupabaseHooks, SupabaseRules } from './supabase-types';
import type { WriteJournalIntent, WriteJournalRow } from './write-journal';

type LedgerRules = NonNullable<SupabaseRules['ledgerCompanion']>;
type Journal = NonNullable<SupabaseRules['writeJournal']>;

export function createCompanionRows(db: SupabaseDatabase, hooks: SupabaseHooks, writeJournal: SupabaseRules['writeJournal'] | null, ledgerRules: LedgerRules | null, serverValueAt: (path: string[]) => SbNode) {
    const companionRow = (row: WriteJournalRow | null | undefined) => !!(ledgerRules && row && row.intent && typeof row.intent === 'object' && row.intent.kind === 'revenue-delta'
        && row.intent.companion && typeof row.intent.companion === 'object' && typeof (row.intent.companion as { path?: unknown }).path === 'string'
        && Array.isArray(row.ops) && row.ops.length === 1 && row.ops[0].k === 'cas');

    const standaloneDelta = (intent: WriteJournalIntent | null | undefined) => !!(ledgerRules && intent && typeof intent === 'object' && intent.kind === 'revenue-delta' && !intent.companion);

    const standaloneDeltaRow = (row: WriteJournalRow | null | undefined) => !!(row && standaloneDelta(row.intent) && Array.isArray(row.ops) && row.ops.length === 1 && row.ops[0].k === 'cas');

    const neverSentRow = (row: { stage?: string; uncertain?: boolean }) => row.stage === 'queued' && row.uncertain !== true;

    const unsentRow = (row: WriteJournalRow): WriteJournalRow => ({ ...row, stage: 'queued', sentAfter: 0, uncertain: false });

    const soleDeltaRow = (row: WriteJournalRow) => standaloneDeltaRow(row) && !(writeJournal as Journal).list(row.scope, row.topic).some((x) => x.opId === (row.intent as WriteJournalIntent).follows);

    const deltaRows = (scope: string, topic: string, intent: WriteJournalIntent | undefined) => (writeJournal as Journal).list(scope, topic).filter((row) => row.intent && row.intent.token === (intent as WriteJournalIntent).token && row.opId !== (intent as WriteJournalIntent).follows);

    const queueDelta = (scope: string, topic: string, opId: string, op: SbOp, intent: WriteJournalIntent) => {
        const earlier = deltaRows(scope, topic, intent).filter((row) => neverSentRow(row) && row.opId !== opId);
        if (!(writeJournal as Journal).put(unsentRow({ v: 1, scope, topic, opId, ops: [op], queuedAt: Date.now(), writeProtocol: 2, intent } as WriteJournalRow))) return;
        for (const row of earlier) (writeJournal as Journal).remove(scope, topic, row.opId);
    };

    const companionDecision = (row: WriteJournalRow): LedgerJournalIntent | 'hold' | null => {
        const intent = row.intent as LedgerJournalIntent;
        const op = row.ops[0];
        let held = intent.companion ? (ledgerRules as LedgerRules).state(exportVal(cloneCanonical(serverValueAt(parsePath((intent.companion as { path: string }).path)))), intent.companion) : 'holds';
        if (held === 'absent' && typeof (ledgerRules as LedgerRules).copy === 'function' && Number((intent.companion as { createdAt?: number }).createdAt) > 0) {
            held = (ledgerRules as LedgerRules).copy(['zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod']
                .map((root) => exportVal(cloneCanonical(serverValueAt(parsePath(root))))), intent.companion);
        }
        const witnessed = (ledgerRules as LedgerRules).witness(exportVal(cloneCanonical(serverValueAt(op.p))), exportVal(cloneCanonical(op.x === undefined ? null : op.x)), intent);
        if (witnessed === 'applied') {
            if (held !== 'prior') return null;
            const undo = { ...intent, token: String(intent.token).replace(/^op_/, 'op_r'), cod: -(Number(intent.cod) || 0), dod: -(Number(intent.dod) || 0), count: -(Number(intent.count) || 0) };
            delete (undo as LedgerJournalIntent).companion;
            return undo;
        }
        if (held !== 'holds') return null;
        if (witnessed !== 'not-applied' && !neverSentRow(row) && typeof (ledgerRules as LedgerRules).superseded === 'function'
            && (ledgerRules as LedgerRules).superseded(exportVal(cloneCanonical(serverValueAt(op.p))), exportVal(cloneCanonical(op.x === undefined ? null : op.x)), intent)) return 'hold';
        const apply = { ...intent };
        delete apply.companion;
        return apply;
    };

    const ledgerFollowUp = async ({ intent, opId }: { intent: LedgerJournalIntent; opId: string }, current: () => boolean) => {
        if (!current()) return false;
        const updater = Object.assign((latest: unknown) => {
            if (!current() || (ledgerRules as LedgerRules).witness(latest, null, intent) === 'applied') return;
            return (ledgerRules as LedgerRules).update(latest, intent);
        }, { connectionIntent: { ...intent, follows: opId }, txOutcomeWitness: (server: unknown, prior: unknown) => (ledgerRules as LedgerRules).witness(server, prior, intent) });
        try {
            const result = await db.runTransaction<unknown>(db.ref(intent.bucket === 'daily' ? 'zoew_daily_revenue_cod_dod/' + intent.key : 'zoew_monthly_revenue_cod_dod'), updater);
            return !!(result && (result.committed || (ledgerRules as LedgerRules).witness(result.snapshot?.val(), null, intent) === 'applied'));
        } catch (e) { hooks.onListenerError(e); return false; }
    };

    return { companionRow, standaloneDelta, standaloneDeltaRow, neverSentRow, unsentRow, soleDeltaRow, deltaRows, queueDelta, companionDecision, ledgerFollowUp };
}

export type CompanionRows = ReturnType<typeof createCompanionRows>;
