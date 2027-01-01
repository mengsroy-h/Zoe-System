export type ScanConfirmationOutcome = 'saving' | 'saved' | 'pending' | 'skipped' | 'unsaved';

export type ScanReport = (outcome: ScanConfirmationOutcome, typed?: { phone: string; cod: number; dod: number }) => void;

export interface ManualScanFill {
    phone?: string | undefined;
    cod?: number | undefined;
    dod?: number | undefined;
    src?: 'zto' | 'sheet' | undefined;
}
