import { createScratchCanvas } from '../platform/document-io';
import { scanState, uiState } from '../core/state';
import { sessionUserActionAllowed } from '../core/session-verification';
import { elapsedSince } from '../core/elapsed';
import { getCoverCropRect } from './camera-crop';
import { NATIVE_SCAN_QR_FORMAT_NAMES, SCAN_FORMAT_NAMES, buildReaderOptions, nativeScanResults, pickScanCode, scanQrReader } from './scan-formats';
import { elementOf, searchByPhone, triggerScanAction, showToast } from '../core/app-calls';

export { NATIVE_SCAN_QR_FORMAT_NAMES, SCAN_FORMAT_NAMES, buildReaderOptions, nativeScanResults, pickScanCode, scanQrReader };
import type { ScanDetector, ScanReaderOptions } from '../core/state';
import { quietFailure } from '../core/quiet';
import { must } from '../core/check';

type CropRect = ReturnType<typeof getCoverCropRect>;
type ScanSymbol = { text?: unknown; isValid?: boolean; format?: unknown };

export const CONFIG_QR_FORMAT_NAMES = ['QRCode'];

export const CONFIG_QR_SCAN_WIDTH = 640;

export const NATIVE_SCAN_FORMAT_NAMES = ['code_128'];

export const LIVE_SCAN_QR_EVERY = 2;

export const LIVE_SCAN_QR_DIM = 960;

export const LIVE_SCAN_WIDTH_STEPS = [640, 800, 1024, 1280];

export const LIVE_SCAN_MAX_DIM = 1280;

export const LIVE_SCAN_MAX_BAND_PX = 240;

export const LIVE_SCAN_MAX_FPS = 120;

export const LIVE_SCAN_MIN_FPS = 10;

export const LIVE_SCAN_MIN_INTERVAL_MS = Math.round(1000 / LIVE_SCAN_MAX_FPS);

export const LIVE_SCAN_MAX_INTERVAL_MS = Math.round(1000 / LIVE_SCAN_MIN_FPS);

export const LIVE_SCAN_BACKOFF = 1.6;

export const LIVE_SCAN_SLOW_MS = 22;

export const LIVE_SCAN_FAST_MS = 9;

export const FRESH_FRAME_GIVE_UP = 20;

export const SCAN_CONFIRM_REPEATS = 2;

export const SCAN_CONFIRM_WINDOW_MS = 1500;

export const SCAN_ENGINE_RETRY_STEPS_MS = [3000, 10000, 30000, 60000];

export const SCAN_ENGINE_FAIL_TOAST_AFTER = 3;

export const SCAN_ENGINE_FAIL_TEXT = '⚠️ ម៉ាស៊ីនស្កេន Barcode ផ្ទុកមិនបានទេ — App កំពុងព្យាយាមម្តងទៀត · សូម Refresh ទំព័រ ឬប្រើម៉ាស៊ីនស្កេន/វាយបញ្ចូលដោយដៃ';

export function liveScanTargetWidth() {
    if (scanState.liveScanWidthIndex < 0) scanState.liveScanWidthIndex = LIVE_SCAN_WIDTH_STEPS.length - 1;
    return Math.min(LIVE_SCAN_MAX_DIM, LIVE_SCAN_WIDTH_STEPS[scanState.liveScanWidthIndex] ?? LIVE_SCAN_MAX_DIM);
}

export function noteLiveScanCost(ms: number) {
    if (!isFinite(ms) || ms < 0) return;
    scanState.liveScanCostEma = scanState.liveScanCostEma ? (scanState.liveScanCostEma * 0.7 + ms * 0.3) : ms;
    if (scanState.liveScanCostEma > LIVE_SCAN_SLOW_MS && scanState.liveScanWidthIndex > 0) {
        scanState.liveScanWidthIndex--;
        scanState.liveScanCostEma = 0;
    } else if (scanState.liveScanCostEma < LIVE_SCAN_FAST_MS && scanState.liveScanWidthIndex < LIVE_SCAN_WIDTH_STEPS.length - 1) {
        scanState.liveScanWidthIndex++;
        scanState.liveScanCostEma = 0;
    }
}

export function resetLiveScanQuality() {
    scanState.liveScanWidthIndex = LIVE_SCAN_WIDTH_STEPS.length - 1;
    scanState.liveScanCostEma = 0;
    scanState.lastDecodedVideoTime = -1;
    scanState.staleFrameStreak = 0;
    scanState.freshFrameGateUsable = true;
}

export function liveScanFrameSize(crop: Pick<CropRect, 'sWidth' | 'sHeight'>) {
    const targetWidth = Math.max(1, Math.min(crop.sWidth, liveScanTargetWidth()));
    const scale = targetWidth / (crop.sWidth || 1);
    const targetHeight = Math.max(1, Math.min(Math.round(crop.sHeight * scale), LIVE_SCAN_MAX_BAND_PX));
    return { width: Math.round(targetWidth), height: targetHeight };
}

export function takeFreshVideoFrame(videoElement: Pick<HTMLVideoElement, 'currentTime'> | null | undefined) {
    if (!videoElement) return false;
    if (!scanState.freshFrameGateUsable) return true;
    const stamp = videoElement.currentTime;
    if (stamp !== scanState.lastDecodedVideoTime) {
        scanState.lastDecodedVideoTime = stamp;
        scanState.staleFrameStreak = 0;
        return true;
    }
    scanState.staleFrameStreak++;
    if (scanState.staleFrameStreak >= FRESH_FRAME_GIVE_UP) {
        scanState.freshFrameGateUsable = false;
        scanState.staleFrameStreak = 0;
        return true;
    }
    return false;
}

export function scheduleScanFrame(videoElement: HTMLVideoElement | null | undefined, fn: (timestamp: number) => unknown) {
    if (videoElement && typeof videoElement.requestVideoFrameCallback === 'function') {
        try {
            videoElement.requestVideoFrameCallback((now) => fn(now));
            return;
        } catch (e) { quietFailure('scan-engine', e); }
    }
    requestAnimationFrame(fn);
}

export function scanEngineReady() {
    return typeof ZXingWASM !== 'undefined' && typeof ZXingWASM.readBarcodes === 'function';
}

type ScanDetectorClass = { new (options: { formats: readonly string[] }): ScanDetector; getSupportedFormats?: () => Promise<unknown> };

export function upgradeNativeDetectorForQr(): Promise<ScanDetector | null> {
    const base = scanState.nativeDetector;
    const Detector = (globalThis as { BarcodeDetector?: ScanDetectorClass }).BarcodeDetector;
    if (!base || typeof Detector !== 'function' || typeof Detector.getSupportedFormats !== 'function') return Promise.resolve(base || null);
    return Promise.resolve(Detector.getSupportedFormats()).then((formats) => {
        if (scanState.nativeDetector !== base || !Array.isArray(formats) || !NATIVE_SCAN_QR_FORMAT_NAMES.every((name) => formats.includes(name))) return scanState.nativeDetector;
        scanState.nativeDetector = new Detector({ formats: NATIVE_SCAN_QR_FORMAT_NAMES });
        return scanState.nativeDetector;
    }).catch(() => scanState.nativeDetector);
}

export function decodeLiveQrFrame(videoElement: HTMLVideoElement, crop: CropRect) {
    if (!scanState.ownQrCanvas) {
        scanState.ownQrCanvas = createScratchCanvas();
        scanState.ownQrCtx = scanState.ownQrCanvas.getContext('2d', { willReadFrequently: true });
    }
    const scale = Math.min(1, LIVE_SCAN_QR_DIM / Math.max(crop.sWidth || 1, crop.sHeight || 1));
    const width = Math.max(1, Math.round(crop.sWidth * scale));
    const height = Math.max(1, Math.round(crop.sHeight * scale));
    if (scanState.ownQrCanvas.width !== width) scanState.ownQrCanvas.width = width;
    if (scanState.ownQrCanvas.height !== height) scanState.ownQrCanvas.height = height;
    must(scanState.ownQrCtx, 'ownQrCtx').drawImage(videoElement, crop.sx, crop.sy, crop.sWidth, crop.sHeight, 0, 0, width, height);
    return readCanvasSymbols(scanQrReader(false), scanState.ownQrCanvas).then(pickScanCode);
}

export function initScanEngine() {
    if (!scanEngineReady()) return;
    scanState.codeReader = buildReaderOptions(true);
    scanState.liveScanCodeReader = buildReaderOptions(false);
    prepareScanEngineModule();
}

export function prepareScanEngineModule() {
    if (scanState.scanEngineRetryTimer) { clearTimeout(scanState.scanEngineRetryTimer); scanState.scanEngineRetryTimer = null; }
    if (!scanEngineReady()) return;
    let ready;
    try {
        ready = ZXingWASM.prepareZXingModule({
            overrides: {
                locateFile: (file: string, prefix: string) => (file.endsWith('.wasm') ? './vendor/' + file : prefix + file)
            },
            fireImmediately: true
        });
    } catch (e) {
        noteScanEngineLoadFailed(e);
        return;
    }
    Promise.resolve(ready).then(() => {
        scanState.scanEngineDown = false;
        scanState.scanEngineFailures = 0;
    }, noteScanEngineLoadFailed);
}

export function noteScanEngineLoadFailed(e: unknown) {
    scanState.scanEngineDown = true;
    try { if (typeof ZXingWASM.purgeZXingModule === 'function') ZXingWASM.purgeZXingModule(); } catch (err) { quietFailure('scan-engine', err); }
    scanState.scanEngineFailures++;
    if (!scanState.scanEngineFailureReported) {
        scanState.scanEngineFailureReported = true;
        console.error("Scan engine initialization error: ", e);
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: "Scan engine initialization error: ", failures: scanState.scanEngineFailures });
    }
    if (scanState.scanEngineFailures === SCAN_ENGINE_FAIL_TOAST_AFTER) showToast(SCAN_ENGINE_FAIL_TEXT);
    if (scanState.scanEngineRetryTimer) return;
    const step = SCAN_ENGINE_RETRY_STEPS_MS[Math.min(scanState.scanEngineFailures - 1, SCAN_ENGINE_RETRY_STEPS_MS.length - 1)];
    scanState.scanEngineRetryTimer = setTimeout(prepareScanEngineModule, step);
}

export function resetScanConfirm() {
    scanState.scanConfirmCode = '';
    scanState.scanConfirmCount = 0;
    scanState.scanConfirmAt = 0;
}

export function confirmLiveScan(code: unknown) {
    const text = String(code || '').trim();
    if (!text) return '';
    const now = Date.now();
    if (text !== scanState.scanConfirmCode || elapsedSince(scanState.scanConfirmAt) > SCAN_CONFIRM_WINDOW_MS) {
        scanState.scanConfirmCode = text;
        scanState.scanConfirmCount = 1;
        scanState.scanConfirmAt = now;
        return '';
    }
    scanState.scanConfirmAt = now;
    scanState.scanConfirmCount++;
    if (scanState.scanConfirmCount < SCAN_CONFIRM_REPEATS) return '';
    resetScanConfirm();
    return text;
}

export function readCanvasSymbols(options: ScanReaderOptions | null, canvas: HTMLCanvasElement): Promise<ScanSymbol[]> {
    if (!scanEngineReady() || !options || scanState.scanEngineDown) return Promise.resolve([]);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return Promise.resolve([]);
    let imageData;
    try {
        imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    } catch (e) {
        return Promise.resolve([]);
    }
    return ZXingWASM.readBarcodes(imageData, options).then((results: ScanSymbol[] | null | undefined) => results || [], () => []);
}

export function decodeBarcodeFromCanvasManual(options: ScanReaderOptions | null, canvas: HTMLCanvasElement) {
    return readCanvasSymbols(options, canvas).then(readResultText);
}

export function readResultText(results: ScanSymbol[] | null | undefined) {
    if (!results || !results.length) return '';
    const first = results[0];
    if (!first || first.isValid === false) return '';
    return String(first.text || '');
}

export function decodeLiveFrame(canvas: HTMLCanvasElement) {
    if (!scanState.liveScanCodeReader) return Promise.resolve('');
    return decodeBarcodeFromCanvasManual(scanState.liveScanCodeReader, canvas);
}

export function startZxingVideoScan(videoElement: HTMLVideoElement) {
    scanState.zxingLoopActive = true;
    const requestId = scanState.cameraRequestId;
    const stream = scanState.currentStream;
    const current = () => !!stream && scanState.currentStream === stream && requestId === scanState.cameraRequestId
        && scanState.isCameraScanning && scanState.zxingLoopActive;
    const container = elementOf('videoContainer');

    if (!scanState.ownCaptureCanvas) {
        scanState.ownCaptureCanvas = createScratchCanvas();
        scanState.ownCaptureCtx = scanState.ownCaptureCanvas.getContext('2d', { willReadFrequently: true });
    }

    let lastCheck = 0;
    let nextDelay = LIVE_SCAN_MIN_INTERVAL_MS;
    let liveDecodeBusy = false;
    function loop(timestamp: number) {
        if (!current()) return;
        if (timestamp - lastCheck > nextDelay) {
            if (!liveDecodeBusy && !uiState.isModalOpen && videoElement && videoElement.readyState >= videoElement.HAVE_CURRENT_DATA && videoElement.videoWidth > 0 && takeFreshVideoFrame(videoElement)) {
                lastCheck = timestamp;
                const startedAt = (window.performance && performance.now) ? performance.now() : Date.now();
                const settleDecode = () => {
                    liveDecodeBusy = false;
                    if (!current()) return false;
                    const now = (window.performance && performance.now) ? performance.now() : Date.now();
                    const spent = now - startedAt;
                    noteLiveScanCost(spent);
                    nextDelay = Math.min(LIVE_SCAN_MAX_INTERVAL_MS, Math.max(LIVE_SCAN_MIN_INTERVAL_MS, Math.round(spent * LIVE_SCAN_BACKOFF)));
                    return true;
                };

                try {
                    const crop = getCoverCropRect(videoElement, container);
                    let decoding;
                    if (++scanState.liveScanRound % LIVE_SCAN_QR_EVERY === 0) {
                        decoding = decodeLiveQrFrame(videoElement, crop);
                    } else {
                        const size = liveScanFrameSize(crop);
                        if (must(scanState.ownCaptureCanvas, 'ownCaptureCanvas').width !== size.width) (scanState.ownCaptureCanvas as HTMLCanvasElement).width = size.width;
                        if (must(scanState.ownCaptureCanvas, 'ownCaptureCanvas').height !== size.height) (scanState.ownCaptureCanvas as HTMLCanvasElement).height = size.height;
                        must(scanState.ownCaptureCtx, 'ownCaptureCtx').drawImage(videoElement, crop.sx, crop.sy, crop.sWidth, crop.sHeight, 0, 0, size.width, size.height);
                        decoding = decodeLiveFrame(scanState.ownCaptureCanvas as HTMLCanvasElement);
                    }

                    liveDecodeBusy = true;
                    decoding.then((text) => {
                        if (!settleDecode()) return;
                        const confirmed = confirmLiveScan(text);
                        if (confirmed && !uiState.isModalOpen) {
                            processScannedCode(confirmed);
                        }
                    }, settleDecode);
                } catch (e) {
                    settleDecode();
                }
            }
        }
        if (current()) {
            scheduleScanFrame(videoElement, loop);
        }
    }
    scheduleScanFrame(videoElement, loop);
}

export function processScannedCode(code: string) {
    if (!sessionUserActionAllowed('scan')) return;
    if (uiState.isModalOpen || uiState.drawerOpen || uiState.notifyDrawerOpen || !code) return;
    const currentTime = Date.now();
    if (code !== scanState.lastScannedCode || elapsedSince(scanState.lastScanTime) > 2500) {
        scanState.lastScannedCode = code;
        scanState.lastScanTime = currentTime;
        triggerScanAction(code);
    }
}

export function debouncedSearchByPhone() {
    if (uiState.searchTimer) clearTimeout(uiState.searchTimer);
    uiState.searchTimer = setTimeout(() => {
        searchByPhone();
    }, 300);
}
