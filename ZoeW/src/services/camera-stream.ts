import { scanState } from '../core/state';
import { viewState } from '../core/view-state';
import { resetLiveScanQuality, resetScanConfirm } from './scan-engine';
import { videoElement } from '../core/app-calls';
import { quietFailure, quietly } from '../core/quiet';

export function resumeScanVideo() {
    if (!scanState.currentStream || !scanState.isCameraScanning) return;
    const video = videoElement('video');
    if (!video) return;
    try {
        const playing = video.play();
        if (playing && typeof playing.catch === 'function') playing.catch(quietly('camera-stream'));
    } catch (e) { quietFailure('camera-stream', e); }
}

export function onScanVideoPause() {
    if (!scanState.currentStream || !scanState.isCameraScanning) return;
    if (scanState.scanVideoResumeTimer) return;
    scanState.scanVideoResumeTimer = setTimeout(() => {
        scanState.scanVideoResumeTimer = null;
        const video = videoElement('video');
        if (!video || !video.paused) return;
        resumeScanVideo();
    }, 150);
}

export function stopCurrentStream() {
    scanState.cameraRequestId++;
    scanState.isCameraStarting = false;
    scanState.isCameraScanning = false;
    scanState.nativeLoopActive = false;
    scanState.zxingLoopActive = false;
    if (scanState.pendingLoadedMetadataHandler) {
        const pendingVideoEl = videoElement('video');
        if (pendingVideoEl) pendingVideoEl.removeEventListener('loadedmetadata', scanState.pendingLoadedMetadataHandler);
        scanState.pendingLoadedMetadataHandler = null;
    }
    if (scanState.currentStream) {
        scanState.currentStream.getTracks().forEach(track => {
            track.stop();
            track.enabled = false;
        });
        scanState.currentStream = null;
    }
    scanState.currentVideoTrack = null;
    scanState.torchOn = false;
    viewState.cameraOverlayDisplay = 'none';
    if (scanState.scanVideoResumeTimer) {
        clearTimeout(scanState.scanVideoResumeTimer);
        scanState.scanVideoResumeTimer = null;
    }
    resetScanConfirm();
    resetLiveScanQuality();
    const video = videoElement('video');
    if (video) {
        video.removeEventListener('pause', onScanVideoPause);
        video.pause();
        video.srcObject = null;
    }
    if (scanState.codeReader && typeof scanState.codeReader.reset === 'function') {
        try {
            scanState.codeReader.reset();
        } catch (e) { quietFailure('camera-stream', e); }
    }
}

export function showCameraClosedBox() {
    viewState.cameraView = 'closed';
}
