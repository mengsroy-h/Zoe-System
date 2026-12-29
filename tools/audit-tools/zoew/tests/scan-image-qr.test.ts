/**
 * ⛔ «📁 យក Barcode ពីរូបភាព» ក្នុង tab ស្កេនអាន QR ផង (សំណើម្ចាស់គម្រោង) ៖ រូបដែល Code128 ខូច តែ QR លេខកញ្ចប់នៅ ➜ ស្កេនបាន ·
 * រូបដែលមានតែ QR ផ្សព្វផ្សាយ ➜ «រកមិនឃើញ» (មិនដែលចូលជាកញ្ចប់)។
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { scanState, uiState } from '../../../../ZoeW/src/core/state';
import { decodeImageFile } from '../../../../ZoeW/src/features/phone-suggest';
import { triggerScanAction } from '../../../../ZoeW/src/features/scan-action';
import { readCanvasSymbols } from '../../../../ZoeW/src/services/scan-engine';
import { decodeBarcodeFromImageDataUrl, readImageFileBarcode } from '../../../../ZoeW/src/features/scan-image';

vi.mock('../../../../ZoeW/src/features/scan-action', async (orig) => ({ ...(await orig<object>()), triggerScanAction: vi.fn() }));
vi.mock('../../../../ZoeW/src/services/scan-engine', async (orig) => ({ ...(await orig<object>()), readCanvasSymbols: vi.fn() }));
vi.mock('../../../../ZoeW/src/platform/document-io', async (orig) => ({
    ...(await orig<object>()),
    createScratchCanvas: () => ({ width: 0, height: 0, getContext: () => ({ setTransform() {}, clearRect() {}, translate() {}, rotate() {}, drawImage() {} }) }),
    loadScratchImage: (url: string, done: (img: unknown) => void, failed: () => void) => {
        image.urls.push(url);
        if (image.broken) failed(); else done({ naturalWidth: 1200, naturalHeight: 1600 });
    }
}));
const image = vi.hoisted(() => ({ urls: [] as string[], broken: false }));

beforeEach(() => {
    vi.mocked(triggerScanAction).mockClear();
    uiState.toasts = [];
    image.urls = [];
    image.broken = false;
    scanState.codeReader = { formats: ['Code128'] } as any;
});

it('QR លេខកញ្ចប់ក្នុងរូប (Code128 ខូច) ➜ triggerScanAction ជាមួយលេខនោះ · reader រូបអាន QR', async () => {
    vi.mocked(readCanvasSymbols).mockResolvedValue([{ format: 'QRCode', text: 'https://earn.example/app' }, { format: 'QRCode', text: '77130500000012' }] as any);
    decodeBarcodeFromImageDataUrl('data:image/png;base64,x');
    await vi.waitFor(() => expect(triggerScanAction).toHaveBeenCalledWith('77130500000012'));
    expect((vi.mocked(readCanvasSymbols).mock.calls[0][0] as any).formats).toEqual(['Code128', 'QRCode']);
});
it('⛔ រូបមានតែ QR ផ្សព្វផ្សាយ ➜ គ្មានការស្កេន · ប្រាប់ «រកមិនឃើញ»', async () => {
    vi.mocked(readCanvasSymbols).mockResolvedValue([{ format: 'QRCode', text: 'https://earn.example/app' }] as any);
    decodeBarcodeFromImageDataUrl('data:image/png;base64,x');
    await vi.waitFor(() => expect(uiState.toasts.length).toBeGreaterThan(0));
    expect(triggerScanAction).not.toHaveBeenCalled();
    expect(String(uiState.toasts[0].msg)).toContain('រកមិនឃើញ');
});
it('ឯកសាររូបដែលរើស ➜ អានជា data URL ➜ លេខចូលផ្លូវស្កេន', async () => {
    vi.mocked(readCanvasSymbols).mockResolvedValue([{ format: 'Code128', text: '77130500000029' }] as any);
    readImageFileBarcode(new Blob(['x'], { type: 'image/png' }));
    await vi.waitFor(() => expect(triggerScanAction).toHaveBeenCalledWith('77130500000029'));
    expect(image.urls).toEqual(['data:image/png;base64,eA==']);
});
it('⛔ ឯកសារអានមិនបាន ឬមិនមែនរូប ➜ ប្រាប់អ្នកប្រើ · គ្មានការស្កេន', async () => {
    image.broken = true;
    readImageFileBarcode(new Blob(['x'], { type: 'image/png' }));
    await vi.waitFor(() => expect(uiState.toasts.map((toast: any) => toast.msg).join()).toContain('រកមិនឃើញ Barcode'));
    uiState.toasts = [];
    const Original = globalThis.FileReader;
    vi.stubGlobal('FileReader', class { onerror: (() => void) | null = null; readAsDataURL() { queueMicrotask(() => this.onerror?.()); } });
    try {
        readImageFileBarcode(new Blob(['x'], { type: 'image/png' }));
        await vi.waitFor(() => expect(uiState.toasts.map((toast: any) => toast.msg).join()).toContain('មិនអាចអានរូបភាពនេះបាន'));
    } finally {
        vi.stubGlobal('FileReader', Original);
    }
    expect(triggerScanAction).not.toHaveBeenCalled();
});
it('«📁 យក Barcode ពីរូបភាព» ៖ រើសឯកសារ ➜ អានរូប ហើយលេខចូលផ្លូវស្កេន · បិទបញ្ជីឯកសារដោយមិនរើស ➜ មិនធ្វើអ្វី', async () => {
    vi.mocked(readCanvasSymbols).mockResolvedValue([{ format: 'Code128', text: '77130500000036' }] as any);
    decodeImageFile({ target: { files: [] } });
    decodeImageFile({ target: { files: null } });
    await new Promise((r) => setTimeout(r, 20));
    expect(image.urls).toEqual([]);
    decodeImageFile({ target: { files: [new Blob(['x'], { type: 'image/png' })] } } as any);
    await vi.waitFor(() => expect(triggerScanAction).toHaveBeenCalledWith('77130500000036'));
});
