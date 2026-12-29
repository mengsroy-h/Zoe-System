import { SB_OPS_PER_WRITE } from './supabase-limits';
import { assertWritable, describe, firebaseLikeError, parsePath, writeOpsFor } from './supabase-rtdb-nodes';
import type { createPurgeRpc } from './supabase-purge-rpc';
import type { createWriteQueue } from './supabase-write-queue';
import type { SbOp, SupabaseDatabase, SupabaseReference, SupabaseRules } from './supabase-types';

export type DbWriteTools = Pick<ReturnType<typeof createWriteQueue>, 'enqueueWrite'> & Pick<ReturnType<typeof createPurgeRpc>, 'purgeLikeOps'>;

export function attachDbWrites(db: SupabaseDatabase, purgeRules: SupabaseRules['registryPurge'] | null, tools: DbWriteTools) {
    const { enqueueWrite, purgeLikeOps } = tools;

    db.set = <T>(ref: SupabaseReference<T>, value: NoInfer<T> | null) => {
        const path = ref._path;
        assertWritable('set', path);
        const ops = writeOpsFor(path, value);
        return enqueueWrite(ops, path, true).then(() => undefined);
    };

    db.update = (ref: SupabaseReference, values: Record<string, unknown>) => {
        const base = ref._path;
        if (base[0] === '.info') assertWritable('update', base);
        if (values === null || typeof values !== 'object' || Array.isArray(values)) {
            throw new Error('update() failed: first argument must be an object containing the children to replace');
        }
        const ops: SbOp[] = [];
        const paths: string[][] = [];
        for (const rel of Object.keys(values)) {
            const full = base.concat(parsePath(rel));
            assertWritable('update', full);
            paths.push(full);
            ops.push(...writeOpsFor(full, values[rel]));
        }
        const seen = new Set(paths.map(describe));
        if (seen.size !== paths.length) throw new Error('update() failed: the same path is written twice');
        for (const full of paths) {
            for (let n = 1; n < full.length; n++) {
                const prefix = describe(full.slice(0, n));
                if (seen.has(prefix)) throw new Error('update() failed: path ' + prefix + ' is an ancestor of another path ' + describe(full));
            }
        }
        if (!ops.length) return Promise.resolve();
        if (purgeLikeOps(ops)) {
            if (!purgeRules?.intent(ops)) throw Object.assign(firebaseLikeError('write_recovery_pending', base), { txOutcome: 'not-applied', noRetry: true });
            return enqueueWrite(ops, base, true, true).then(() => undefined);
        }
        if (ops.length > SB_OPS_PER_WRITE && ops.some((op) => op.k === 'inc')) {
            throw new Error('update() failed: ' + ops.length + ' paths with increment() exceed the atomic write limit of ' + SB_OPS_PER_WRITE);
        }
        const writes: Array<Promise<unknown>> = [];
        for (let i = 0; i < ops.length; i += SB_OPS_PER_WRITE) writes.push(enqueueWrite(ops.slice(i, i + SB_OPS_PER_WRITE), base, true));
        return Promise.all(writes).then(() => undefined);
    };
}
