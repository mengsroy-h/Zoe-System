export type MoneyOutcomeKind =
    | 'daily-unsaved'
    | 'monthly-unsaved'
    | 'collected-unsaved'
    | 'collected-unsynced'
    | 'collected-pending'
    | 'collected-synced-late'
    | 'pickup-pending'
    | 'pickup-unrecorded'
    | 'pickup-clock-unsure'
    | 'pickup-mismatch'
    | 'pickup-unverified'
    | 'cleanup-waiting'
    | 'cleanup-money-pending'
    | 'cleanup-unverified'
    | 'purge-waiting'
    | 'storage-full';

export type MoneyOutcome =
    | { kind: MoneyOutcomeKind }
    | { kind: 'cleanup-at-risk'; itemId: string }
    | { kind: 'cleanup-resumed'; count: number }
    | { kind: 'adjustment-refused'; day: string; cod: number; dod: number; count: number }
    | { kind: 'scans-await-collected' | 'scans-unconfirmed'; count: number; codes: readonly (string | undefined)[] }
    | { kind: 'price-resumed' | 'price-not-resumed' | 'scan-refunding' | 'scan-refunded' | 'scan-cancelled' | 'scan-proof-expired'; code: string | undefined };
