import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scanState, uiState } from '../../../../ZoeW/src/core/state';
import { triggerScanAction } from '../../../../ZoeW/src/features/scan-action';
import { setupTrackCapabilities, startFastNativeScan } from '../../../../ZoeW/src/services/camera';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { resetLiveScanQuality, resetScanConfirm, startZxingVideoScan } from '../../../../ZoeW/src/services/scan-engine';
import { stopCurrentStream } from '../../../../ZoeW/src/services/camera-stream';

vi.mock('../../../../ZoeW/src/features/scan-action', () => ({
    triggerScanAction: vi.fn(), confirmPhone: vi.fn(), addOrUpdateEntry: vi.fn(), notePhoneModalInput: vi.fn()
}));
vi.mock('../../../../ZoeW/src/features/scan-shared', async (original) => ({ ...(await original<any>()), dropOptimisticBarcode: vi.fn() }));

const CODE = '77130500000012';
const frames: Array<(now: number) => unknown> = [];
const video: any = {
    requestVideoFrameCallback: (callback: (now: number) => unknown) => { frames.push(callback); },
    readyState: 4, HAVE_CURRENT_DATA: 2, videoWidth: 1280, videoHeight: 720, currentTime: 1
};
const canvas: any = {
    width: 1280, height: 240,
    getContext: () => ({ drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }) })
};
const stream = () => ({ getTracks: () => [{ stop: vi.fn(), enabled: true }] });
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

beforeEach(() => {
    frames.length = 0;
    vi.mocked(triggerScanAction).mockClear();
    scanState.currentStream = stream() as any;
    scanState.isCameraScanning = true;
    scanState.zxingLoopActive = false;
    scanState.nativeLoopActive = false;
    scanState.lastScannedCode = '';
    scanState.lastScanTime = 0;
    scanState.liveScanRound = 0;
    scanState.scanEngineDown = false;
    scanState.codeReader = {} as any;
    scanState.liveScanCodeReader = {} as any;
    scanState.ownCaptureCanvas = canvas;
    scanState.ownCaptureCtx = canvas.getContext();
    scanState.ownQrCanvas = canvas;
    scanState.ownQrCtx = canvas.getContext();
    video.currentTime = 1;
    uiState.isModalOpen = false;
    resetScanConfirm();
    resetLiveScanQuality();
});

afterEach(() => {
    stopCurrentStream();
    scanState.nativeDetector = null;
    scanState.ownCaptureCanvas = null;
    scanState.ownCaptureCtx = null;
    scanState.ownQrCanvas = null;
    scanState.ownQrCtx = null;
    frames.length = 0;
    vi.unstubAllGlobals();
});

it('ប៊ូតុងពិល និង zoom បង្ហាញតែពេលកាមេរ៉ាមានសមត្ថភាពនោះ · ផ្តោតស្វ័យប្រវត្តិត្រូវបើក · កាមេរ៉ាថ្មីមិនទទួលប៊ូតុងចាស់', () => {
    const camera = (caps: any, settings: any = {}) => {
        const track = { getCapabilities: () => caps, getSettings: () => settings, applyConstraints: vi.fn(async (_constraints: any) => {}) };
        setupTrackCapabilities({ getVideoTracks: () => [track] } as any);
        return { track, shown: [viewState.cameraZoomDisplay, viewState.cameraTorchDisplay, viewState.cameraOverlayDisplay] };
    };
    const full = camera({ focusMode: ['manual', 'continuous'], zoom: { min: 1, max: 8, step: 0.5 }, torch: true }, { zoom: 2 });
    expect(full.shown).toEqual(['flex', 'flex', 'flex']);
    expect(viewState.cameraZoomRange).toEqual({ min: 1, max: 8, step: 0.5 });
    expect(full.track.applyConstraints.mock.calls).toEqual([[{ advanced: [{ focusMode: 'continuous' }] }]]);
    expect(scanState.currentVideoTrack).toBe(full.track);
    scanState.torchOn = true;
    const plain = camera({ zoom: { min: 1, max: 1 } });
    expect(plain.shown).toEqual(['none', 'none', 'none']);
    expect(plain.track.applyConstraints).not.toHaveBeenCalled();
    expect([scanState.currentVideoTrack === plain.track as any, scanState.torchOn]).toEqual([true, false]);
    scanState.currentVideoTrack = null;
});

describe.each(['ZXing', 'native'] as const)('កាមេរ៉ា %s ៖ លទ្ធផលពី stream ចាស់', (kind) => {
    function installReader(read: ReturnType<typeof vi.fn>) {
        vi.stubGlobal('ZXingWASM', { readBarcodes: read });
        vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ close: vi.fn() })));
        scanState.nativeDetector = { detect: read } as any;
    }
    const result = () => kind === 'native' ? [{ rawValue: CODE, format: 'code_128' }] : [{ text: CODE, format: 'Code128' }];
    const start = () => kind === 'native' ? startFastNativeScan(video) : startZxingVideoScan(video);

    it('បិទ រួចបើកកាមេរ៉ាវិញ ➜ លទ្ធផលចាស់មកយឺត មិនបញ្ជាក់លេខពី frame ថ្មីតែមួយ', async () => {
        let releaseOld: (value: any[]) => void = () => {};
        const read = vi.fn().mockImplementationOnce(() => new Promise<any[]>((resolve) => { releaseOld = resolve; }))
            .mockImplementation(async () => result());
        installReader(read);
        start();
        expect(frames).toHaveLength(1);
        frames.shift()!(1000);
        await flush();
        expect(read).toHaveBeenCalledTimes(1);
        stopCurrentStream();
        frames.length = 0;
        scanState.currentStream = stream() as any;
        scanState.isCameraScanning = true;
        start();
        frames.shift()!(1100);
        await flush();
        expect(read).toHaveBeenCalledTimes(2);
        expect(scanState.scanConfirmCount).toBe(1);
        expect(triggerScanAction).not.toHaveBeenCalled();
        releaseOld(result());
        await flush();
        expect(triggerScanAction).not.toHaveBeenCalled();
        expect(scanState.scanConfirmCount).toBe(1);
        expect(frames).toHaveLength(1);
    });

    it('ទិសផ្ទុយ ៖ frame ថ្មីពីកាមេរ៉ាបច្ចុប្បន្ន ២ ដង ➜ បញ្ជាក់លេខ និងបើកការស្កេនម្តង', async () => {
        const read = vi.fn(async () => result());
        installReader(read);
        start();
        frames.shift()!(1000);
        await flush();
        expect(triggerScanAction).not.toHaveBeenCalled();
        expect(scanState.scanConfirmCount).toBe(1);
        video.currentTime = 2;
        frames.shift()!(2000);
        await flush();
        expect(read).toHaveBeenCalledTimes(2);
        expect(triggerScanAction).toHaveBeenCalledExactlyOnceWith(CODE);
    });
});
