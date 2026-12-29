import { elapsedSince } from '../core/elapsed';
import { SCAN_OPERATIONS_ROOT } from '../domain/scan-protocol';

export const SB_WRITE_SLOT_AGING_MS = 4000;

export function writeSlotPriority(fn: string, args: { p_ops?: unknown } | null | undefined) {
    if (fn !== 'zoe_write' || !Array.isArray(args?.p_ops) || !args.p_ops.length) return 6;
    const ops = args.p_ops as Array<{ p?: unknown; v?: unknown } | null | undefined>;
    for (const op of ops) {
        if (Array.isArray(op?.p) && op.p[0] === SCAN_OPERATIONS_ROOT) {
            const phase = op.v && typeof op.v === 'object' ? (op.v as { phase?: unknown }).phase : null;
            if (phase === 'committed' || phase === 'cancelled') return 6;
            if (phase === 'prepared') return 3;
            if (phase === 'admitted') return 1;
        }
    }
    if (ops.length === 1 && Array.isArray(ops[0]?.p)) {
        const root = ops[0].p[0];
        if (root === 'zoew_barcode_registry') return 2;
        if (root === 'zoew_monthly_revenue_cod_dod') return 4;
        if (root === 'zoew_scan_history_cod_dod') return 5;
    }
    return 6;
}

export function createWriteSlot(sessionOpen: (epoch: number) => boolean, closedError: () => Error) {
    let writeSlotBusy = false;
    let writeSlotGen = 0;
    let writeSlotOrder = 0;
    const writeSlotQueue: Array<{ priority: number; seq: number; queuedAt: number; grant: () => void; cancel: () => void }> = [];

    const grantNextWriteSlot = () => {
        if (writeSlotBusy || !writeSlotQueue.length) return;
        let bestIdx = 0;
        let best = writeSlotQueue[0];
        let bestPrio = elapsedSince(best.queuedAt) >= SB_WRITE_SLOT_AGING_MS ? 99 : best.priority;
        for (let i = 1; i < writeSlotQueue.length; i++) {
            const cand = writeSlotQueue[i];
            const prio = elapsedSince(cand.queuedAt) >= SB_WRITE_SLOT_AGING_MS ? 99 : cand.priority;
            if (prio > bestPrio || prio === bestPrio && cand.seq < best.seq) {
                bestIdx = i;
                best = cand;
                bestPrio = prio;
            }
        }
        writeSlotQueue.splice(bestIdx, 1);
        writeSlotBusy = true;
        best.grant();
    };
    const wakeAllWriteSlotWaiters = () => {
        writeSlotGen++;
        writeSlotBusy = false;
        const list = writeSlotQueue.splice(0);
        for (const entry of list) entry.cancel();
    };
    const acquireWriteSlot = async (epoch: number, admitted: () => boolean, priority: number) => {
        if (!sessionOpen(epoch) || !admitted()) throw closedError();
        const slotGen = writeSlotGen;
        if (!writeSlotBusy) {
            writeSlotBusy = true;
        } else {
            await new Promise<void>((resolve, reject) => {
                writeSlotQueue.push({
                    priority,
                    seq: ++writeSlotOrder,
                    queuedAt: Date.now(),
                    grant: resolve,
                    cancel: () => reject(closedError())
                });
            });
        }
        let released = false;
        const release = () => {
            if (released) return;
            released = true;
            if (slotGen !== writeSlotGen) return;
            writeSlotBusy = false;
            grantNextWriteSlot();
        };
        if (!sessionOpen(epoch) || !admitted()) {
            release();
            throw closedError();
        }
        return release;
    };
    return { acquireWriteSlot, wakeAllWriteSlotWaiters };
}
