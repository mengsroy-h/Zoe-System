import type { DeletedParcelRow, ParcelBarcode, ParcelRow } from './parcel';
import type { TrashGenerationOwner } from '../services/trash-generation';
import type { BackendTransactionPartner, BackendTransactionResult } from '../services/backend-types';
import type { LedgerBucketView, PickupContext } from './statistics';
import type { TrashConsumption } from './trash-generation';
import { firebaseState } from '../core/state';
import { captureClockOperation } from '../core/clock';

export type CleanupRow = DeletedParcelRow | null | undefined;

export type CleanupTrash = DeletedParcelRow & { id: string };

export type ClaimedParcel = DeletedParcelRow & { barcodes: ParcelBarcode[] };

export type ClaimedTrash = ClaimedParcel & { id: string };

export type CleanupBarcode = ParcelBarcode | null | undefined;

export type CleanupHoldOf = (barcode: CleanupBarcode) => number;

export type CleanupCurrent = () => boolean;

export type CleanupOwner = TrashGenerationOwner | null | undefined;

export type CleanupFailure = { code?: unknown; message?: unknown; txOutcome?: unknown; trashNotSent?: unknown; putBack?: Promise<BackendTransactionResult<ParcelRow>> } | null | undefined;

export type CleanupLedgerPrior = { d: string[]; m: string[] };

export type CleanupLedgerMonths = Partial<Record<string, LedgerBucketView>>;

export type CleanupLedgerNode = LedgerBucketView | CleanupLedgerMonths;

export type CleanupLedgerUpdater = { (latest: CleanupLedgerNode | null): CleanupLedgerNode | undefined; txOutcomeWitness?: (server: CleanupLedgerNode | null) => 'applied' | 'not-applied' | null };

type CleanupKept = { id: string | undefined; trash: boolean; closed: boolean };

export type CleanupCollected = { closed: ParcelBarcode[]; kept: Map<string | undefined, CleanupKept> };

export type CleanupPickupContext = PickupContext & { resetCancelled?: boolean };

export type CleanupUpdater = { (current: ParcelRow | null): ParcelRow | null | undefined; txPartner?: BackendTransactionPartner; txOutcomeWitness?: (server: ParcelRow | null) => 'applied' | 'not-applied' | 'unknown' };

export type CleanupRestoreProof = { receipt: TrashConsumption; history: Record<string, ParcelRow> };

export type CleanupOptions = { hold?: readonly unknown[]; codes?: readonly unknown[]; returnedAt?: unknown } | null;

export type CleanupJournalOwner = {
    release: (() => void) | null;
    settled: Promise<void>;
    db: typeof firebaseState.db;
    generation: number;
    operations: Set<object>;
    hold?: CleanupCurrent;
};

export interface CleanupOperation {
    clock: ReturnType<typeof captureClockOperation>;
    journal: Map<string, CleanupJournalOwner>;
    scope: string;
    journalId: string;
    claim?: string | undefined;
    deletedAt: number;
    trashGeneration: number | null;
    trashTargetId: string | null;
}

export type CleanupStanding = { state: 'wait' | 'ours' | 'empty' | 'replaced'; occupant?: CleanupRow; receipt?: undefined }
    | { state: 'purged' | 'restored'; receipt: TrashConsumption; occupant?: undefined };

export type CleanupSlotPlan = Pick<CleanupOperation, 'deletedAt' | 'trashGeneration' | 'trashTargetId'> & { clock?: CleanupOperation['clock'] };

export interface CleanupRevenue {
    scanDate: string;
    cod?: number | undefined;
    dod?: number | undefined;
    count?: number | undefined;
}

export interface CleanupJournalRecord {
    id: string;
    reason?: string;
    trashItem: CleanupTrash;
    scope?: string;
    actorUid?: string;
    journalId?: string;
    journalAt?: number;
    claim?: string | undefined;
    fenced?: boolean;
    nowhere?: { since: number; seen: number };
    stage?: string;
    revenue?: CleanupRevenue | null;
    ledger?: string;
    prior?: CleanupLedgerPrior;
    tries?: number;
    collectedTries?: number;
    outcome?: string;
    unverifiedReported?: boolean;
    switchReported?: boolean;
    pickupDate?: string;
    pickupResetEpoch?: number;
    pickupUid?: string;
    pickupHold?: string;
    pickupOutcome?: string;
    pickupObservedResetEpoch?: number;
    pickupCompletedAt?: number;
}

export type CleanupJournalEntry = CleanupJournalRecord & { scope: string; actorUid: string };

export type CleanupResumeResult = { restored: number; unverified: number };
