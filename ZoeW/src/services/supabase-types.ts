import type { BackendAccount, BackendApp, BackendAuth, BackendConfig, BackendDatabaseFeatures, BackendPersistence, BackendPickupCleanupItem, BackendPickupCleanupResult, BackendPickupResetRequest, BackendPickupResetResult, BackendReference, BackendScanCommitItem, BackendScanCommitResult, BackendSdk, BackendSnapshot, BackendTokenResult, BackendTransactionResult, BackendUser, BackendRecoveryNote } from './backend-types';
import type { LEDGER_JOURNAL_RULES } from '../domain/ledger';
import type { boundedRegistryPurgeIntent, registryPurgeBindingHash, registryPurgeRowOps } from '../domain/registry-purge-proof';
import type { unprovenWriteOwner } from '../domain/unproven-write';
import type { DocsCacheOptions } from './supabase-docs-cache-link';
import type { PickupResetRules } from './supabase-pickup-reset-rpc';
import type { createSupabaseTransport } from './supabase-transport';
import type { WriteJournalRow, createLocalWriteJournal } from './write-journal';

export type SupabaseTransport = ReturnType<typeof createSupabaseTransport>;

export interface SupabaseSession {
    accessToken: string;
    user: { id: string; email: string };
}

export interface SupabaseUser extends BackendUser {
    _session: SupabaseSession;
    emailVerified: boolean;
    isAnonymous: boolean;
    providerData: unknown[];
    providerId: string;
}

export interface SupabaseAuth extends BackendAuth {
    app: SupabaseApp;
    currentUser: SupabaseUser | null;
    _transport: SupabaseTransport;
    _listeners: Set<(user: SupabaseUser | null) => void>;
    _ready: boolean;
    _account: BackendAccount | null;
    _accountUnverified: boolean;
    _verifyAccount?: () => Promise<string | null>;
    _onChange?: (callback: (user: SupabaseUser | null) => void) => () => void;
    _signIn?: (email: string, password: string) => Promise<{ user: SupabaseUser; providerId: string; operationType: string }>;
    _signOut?: () => Promise<void>;
    _setPersistence?: (persistence: BackendPersistence) => Promise<void>;
    _close?: () => void;
}

export interface SupabaseReference<T = unknown> extends BackendReference<T> {
    _db: SupabaseDatabase;
    _path: string[];
    child(path: string): SupabaseReference;
    isEqual(other: SupabaseReference): boolean;
}

export interface SupabaseDatabase extends BackendDatabaseFeatures {
    readonly _sb: true;
    ref<T = unknown>(path?: string): SupabaseReference<T>;
    onValue<T>(reference: BackendReference<T>, callback: (snapshot: BackendSnapshot<T>) => void, onError?: (error: Error) => void): () => void;
    off(reference: BackendReference): void;
    get<T>(reference: BackendReference<T>): Promise<BackendSnapshot<T>>;
    getForHealth<T>(reference: BackendReference<T>, timeoutMs: number, current: () => boolean, signal?: AbortSignal): Promise<BackendSnapshot<T>>;
    findBarcodeHolders(code: string): Promise<[Record<string, unknown> | null, Record<string, unknown> | null] | null>;
    set<T>(reference: BackendReference<T>, value: NoInfer<T> | null): Promise<void>;
    update(reference: BackendReference, values: Record<string, unknown>): Promise<void>;
    runTransaction<T>(reference: BackendReference<T>, updater: (value: NoInfer<T> | null) => NoInfer<T> | null | undefined): Promise<BackendTransactionResult<T>>;
    executePickupReset(reference: BackendReference, request: BackendPickupResetRequest, current?: () => boolean): Promise<BackendPickupResetResult>;
    pickupResetStatus: NonNullable<BackendSdk['pickupResetStatus']>;
    commitScanOperations(items: BackendScanCommitItem[], current?: () => boolean): Promise<BackendScanCommitResult | null>;
    cleanupPickupBatch(items: BackendPickupCleanupItem[], current?: () => boolean): Promise<BackendPickupCleanupResult | null>;
    goOnline(): void;
    goOffline(): void;
    setTenantTopic(topic: string | null): void;
    setAuthed(authed: boolean, scope?: string | null): void;
    resetForSignOut(): void;
    onBrowserOnline(): void;
    onBrowserOffline(): void;
    start(): void;
    close(reason?: string): void;
    cursor(): number;
    isReady(): boolean;
    resumeAcceptedSession(): boolean;
    snapshotState(): { cursor: number; docs: Record<string, unknown> };
}

export type SbNode = null | boolean | number | string | SbTree;
export interface SbTree { [key: string]: SbNode }

export type SbOp = { p: string[] } & ({ k: 'set'; v: SbNode; x?: undefined; d?: undefined }
    | { k: 'cas'; v: SbNode; x: SbNode; d?: undefined }
    | { k: 'inc'; d: number; v?: undefined; x?: undefined });

export type SbFailure = Error & { code: string; txOutcome?: string; txServerUnread?: boolean; noRetry?: boolean; blockedOpId?: string };

export interface PendingWrite {
    seq: number;
    since: number;
    keys: string[];
    ops: SbOp[];
    overlay: boolean;
    scope: string | null;
    topic: string | null;
    opId?: string;
    done?: Promise<unknown>;
}

export type SupabaseReplyDoc = { r: string; k: string; v?: SbNode; s?: number | null };

export type SupabaseWriteReply = { ok?: boolean; conflict?: boolean; now?: unknown; at?: unknown; value?: SbNode; docs?: SupabaseReplyDoc[]; seq?: unknown; startSeq?: unknown } | null | undefined;

export type SupabaseRpc = (fn: string, args: Record<string, unknown>, intent?: unknown, unjournaled?: boolean, writeTopic?: string | null, ownerCurrent?: () => boolean) => Promise<unknown>;

export interface SupabaseSessionView {
    readonly closed: boolean;
    readonly authed: boolean;
    readonly sessionEpoch: number;
    readonly authScope: string | null;
    readonly tenantTopic: string | null;
}

export interface SupabaseHooks {
    writeSessionWitness?: () => () => boolean;
    onListenerError: (error: unknown) => void;
    onSynced: () => void;
    onForbidden: (error?: unknown) => void;
    onTxOutcomeUnknown: (path: string[], topic: string | null) => void;
    onWriteRecovery?: ((note?: BackendRecoveryNote) => void) | undefined;
    onClockSkew: (offsetMs: number) => void;
}

export interface SupabaseRules {
    writeJournal?: ReturnType<typeof createLocalWriteJournal<WriteJournalRow>> | null;
    ledgerJournal?: typeof LEDGER_JOURNAL_RULES | null;
    unprovenWrite?: typeof unprovenWriteOwner | null;
    registryPurge?: { intent: typeof boundedRegistryPurgeIntent; hash: typeof registryPurgeBindingHash; rowOps?: typeof registryPurgeRowOps } | null;
    pickupReset?: PickupResetRules | null;
}

export interface SupabaseDatabaseOptions extends SupabaseRules, DocsCacheOptions {
    rpcTimeoutMs?: number;
    retryStepsMs?: number[];
    pollFallbackMs?: number;
    pullPage?: number;
    deltaPull?: boolean;
}

export interface SupabaseEnv extends SupabaseRules, Pick<DocsCacheOptions, 'docsCache'> {
    onListenerError: (error: unknown) => void;
    onAccountBlocked: (message: string) => void;
    onTenantChanged?: (before: string, after: string) => void;
    onSessionEnded?: (message: string) => void;
    onClockSkew?: (message: string) => void;
    onTxOutcomeUnknown?: (path: string[], scope: string) => void;
    onWriteRecovery?: ((note?: BackendRecoveryNote) => void) | undefined;
    dbOptions?: SupabaseDatabaseOptions;
}

export interface SupabaseApp extends BackendApp {
    options: BackendConfig;
    _transport: SupabaseTransport;
    _db: SupabaseDatabase | null;
    _auth: SupabaseAuth | null;
    _tenantTopic: string | null;
    _unlisten?: (() => void) | null;
}

export interface SupabaseSdk extends BackendSdk {
    initializeApp(config: BackendConfig): SupabaseApp;
    getApps(): SupabaseApp[];
    getAuth(app: BackendApp): SupabaseAuth;
    getDatabase(app: BackendApp): SupabaseDatabase;
    getIdTokenResult(user: BackendUser): Promise<BackendTokenResult>;
}
