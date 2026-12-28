import { captureConnectionOperation } from '../services/connection-flow';
import { createScratchCanvas, loadScratchImage } from '../platform/document-io';
import { dataState, firebaseState, scanState } from '../core/state';
import { REGISTRY_RELEASE_QUEUE_MAX, REGISTRY_RELEASE_RETRY_MAX, pendingRegistryReleases } from '../core/clock';
import { DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY } from '../core/text';
import { triggerScanAction } from '../features/scan-action';
import { dbListenerViewIsStale } from '../services/db-listeners';
import { dbOp, retryAsync } from '../services/network';
import { settlePendingScanClaim } from '../services/scan-pending';
import { cancelScanOperation, claimScanOperation } from '../services/scan-operation';
import { pickScanCode, readCanvasSymbols, scanQrReader } from '../services/scan-engine';
import { showToast } from '../ui/toast';
import { canonicalBarcodeRegistryKey } from './barcode-key';
import type { PendingScanHandle } from '../services/scan-pending';
import type { ParcelRow } from './parcel';

type RegistryRelease = [key: string, entry: { attempts: number }];

export function readImageFileBarcode(file: Blob) {
    const reader = new FileReader();
    reader.onload = function(evt) {
        decodeBarcodeFromImageDataUrl(String(evt.target?.result));
    };
    reader.onerror = function() {
        showToast("❌ មិនអាចអានរូបភាពនេះបានទេ។ សូមសាកល្បងរូបភាពផ្សេង។");
    };
    reader.readAsDataURL(file);
}

export function decodeBarcodeFromImageDataUrl(originalDataUrl: string) {
    if (!scanState.codeReader) return;
    loadScratchImage(originalDataUrl, async function (img) {
        const maxDim = 1600;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
        const baseW = Math.round(img.naturalWidth * scale);
        const baseH = Math.round(img.naturalHeight * scale);
        const canvas = createScratchCanvas();
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        for (const deg of [0, 90, 270, 180]) {
            try {
                const swap = deg === 90 || deg === 270;
                canvas.width = swap ? baseH : baseW;
                canvas.height = swap ? baseW : baseH;
                if (!ctx) throw new TypeError('CANVAS_CONTEXT_MISSING');
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                ctx.translate(canvas.width / 2, canvas.height / 2);
                ctx.rotate(deg * Math.PI / 180);
                ctx.drawImage(img, -baseW / 2, -baseH / 2, baseW, baseH);
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                const text = pickScanCode(await readCanvasSymbols(scanQrReader(true), canvas));
                if (text) {
                    triggerScanAction(text);
                    return;
                }
            } catch (err) {
            }
        }
        showToast("⚠️ រកមិនឃើញ Barcode ក្នុងរូបភាពនេះទេ។ សូមសាកល្បងថតរូបឲ្យច្បាស់ ត្រង់ៗ និងជិត Barcode ជាងនេះ ឬប្រើកាមេរ៉ាស្កេនផ្ទាល់។");
    }, function () {
        showToast("⚠️ រកមិនឃើញ Barcode ក្នុងរូបភាពនេះទេ។");
    });
}

export function isBarcodeAlreadyUsed(code: unknown) {
    const normalized = String(code || '').trim().toUpperCase();
    if (!normalized) return false;
    const matchesCode = (item: ParcelRow) => Array.isArray(item.barcodes) && item.barcodes.some(b => String(b.code || '').trim().toUpperCase() === normalized);
    return dataState.scanHistory.some(matchesCode) || dataState.deletedItems.some(matchesCode);
}

export function barcodeRegistryKey(code: unknown) {
    return canonicalBarcodeRegistryKey(code);
}

export async function claimBarcodeInRegistry(code: string, scanEvidence?: PendingScanHandle | null) {
    if (scanEvidence?.record?.v === 2) return claimScanOperation(scanEvidence, code);
    const operationDb = firebaseState.db;
    const operationAuth = firebaseState.authGeneration;
    const key = barcodeRegistryKey(code);
    if (!firebaseState.db || !firebaseState.fb || !key) return 'unknown';
    try {
        const result = await firebaseState.fb.runTransaction(firebaseState.fb.ref(firebaseState.db, `zoew_barcode_registry/${key}`), (current) => {
            if (current === null) return true;
            return;
        });
        if (operationDb !== firebaseState.db || operationAuth !== firebaseState.authGeneration) return 'unknown';
        if (!result || !result.committed) return 'taken';
        return result.txOutcome === 'applied' && result.txProven !== true ? 'unknown' : 'claimed';
    } catch (e) {
        return 'unknown';
    }
}

export function collectItemBarcodes(item: ParcelRow | null | undefined) {
    if (!item || !Array.isArray(item.barcodes)) return [];
    return item.barcodes.map(b => b && b.code).filter(Boolean);
}

export function queueRegistryReleaseRetry(keys: readonly string[], attempts: number) {
    keys.forEach((key) => {
        const existing = pendingRegistryReleases.get(key);
        const nextAttempts = Math.max(attempts, existing ? existing.attempts : 0);
        if (nextAttempts >= REGISTRY_RELEASE_RETRY_MAX) return;
        if (!existing && pendingRegistryReleases.size >= REGISTRY_RELEASE_QUEUE_MAX) return;
        pendingRegistryReleases.set(key, { attempts: nextAttempts });
    });
}

export function releaseRegistryKeys(keys: readonly string[]): Promise<boolean> {
    if (!firebaseState.db || !firebaseState.fb || !keys.length) return Promise.resolve(true);
    const operationDb = firebaseState.db;
    const operationAuth = firebaseState.authGeneration;
    const operationSdk = firebaseState.fb;
    const current = () => operationDb === firebaseState.db && operationAuth === firebaseState.authGeneration && operationSdk === firebaseState.fb;
    if (typeof operationSdk.runTransaction !== 'function') {
        const updates: Record<string, null> = {};
        keys.forEach((key) => { updates[key] = null; });
        return dbOp(operationSdk.update(operationSdk.ref(operationDb, 'zoew_barcode_registry'), updates)).then(() => {
            return current() ? true : false;
        }, () => false);
    }
    return Promise.all(keys.map((key) => dbOp(operationSdk.runTransaction(
        operationSdk.ref(operationDb, `zoew_barcode_registry/${key}`),
        (registryValue) => registryValue === null || registryValue === true ? null : undefined
    )).then((result) => {
        const serverValue = result?.snapshot?.val();
        if (serverValue !== null && serverValue !== undefined && serverValue !== true) return false;
        if (result?.committed === true) return true;
        return serverValue === null || serverValue === undefined;
    }, () => false))).then((results) => {
        if (!current()) return false;
        return results.every((done) => done === true);
    });
}

export function releaseLateBarcodeClaim(claimPromise: Promise<unknown> | null | undefined, code: string, scanEvidence?: PendingScanHandle | null) {
    if (!claimPromise || typeof claimPromise.then !== 'function') return false;
    const operationDb = firebaseState.db;
    const operationAuth = firebaseState.authGeneration;
    const captured = scanEvidence && { ...scanEvidence, record: Object.freeze({ ...scanEvidence.record }) };
    claimPromise.then((lateClaim) => {
        if (operationDb !== firebaseState.db || operationAuth !== firebaseState.authGeneration) return;
        if (captured) {
            if (captured.record.barcode === code) {
                if (captured.record.v === 2) cancelScanOperation(captured);
                else settlePendingScanClaim(captured, lateClaim, () => releaseBarcodesInRegistry([code]));
            }
        } else if (lateClaim === 'claimed') releaseBarcodesInRegistry([code]);
    }, () => {});
    return true;
}

export function releaseBarcodesInRegistry(codes: readonly unknown[] | null | undefined): Promise<boolean> {
    if (!firebaseState.db || !firebaseState.fb || !codes || !codes.length) return Promise.resolve(false);
    const keys: string[] = [];
    codes.forEach((code) => {
        const key = barcodeRegistryKey(code);
        if (key && keys.indexOf(key) === -1) keys.push(key);
    });
    if (!keys.length) return Promise.resolve(false);
    const operationDb = firebaseState.db;
    const operationAuth = firebaseState.authGeneration;
    const current = () => operationDb === firebaseState.db && operationAuth === firebaseState.authGeneration;
    return retryAsync(() => {
        if (!current()) return Promise.resolve(false);
        return releaseRegistryKeys(keys).then((done) => {
            if (!done) throw new Error('REGISTRY_RELEASE_FAILED');
            return true;
        });
    }, 3, 1200, captureConnectionOperation()).then((done: unknown) => {
        if (!current() || done !== true) return false;
        keys.forEach((key) => pendingRegistryReleases.delete(key));
        return true;
    }, () => {
        if (!current()) return false;
        queueRegistryReleaseRetry(keys, 1);
        return false;
    });
}

export function registryKeyIsOwned(key: string, ownedKeys?: ReadonlySet<string>) {
    if (ownedKeys) return ownedKeys.has(key);
    const owns = (item: ParcelRow) => collectItemBarcodes(item).some((code) => barcodeRegistryKey(code) === key);
    return dataState.scanHistory.some(owns) || dataState.deletedItems.some(owns);
}

export function ownedRegistryKeys() {
    const owned = new Set<string>();
    const add = (item: ParcelRow) => collectItemBarcodes(item).forEach((code) => owned.add(barcodeRegistryKey(code)));
    dataState.scanHistory.forEach(add);
    dataState.deletedItems.forEach(add);
    return owned;
}

export function registryReleaseVerdict(key: string, ownedKeys?: ReadonlySet<string>) {
    if (dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY) || dbListenerViewIsStale(DB_LISTENER_KEY_DELETED)) return 'defer';
    return registryKeyIsOwned(key, ownedKeys) ? 'owned' : 'release';
}

export function flushPendingRegistryReleases() {
    if (dataState.registryReleaseFlushInFlight) return;
    if (!pendingRegistryReleases.size) return;
    if (!firebaseState.db || !firebaseState.fb) return;
    const entries = Array.from(pendingRegistryReleases.entries());
    pendingRegistryReleases.clear();
    const releasable: RegistryRelease[] = [];
    const ownedKeys = ownedRegistryKeys();
    entries.forEach((pair) => {
        const verdict = registryReleaseVerdict(pair[0], ownedKeys);
        if (verdict === 'release') releasable.push(pair);
        else if (verdict === 'defer') pendingRegistryReleases.set(pair[0], { attempts: pair[1].attempts });
    });
    if (!releasable.length) return;
    dataState.registryReleaseFlushInFlight = true;
    const operationDb = firebaseState.db;
    const operationAuth = firebaseState.authGeneration;
    const current = () => operationDb === firebaseState.db && operationAuth === firebaseState.authGeneration;
    const keys = releasable.map((pair) => pair[0]);
    const releaseFlushDone = () => { if (current()) dataState.registryReleaseFlushInFlight = false; };
    releaseRegistryKeys(keys).then((done) => {
        if (!current()) return;
        if (!done) releasable.forEach((pair) => queueRegistryReleaseRetry([pair[0]], pair[1].attempts + 1));
    }, () => {
        if (!current()) return;
        releasable.forEach((pair) => queueRegistryReleaseRetry([pair[0]], pair[1].attempts + 1));
    }).then(releaseFlushDone, releaseFlushDone);
}
