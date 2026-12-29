import type { SbNode } from './supabase-types';
import type { SbRpcError } from './supabase-rtdb-nodes';

export type Timer = ReturnType<typeof setTimeout>;
export type DocEntry = { v: SbNode; s: number };
export type DocMap = Map<string, DocEntry>;

export interface LiveState {
    cursor: number;
    pullFullHead: number | null;
    serverTenant: string | null;
    sessionEpoch: number;
    authScope: string | null;
    ready: boolean;
    pullStage: Map<string, DocMap> | null;
    pullStageAbove: number;
    pullStageFrom: number;
    syncing: boolean;
    wantSync: boolean;
    online: boolean;
    connected: boolean;
    retryAttempt: number;
    retryTimer: Timer | null;
    pollTimer: Timer | null;
    tenantTopic: string | null;
    forbidden: SbRpcError | null;
    closed: boolean;
    authed: boolean;
    dirtyAll: boolean;
    writeRpcInFlight: number;
    deltaPull: boolean;
}

export function createLiveState(deltaPull: boolean): LiveState {
    return {
        cursor: 0, pullFullHead: null, serverTenant: null, sessionEpoch: 0, authScope: null, ready: false,
        pullStage: null, pullStageAbove: 0, pullStageFrom: 0, syncing: false, wantSync: false, online: true, connected: false,
        retryAttempt: 0, retryTimer: null, pollTimer: null, tenantTopic: null, forbidden: null, closed: false, authed: false,
        dirtyAll: true, writeRpcInFlight: 0, deltaPull
    };
}
