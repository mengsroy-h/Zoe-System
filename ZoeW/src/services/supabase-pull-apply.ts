import { isValidKey } from '../core/rtdb-key';
import { MAX_DEPTH, SbRpcError, setAt } from './supabase-rtdb-nodes';
import type { CachedDocs } from './supabase-docs-cache';
import type { DocView } from './supabase-doc-view';
import type { LiveState } from './supabase-live';
import type { SbNode } from './supabase-types';

type PullPatch = { p: string[]; v: SbNode };
type PullRow = { r: string; k: string; v?: SbNode; s: number; d?: PullPatch[] };
export type PullReply = { rows: PullRow[]; seq: number; head?: number | null; reset?: boolean; more?: boolean; tenant?: string };
export type ApplyPull = (res: PullReply | null | undefined) => asserts res is PullReply;

export type PullTools = Pick<DocView, 'server' | 'answeredSeqs' | 'clearServerView' | 'putDocIn' | 'putDoc'> & { expectCacheTenant: (tenant: string | null) => void };

export function createPullApply(live: LiveState, tools: PullTools) {
    const { server, answeredSeqs, clearServerView, putDocIn, putDoc, expectCacheTenant } = tools;

    const seedFromCache = (rec: CachedDocs) => {
        for (const d of rec.docs) putDoc(d[0], d[1], d[2] as SbNode, d[3]);
        live.cursor = rec.cursor;
        expectCacheTenant(rec.tenant);
    };

    const applyPull: ApplyPull = (res) => {
        if (!res || !Array.isArray(res.rows)) throw new SbRpcError('bad pull response', 'bad_response', 0, '');
        if (res.reset) {
            if (!live.pullStage) live.pullStageFrom = live.cursor;
            live.pullStage = new Map();
            live.pullStageAbove = typeof res.head === 'number' && Number.isFinite(res.head) ? Math.max(res.seq, res.head) : res.seq;
        }
        const target = live.pullStage || server;
        const updates: Array<PullRow & { v: SbNode }> = [];
        for (const row of res.rows) {
            let value = row.v === undefined ? null : row.v;
            if (Object.prototype.hasOwnProperty.call(row, 'd')) {
                const previous = target.get(row.r)?.get(row.k);
                if (previous && previous.s >= row.s) continue;
                if (res.reset || !previous || previous.v === null || !Array.isArray(row.d)) throw new SbRpcError('delta basis missing', 'bad_delta', 0, '');
                value = previous.v;
                for (const patch of row.d) {
                    if (!patch || !Array.isArray(patch.p) || patch.p.length > MAX_DEPTH || !patch.p.every(isValidKey) || !Object.prototype.hasOwnProperty.call(patch, 'v'))
                        throw new SbRpcError('invalid delta', 'bad_delta', 0, '');
                    value = setAt(value, patch.p, patch.v);
                }
            }
            updates.push({ ...row, v: value });
        }
        for (const row of updates) putDocIn(target, row.r, row.k, row.v, row.s);
        if (live.pullStage && !res.more) {
            const stage = live.pullStage;
            const regressed = live.pullStageFrom > live.pullStageAbove;
            live.pullStage = null;
            live.pullStageFrom = 0;
            server.forEach((docs, root) => docs.forEach((entry, key) => {
                if (entry.s > live.pullStageAbove && (!regressed || answeredSeqs.get(root + '/' + key) === entry.s)) putDocIn(stage, root, key, entry.v, entry.s);
            }));
            clearServerView();
            stage.forEach((docs, root) => server.set(root, docs));
        }
    };

    return { seedFromCache, applyPull };
}
