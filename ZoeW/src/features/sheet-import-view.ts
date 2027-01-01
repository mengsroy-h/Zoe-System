export type SheetTone = 'ok' | 'warn' | 'bad';

export type SheetImportView = {
    msgs: Record<string, { text: string; kind: SheetTone } | null>;
    summary: { url: string } | null;
    sheetNames: string[];
    sheetValue: string;
    mapping: Record<string, { options: { value: string; label: string }[]; value: string }>;
    chips: { text: string; kind: SheetTone | '' }[];
    previewRows: string[][];
};

export function emptySheetImportView(): SheetImportView {
    return { msgs: {}, summary: null, sheetNames: [], sheetValue: '', mapping: {}, chips: [], previewRows: [] };
}
