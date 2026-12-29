export type ScanConfirmationOutcome = 'saving' | 'saved' | 'pending' | 'skipped' | 'unsaved';

export type ScanReport = (outcome: ScanConfirmationOutcome, typed?: { phone: string; cod: number; dod: number }) => void;

export interface ManualScanFill {
    phone?: string;
    cod?: number;
    dod?: number;
    src?: 'zto' | 'sheet';
}
