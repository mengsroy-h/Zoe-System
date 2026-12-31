import { sheetImportState } from '../core/state';
import { appLocalStore } from '../core/storage';
import { SHEET_IMPORT_STORE_KEY } from '../core/storage-keys';
import { shopOwnsSetting } from '../core/shop-scope';
import { must } from '../core/check';
import type { EncryptedSecret } from '../services/crypto';

export type SheetStoredConfig = { v?: unknown; u?: EncryptedSecret | null; p?: EncryptedSecret | null; shop?: string };
export type SheetReadOptions = { type: 'array'; raw?: boolean; FS?: string };

export async function encryptSheetImportSecret(plainText: string): Promise<EncryptedSecret | null> {
    if (!sheetImportState.sheetImportKey || !plainText) return null;
    try {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, sheetImportState.sheetImportKey, new TextEncoder().encode(plainText));
        return { iv: Array.from(iv), data: Array.from(new Uint8Array(cipherBuf)) };
    } catch (e) {
        return null;
    }
}

export async function decryptSheetImportSecret(encObj: Partial<EncryptedSecret> | null | undefined) {
    if (!sheetImportState.sheetImportKey || !encObj || !Array.isArray(encObj.iv) || !Array.isArray(encObj.data)) return '';
    try {
        const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(encObj.iv) }, sheetImportState.sheetImportKey, new Uint8Array(encObj.data));
        return new TextDecoder().decode(plainBuf);
    } catch (e) {
        return '';
    }
}

export function readSheetImportStoredConfig(): SheetStoredConfig | null {
    try {
        const raw = must(appLocalStore, 'appLocalStore').getItem(SHEET_IMPORT_STORE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && parsed.u && parsed.p && shopOwnsSetting(parsed, SHEET_IMPORT_STORE_KEY) ? parsed : null;
    } catch (e) {
        return null;
    }
}

export function maskSheetImportUrl(url: string) {
    try {
        const parsed = new URL(url);
        const parts = parsed.pathname.split('/').filter(Boolean);
        const id = parts.length >= 3 ? parts[2] : '';
        const shortId = id.length > 10 ? id.slice(0, 6) + '…' + id.slice(-4) : id;
        return parsed.host + '/…/' + shortId + '/exec';
    } catch (e) {
        return 'URL មិនត្រឹមត្រូវ';
    }
}

export function sheetImportIsBinaryWorkbook(bytes: ArrayLike<number> | null | undefined) {
    if (!bytes || bytes.length < 8) return false;
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) return true;
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) return true;
    return false;
}

export function sheetImportReadOptions(bytes: ArrayLike<number> | null | undefined) {
    const options: SheetReadOptions = { type: 'array' };
    if (!sheetImportIsBinaryWorkbook(bytes)) options.raw = true;
    return options;
}

export const SHEET_IMPORT_COLUMN_LETTER_MAX = 12;

export function sheetImportColumnLetter(index: unknown) {
    let letter = '';
    let n = Math.floor(Number(index));
    if (!Number.isFinite(n) || n < 0) return '';
    while (n >= 0 && letter.length < SHEET_IMPORT_COLUMN_LETTER_MAX) {
        letter = String.fromCharCode(65 + (n % 26)) + letter;
        n = Math.floor(n / 26) - 1;
    }
    return letter;
}

export function readSheetImportFileBuffer(file: Blob) {
    return new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (evt) => resolve(must(evt.target, 'target').result as ArrayBuffer);
        reader.onerror = () => reject(new Error('អានឯកសារមិនបានទេ'));
        reader.readAsArrayBuffer(file);
    });
}
