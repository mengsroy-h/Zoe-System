export type PriceOperationPhase = 'admitted' | 'history' | 'cancelling' | 'settled';
export type PriceOperationOutcome = 'committed' | 'compensated';

export interface PriceOperationMarker {
    token: string;
    actorUid: string;
    code: string;
    slot: string;
    birth: number;
    rowBirth: number;
    scanDate: string;
    priorCod: number;
    priorDod: number;
    wantCod: number;
    wantDod: number;
    phase: PriceOperationPhase;
    outcome?: PriceOperationOutcome;
}

export interface ScanPendingMarker {
    intent: string;
    actorUid: string;
    code: string;
    birth: number;
    slot: string;
    payloadHash: string | undefined;
}

export interface PickupTransition {
    intent: string;
    actorUid: string;
    scope: string;
    scanDate: string;
    itemId: string;
    code: string;
    epoch: number;
    birth: number;
    restored: number;
    closed: boolean;
    closedAt: number;
    changes: number;
}

export interface ParcelBarcode {
    code?: string;
    cod?: number | undefined;
    dod?: number | undefined;
    locker?: string;
    isClosed?: boolean | undefined;
    isDeducted?: boolean;
    isFromDeletion?: boolean | undefined;
    time?: string;
    createdAt?: number;
    closedAt?: number | undefined;
    closedBy?: string;
    lockerUpdatedAt?: number;
    lockerUpdatedBy?: string;
    lockerRevision?: number;
    trashClaim?: string;
    trashClaimAt?: number;
    pickupTransition?: PickupTransition;
    restoredAt?: number;
    ztoSignedAt?: number;
    ztoReturnedAt?: number;
    ztoMisplacedAt?: number;
    ztoSentOutAt?: number;
    ztoSignedExact?: boolean;
    scanIntent?: string;
    src?: string;
}

export interface ParcelRow {
    id?: string | undefined;
    cod?: number | undefined;
    dod?: number | undefined;
    price?: number | undefined;
    count?: number | undefined;
    phone?: string;
    barcode?: string | undefined;
    locker?: string;
    isClosed?: boolean | undefined;
    isCalled?: boolean;
    callMark?: string;
    callMarkTime?: number;
    createdAt?: number;
    closedAt?: number | undefined;
    scanDate?: string | undefined;
    time?: string | undefined;
    lockerUpdatedAt?: number;
    lockerUpdatedBy?: string;
    lockerRevision?: number;
    barcodes?: ParcelBarcode[] | undefined;
    restoreClaimId?: string;
    restoreClaimToken?: string;
    restoreAddedCodes?: string;
    clearClaim?: { token: string; claimedAt: number; trashGeneration?: number; deletedAt?: number };
    origins?: Record<string, string>;
    scanPending?: Partial<ScanPendingMarker> & Record<string, unknown>;
    pricePending?: Partial<Omit<PriceOperationMarker, 'phase' | 'outcome'>> & { phase?: string; outcome?: string } | undefined;
    restoredAt?: number;
}

export interface ParcelRestoreClaim {
    token: string;
    claimedAt: number;
    targetId?: string;
}

export type LegacyRestoreClaimString = string & { token?: never; claimedAt?: never; targetId?: never };
export type ParcelRestoreClaimView = Partial<ParcelRestoreClaim> | LegacyRestoreClaimString;

export interface DeletedParcelRow extends ParcelRow {
    deletedAt?: number | undefined;
    isFromDeletion?: boolean | undefined;
    trashReason?: string | undefined;
    restoreClaim?: ParcelRestoreClaimView;
    trashMode?: string;
    restoreBlocked?: boolean;
    trashGeneration?: number | undefined;
    restoreAttestationId?: string;
    restorePublication?: number;
    ztoTerminalDecision?: 'signed' | 'returned';
}
