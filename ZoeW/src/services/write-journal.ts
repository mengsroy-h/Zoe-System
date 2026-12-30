import type { SbOp } from './supabase-types';

export interface WriteJournalBase {
    v: number;
    scope: string;
    topic: string;
    opId: string;
    ops: unknown[];
    sentAfter: number;
    queuedAt?: number;
}

export type WriteJournalIntent = { token?: unknown; follows?: string; kind?: unknown; companion?: unknown; month?: unknown };

export interface WriteJournalRow extends WriteJournalBase {
    ops: SbOp[];
    stage?: string;
    writeProtocol?: number;
    uncertain?: boolean;
    discarded?: boolean;
    awaitingRecovery?: boolean;
    intent?: WriteJournalIntent;
    purgeHash?: string;
}

type JournalStorage = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;

export const WRITE_JOURNAL_PREFIX = 'zoew_connection_writes_v1:';
export const WRITE_JOURNAL_MAX_BYTES = 4 * 1024 * 1024;

export function createLocalWriteJournal<Row extends WriteJournalBase = WriteJournalRow>(storage?: JournalStorage | null) {
    const store = () => { try { return storage === undefined ? window.localStorage : storage; } catch (e) { return null; } };
    const key = (scope: string, topic: string, id: string) => WRITE_JOURNAL_PREFIX + encodeURIComponent(scope) + ':' + encodeURIComponent(topic) + ':' + id;
    return {
        available() { return !!store(); },
        list(scope: string, topic: string) {
            const target = store();
            if (!target) throw new Error('Write journal unavailable');
            const prefix = key(scope, topic, '');
            const rows: Row[] = [];
            for (let i = 0; i < target.length; i++) {
                const name = target.key(i);
                if (!name || !name.startsWith(prefix)) continue;
                let row = null;
                try { row = JSON.parse(target.getItem(name) || 'null'); } catch (e) { row = null; }
                if (!row || row.v !== 1 || row.scope !== scope || row.topic !== topic || !/^[A-Za-z0-9_-]{16,64}$/.test(row.opId)
                    || !Array.isArray(row.ops) || !row.ops.length || !Number.isFinite(row.sentAfter) || row.sentAfter < 0) continue;
                rows.push(row);
            }
            return rows.sort((a, b) => (a.queuedAt || 0) - (b.queuedAt || 0) || a.opId.localeCompare(b.opId));
        },
        put(row: Row) {
            try {
                const target = store(); const text = JSON.stringify(row);
                if (!target || text.length > WRITE_JOURNAL_MAX_BYTES) return false;
                target.setItem(key(row.scope, row.topic, row.opId), text);
                return true;
            } catch (e) { return false; }
        },
        remove(scope: string, topic: string, id: string) {
            try { const target = store(); if (!target) return false; target.removeItem(key(scope, topic, id)); return true; } catch (e) { return false; }
        }
    };
}
