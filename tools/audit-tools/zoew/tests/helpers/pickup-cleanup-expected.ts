import { normalizeBarcodesOf, stampTrashPolicy, stripHistoryOnlyMarkers } from '../../../../../ZoeW/src/domain/barcode';
import { recalcItemMoneyFromBarcodes } from '../../../../../ZoeW/src/ui/modal-stack';

// លទ្ធផលដែលការសម្អាត «យករួច» ផ្លូវចាស់ (claimAndCleanupItem('close') ➜ finishCleanup) សរសេរ ៖ ធុងសំរាម + ជួរប្រវត្តិដែលនៅសល់។
// បង្កើតពី helper ពិតរបស់ App (stripHistoryOnlyMarkers · stampTrashPolicy · recalcItemMoneyFromBarcodes · normalizeBarcodesOf)
// ហើយ pickup-cleanup-batch.test.ts ផ្ទៀងវាជាមួយ claimAndCleanupItem ពិត ដូច្នេះតេស្ត Postgres ប្រៀបធៀប RPC ជាមួយផ្លូវចាស់ពិត។
export function expectedPickupCleanup(row: any, codes: string[], trashId: string, deletedAt: number, mode: string, generation = 1) {
    const item: any = normalizeBarcodesOf(JSON.parse(JSON.stringify(row)));
    const picked = item.barcodes.filter((barcode: any) => codes.includes(barcode.code));
    const kept = item.barcodes.filter((barcode: any) => !codes.includes(barcode.code));
    let trash: any;
    let history: any = null;
    if (!kept.length) {
        trash = { ...item, id: trashId, deletedAt, isFromDeletion: true, trashReason: 'pickup',
            barcodes: item.barcodes.map((barcode: any) => ({ ...barcode, isFromDeletion: true })) };
    } else {
        trash = { ...item, barcodes: picked.map((barcode: any) => ({ ...barcode, isFromDeletion: true })), id: trashId };
        trash.count = trash.barcodes.length;
        recalcItemMoneyFromBarcodes(trash);
        trash.barcode = trash.barcodes[0].code;
        trash.deletedAt = deletedAt;
        trash.isClosed = true;
        trash.closedAt = trash.barcodes.reduce((latest: number, barcode: any) => Math.max(latest, parseFloat(barcode.closedAt) || 0), 0) || deletedAt;
        trash.isFromDeletion = true;
        trash.trashReason = 'pickup';
        history = { ...item, barcodes: kept, count: kept.length };
        recalcItemMoneyFromBarcodes(history);
        history.barcode = kept[0].code;
        history.isClosed = kept.every((barcode: any) => barcode.isClosed);
        if (history.isClosed) {
            if (!history.closedAt) history.closedAt = deletedAt;
        } else {
            delete history.closedAt;
        }
    }
    trash.barcodes.forEach((barcode: any) => { delete barcode.trashClaim; delete barcode.trashClaimAt; });
    stripHistoryOnlyMarkers(trash);
    trash.trashGeneration = generation;
    stampTrashPolicy(trash, mode);
    return { trash, history };
}
