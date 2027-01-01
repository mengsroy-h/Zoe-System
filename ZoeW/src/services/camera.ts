import { commitNow, elementOf, setFieldValue, showToast, videoElement as videoRef, warmZtoLookupProxyNow } from '../core/app-calls';
import { viewState } from '../core/view-state';
import { scanState, uiState } from '../core/state';
import { LIVE_SCAN_BACKOFF, LIVE_SCAN_MAX_INTERVAL_MS, LIVE_SCAN_MIN_INTERVAL_MS, confirmLiveScan, processScannedCode, scheduleScanFrame, startZxingVideoScan, takeFreshVideoFrame } from './scan-engine';
import { nativeScanResults, pickScanCode } from './scan-formats';
import { onScanVideoPause, showCameraClosedBox, stopCurrentStream } from './camera-stream';
import { endAppLockExcuse, noteAppLockExcuse } from './app-lock-state';
import type { ScanDetector, ScanVideoTrack } from '../core/state';
import { quietFailure, quietly } from '../core/quiet';

export const BLANK_VIDEO_POSTER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export function requestCameraPermission() {
    if (scanState.isCameraStarting) return;
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        showToast('⚠️ កម្មវិធីរុករកនេះមិនអនុញ្ញាតឲ្យប្រើកាមេរ៉ាទេ — សូមបើកតាម HTTPS ឬប្រើម៉ាស៊ីនស្កេន/វាយបញ្ចូលដោយដៃ');
        showCameraClosedBox();
        return;
    }
    warmZtoLookupProxyNow();
    stopCurrentStream();
    const requestId = scanState.cameraRequestId;
    scanState.isCameraStarting = true;

    const constraints = {
        video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            frameRate: { ideal: 30 }
        }
    };

    const excuse = noteAppLockExcuse();
    navigator.mediaDevices.getUserMedia(constraints)
        .then(stream => {
            endAppLockExcuse(excuse);
            if (requestId !== scanState.cameraRequestId) {
                stream.getTracks().forEach(track => track.stop());
                return;
            }

            scanState.currentStream = stream;
            scanState.isCameraScanning = true;
            scanState.isCameraStarting = false;

            viewState.cameraView = 'live';

            const videoElement = videoRef('video');
            if(!videoElement) return;

            viewState.cameraWebkitInline = true;
            videoElement.muted = true;
            videoElement.srcObject = stream;

            setupTrackCapabilities(stream);
            stream.getVideoTracks().forEach((track) => track.addEventListener('ended', () => {
                if (scanState.currentStream !== stream) return;
                stopCurrentStream();
                showCameraClosedBox();
                showToast('⚠️ កាមេរ៉ាត្រូវបានផ្តាច់ — សូមបើកកាមេរ៉ាម្តងទៀត។');
            }));

            const beginScanning = () => {
                if (!scanState.currentStream) return;
                videoElement.addEventListener('pause', onScanVideoPause);
                videoElement.play().catch(quietly('camera'));
                if (scanState.nativeDetector) {
                    startFastNativeScan(videoElement);
                } else if (scanState.liveScanCodeReader) {
                    startZxingVideoScan(videoElement);
                }
            };

            if (videoElement.readyState >= 1) {
                beginScanning();
            } else {
                scanState.pendingLoadedMetadataHandler = () => {
                    scanState.pendingLoadedMetadataHandler = null;
                    beginScanning();
                };
                videoElement.addEventListener('loadedmetadata', scanState.pendingLoadedMetadataHandler, { once: true });
            }
        })
        .catch(err => {
            endAppLockExcuse(excuse);
            if (requestId !== scanState.cameraRequestId) return;
            scanState.isCameraStarting = false;
            let msg = "មិនអាចបើកកាមេរ៉ាបានទេ៖ សូមពិនិត្យមើលសិទ្ធិកាមេរ៉ា ឬ HTTPS ។";
            if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
                msg = "កាមេរ៉ាត្រូវបានបិទសិទ្ធិ! សូមចូលទៅ Settings > Safari (ឬកម្មវិធីនេះ) ហើយអនុញ្ញាតកាមេរ៉ា រួចព្យាយាមម្តងទៀត។";
            } else if (err && err.name === 'NotFoundError') {
                msg = "រកមិនឃើញកាមេរ៉ានៅលើឧបករណ៍នេះទេ។";
            } else if (err && err.name === 'NotReadableError') {
                msg = "កាមេរ៉ាកំពុងប្រើដោយកម្មវិធីផ្សេង។ សូមបិទកម្មវិធីផ្សេងហើយសាកល្បងម្តងទៀត។";
            }
            alert(msg + "\n\n💡 ប្រសិនបើអ្នកកំពុងបើកតាម Facebook / Messenger / TikTok in-app browser សូមចុចបើកជា Safari ឬ Chrome ដោយផ្ទាល់។");
        });
}

export function setupTrackCapabilities(stream: MediaStream) {
    scanState.currentVideoTrack = stream.getVideoTracks()[0] as ScanVideoTrack || null;
    scanState.torchOn = false;

    viewState.cameraZoomDisplay = 'none';
    viewState.cameraTorchDisplay = 'none';
    viewState.cameraOverlayDisplay = 'none';

    if (!scanState.currentVideoTrack || typeof scanState.currentVideoTrack.getCapabilities !== 'function') return;

    let caps = null;
    try { caps = scanState.currentVideoTrack.getCapabilities(); } catch (e) { quietFailure('camera', e); }
    if (!caps) return;

    if (caps.focusMode && caps.focusMode.includes('continuous')) {
        scanState.currentVideoTrack.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(quietly('camera'));
    }

    if (caps.zoom && caps.zoom.max > caps.zoom.min) {
        viewState.cameraZoomRange = { min: caps.zoom.min, max: caps.zoom.max, step: caps.zoom.step || 0.1 };
        let settings: { zoom?: number } = {};
        try { settings = scanState.currentVideoTrack.getSettings(); } catch (e) { quietFailure('camera', e); }
        commitNow();
        setFieldValue('zoomSlider', String(settings.zoom || caps.zoom.min));
        viewState.cameraZoomDisplay = 'flex';
    }

    if (caps.torch) {
        viewState.cameraTorchDisplay = 'flex';
    }

    if (viewState.cameraZoomDisplay === 'flex' || viewState.cameraTorchDisplay === 'flex') {
        viewState.cameraOverlayDisplay = 'flex';
    }
}

export function applyCameraZoomFromSlider(value: string) {
    if (!scanState.currentVideoTrack) return;
    scanState.currentVideoTrack.applyConstraints({ advanced: [{ zoom: parseFloat(value) }] }).catch(quietly('camera'));
}

export function toggleTorch() {
    const track = scanState.currentVideoTrack;
    const requestId = scanState.cameraRequestId;
    if (!track) return;
    const nextState = !scanState.torchOn;
    track.applyConstraints({ advanced: [{ torch: nextState }] })
        .then(() => {
            if (scanState.currentVideoTrack !== track || scanState.cameraRequestId !== requestId) return;
            scanState.torchOn = nextState;
        })
        .catch(quietly('camera'));
}

export function getCoverCropRect(videoElement: Pick<HTMLVideoElement, 'videoWidth' | 'videoHeight'>, container: Element | null) {
    const vw = videoElement.videoWidth, vh = videoElement.videoHeight;
    const cw = container ? container.clientWidth : 0, ch = container ? container.clientHeight : 0;
    if (!vw || !vh || !cw || !ch) return { sx: 0, sy: 0, sWidth: vw, sHeight: vh };
    const videoRatio = vw / vh;
    const containerRatio = cw / ch;
    let sWidth, sHeight;
    if (videoRatio > containerRatio) {
        sHeight = vh;
        sWidth = Math.round(vh * containerRatio);
    } else {
        sWidth = vw;
        sHeight = Math.round(vw / containerRatio);
    }
    return { sx: Math.round((vw - sWidth) / 2), sy: Math.round((vh - sHeight) / 2), sWidth, sHeight };
}

export function startFastNativeScan(videoElement: HTMLVideoElement) {
    scanState.nativeLoopActive = true;
    const requestId = scanState.cameraRequestId;
    const stream = scanState.currentStream;
    const current = () => !!stream && scanState.currentStream === stream && requestId === scanState.cameraRequestId
        && scanState.isCameraScanning && scanState.nativeLoopActive;
    const container = elementOf('videoContainer');
    let lastCheck = 0;
    let nextDelay = LIVE_SCAN_MIN_INTERVAL_MS;
    async function renderLoop(timestamp: number) {
        if (!current()) return;
        if (timestamp - lastCheck > nextDelay) {
            if (!uiState.isModalOpen && videoElement && videoElement.readyState >= videoElement.HAVE_CURRENT_DATA && videoElement.videoWidth > 0 && takeFreshVideoFrame(videoElement)) {
                lastCheck = timestamp;
                const startedAt = (window.performance && performance.now) ? performance.now() : Date.now();
                try {
                    const crop = getCoverCropRect(videoElement, container);
                    const bitmap = await createImageBitmap(videoElement, crop.sx, crop.sy, crop.sWidth, crop.sHeight);
                    try {
                        if (!current()) return;
                        const barcodes = await (scanState.nativeDetector as ScanDetector).detect(bitmap);
                        if (!current()) return;
                        const confirmed = confirmLiveScan(pickScanCode(nativeScanResults(barcodes)));
                        if (confirmed && !uiState.isModalOpen && scanState.currentStream && scanState.isCameraScanning && scanState.nativeLoopActive) {
                            processScannedCode(confirmed);
                        }
                    } finally {
                        bitmap.close();
                    }
                } catch (e) { quietFailure('camera', e); } finally {
                    const now = (window.performance && performance.now) ? performance.now() : Date.now();
                    nextDelay = Math.min(LIVE_SCAN_MAX_INTERVAL_MS, Math.max(LIVE_SCAN_MIN_INTERVAL_MS, Math.round((now - startedAt) * LIVE_SCAN_BACKOFF)));
                }
            }
        }
        if (current()) {
            scheduleScanFrame(videoElement, renderLoop);
        }
    }
    scheduleScanFrame(videoElement, renderLoop);
}
