export interface ZtoWireRow {
    barcode?: unknown;
    phone?: unknown;
    cod?: unknown;
    dod?: unknown;
    at?: unknown;
    ztoClosed?: unknown;
    skip?: unknown;
    from?: unknown;
}

export interface ZtoWireScan extends ZtoWireRow {
    at: string;
    problemAt?: unknown;
    misplaced?: unknown;
    sentOut?: unknown;
    sentUnverified?: unknown;
}

export interface ZtoReturnedScan {
    barcode: string;
    at: string;
    leftAt?: string;
    sentLaterAt?: string;
    misplaced?: boolean;
    problemAt?: string;
    sentOut?: boolean;
    sentUnverified?: boolean;
}

export type ZtoScanState = 'ok' | 'partial' | 'failed' | 'off';

export interface ZtoReturnedRead {
    returned: ZtoReturnedScan[];
    state: ZtoScanState;
    sentState: ZtoScanState;
}

export interface ZtoSignedRead {
    measured: boolean;
    codes: string[];
    signedRows?: ZtoWireRow[];
    truncated: boolean;
    partial: boolean;
    signedMismatch?: number;
}

export interface ZtoListBody {
    rows: ZtoWireRow[];
    maxPages?: unknown;
    tabPages?: Partial<Record<string, unknown>> | null;
    [field: string]: unknown;
}

export type ZtoDayRange = { from: string; to: string };

export interface ZtoVerdict {
    closed: boolean | null;
    at: number;
    signedAt?: number;
    signedAtExact?: boolean;
    signedAtPending?: string | number | undefined;
}
