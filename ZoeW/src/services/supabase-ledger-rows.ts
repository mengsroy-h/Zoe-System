import { cloneCanonical, exportVal } from './supabase-rtdb-nodes';
import type { LedgerJournalIntent } from '../domain/ledger';
import type { SbNode, SbOp, SupabaseDatabase, SupabaseHooks, SupabaseRules } from './supabase-types';
import type { WriteJournalIntent, WriteJournalRow } from './write-journal';
import { must } from '../core/check';

type LedgerRules = NonNullable<SupabaseRules['ledgerJournal']>;

export function createLedgerRows(db: SupabaseDatabase, hooks: SupabaseHooks, writeJournal: SupabaseRules['writeJournal'] | null, ledgerRules: LedgerRules | null, serverValueAt: (path: string[]) => SbNode) {
    const rules = () => must(ledgerRules, 'ledger rules');
    const journal = () => must(writeJournal, 'write journal');

    const standaloneDelta = (intent: WriteJournalIntent | null | undefined) => !!(ledgerRules && intent && typeof intent === 'object' && intent.kind === 'revenue-delta');

    const standaloneDeltaRow = (row: WriteJournalRow | null | undefined) => !!(row && standaloneDelta(row.intent) && Array.isArray(row.ops)
        && row.ops.length === (row.intent?.month ? 2 : 1) && row.ops.every((op) => op.k === 'cas'));

    const neverSentRow = (row: { stage?: string; uncertain?: boolean }) => row.stage === 'queued' && row.uncertain !== true;

    const unsentRow = (row: WriteJournalRow): WriteJournalRow => ({ ...row, stage: 'queued', sentAfter: 0, uncertain: false });

    const soleDeltaRow = (row: WriteJournalRow) => standaloneDeltaRow(row) && !journal().list(row.scope, row.topic).some((x) => x.opId === must(row.intent, 'intent').follows);

    const deltaRows = (scope: string, topic: string, intent: WriteJournalIntent | undefined) => journal().list(scope, topic).filter((row) => row.intent && row.intent.token === intent?.token && row.opId !== intent?.follows);

    const queueDelta = (scope: string, topic: string, opId: string, ops: SbOp[], intent: WriteJournalIntent) => {
        const earlier = deltaRows(scope, topic, intent).filter((row) => neverSentRow(row) && row.opId !== opId);
        if (!journal().put(unsentRow({ v: 1, scope, topic, opId, ops, queuedAt: Date.now(), writeProtocol: 2, intent } as WriteJournalRow))) return;
        for (const row of earlier) journal().remove(scope, topic, row.opId);
    };

    const ledgerDecision = (row: WriteJournalRow): LedgerJournalIntent | 'hold' | null => {
        const intent = row.intent as LedgerJournalIntent;
        const sides = row.ops.map((op, i) => {
            const side = i ? rules().monthSide(intent) : intent;
            const [server, prior] = [serverValueAt(op.p), op.x === undefined ? null : op.x].map((node) => exportVal(cloneCanonical(node)));
            return { witnessed: rules().witness(server, prior, side), superseded: () => rules().superseded(server, prior, side) };
        });
        if (sides.some((side) => side.witnessed === 'applied')) return null;
        return neverSentRow(row) || sides.some((side) => side.witnessed === 'not-applied' || !side.superseded()) ? intent : 'hold';
    };

    const ledgerFollowUp = async ({ intent, opId }: { intent: LedgerJournalIntent; opId: string }, current: () => boolean) => {
        if (!current()) return false;
        let day: unknown;
        let monthApplied = false;
        const updater = Object.assign((latest: unknown) => {
            if (!current() || rules().witness(latest, null, intent) === 'applied') return;
            day = latest;
            return rules().update(latest, intent);
        }, { connectionIntent: { ...intent, follows: opId }, txOutcomeWitness: (server: unknown, prior: unknown) => rules().witness(server, prior, intent) },
        intent.month ? { txPartner: { path: 'zoew_monthly_revenue_cod_dod', required: true, next: (months: unknown) => {
            monthApplied = rules().witness(months, null, rules().monthSide(intent)) === 'applied';
            return monthApplied ? undefined : rules().plan([day, months], intent)[1];
        } } } : {});
        try {
            const result = await db.runTransaction<unknown>(db.ref(intent.bucket === 'daily' ? 'zoew_daily_revenue_cod_dod/' + intent.key : 'zoew_monthly_revenue_cod_dod'), updater);
            return monthApplied || !!(result && (result.committed || rules().witness(result.snapshot?.val(), null, intent) === 'applied'));
        } catch (e) { hooks.onListenerError(e); return false; }
    };

    return { standaloneDelta, standaloneDeltaRow, neverSentRow, unsentRow, soleDeltaRow, deltaRows, queueDelta, ledgerDecision, ledgerFollowUp };
}

export type LedgerRows = ReturnType<typeof createLedgerRows>;
