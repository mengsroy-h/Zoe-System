import { downloadObjectUrl } from './document-io';
import { isNativeApp } from './native';
import { endAppLockExcuse, noteAppLockExcuse } from '../services/app-lock-state';
import { failureOf } from '../core/check';

export const SHARE_CLOSED_NOTICE = 'ℹ️ ផ្ទាំងចែករំលែកបានបិទ — បើឯកសារមិនទាន់បានរក្សាទុក ឬផ្ញើ សូម Export ម្តងទៀត។';

export function saveWorkbook(wb: unknown, filename: string): Promise<boolean> | void {
    if (!isNativeApp()) {
        XLSX.writeFile(wb, filename, { bookSST: true });
        return;
    }
    const base64 = XLSX.write(wb, { bookType: 'xlsx', type: 'base64', bookSST: true });
    return shareNativeFile(filename, base64);
}

export function saveTextFile(text: string, filename: string, mimeType: string): Promise<boolean> | void {
    if (!isNativeApp()) {
        const blob = new Blob([text], { type: mimeType });
        const url = URL.createObjectURL(blob);
        downloadObjectUrl(url, filename);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
    }
    return shareNativeFile(filename, utf8ToBase64(text));
}

export const PRINT_RETURNED_EVENT = 'zoew-print-returned';

export function printCurrentView(jobName: string, isCurrent: () => boolean = () => true): Promise<void> | void {
    if (!isCurrent()) return;
    if (!isNativeApp()) {
        window.print();
        return;
    }
    return Promise.all([import('@capgo/capacitor-printer'), import('@capacitor/app')])
        .then(async ([{ Printer }, { App }]) => {
            if (!isCurrent()) return;
            let printing = false;
            const resumed = await App.addListener('resume', () => {
                if (!printing) return;
                resumed.remove();
                if (isCurrent()) window.dispatchEvent(new Event(PRINT_RETURNED_EVENT));
            });
            if (!isCurrent()) {
                await resumed.remove();
                return;
            }
            const excuse = noteAppLockExcuse();
            printing = true;
            try {
                await Printer.printWebView({ name: jobName });
            } catch (e) {
                resumed.remove();
                if (isCurrent()) window.dispatchEvent(new Event(PRINT_RETURNED_EVENT));
                throw e;
            } finally {
                endAppLockExcuse(excuse);
            }
        });
}

function utf8ToBase64(text: string): string {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
        binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
    }
    return btoa(binary);
}

async function shareNativeFile(filename: string, base64: string): Promise<boolean> {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([
        import('@capacitor/filesystem'),
        import('@capacitor/share')
    ]);
    const written = await Filesystem.writeFile({
        path: 'exports/' + filename,
        data: base64,
        directory: Directory.Cache,
        recursive: true
    });
    const excuse = noteAppLockExcuse();
    try {
        await Share.share({ title: filename, files: [written.uri], dialogTitle: 'រក្សាទុក ឬផ្ញើឯកសារ' });
        return true;
    } catch (e) {
        const message = String((e && failureOf(e).message) || '');
        if (/cancel/i.test(message)) return false;
        throw e;
    } finally {
        endAppLockExcuse(excuse);
    }
}
