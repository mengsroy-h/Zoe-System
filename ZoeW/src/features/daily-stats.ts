import { fieldValue, setFieldValue, videoElement } from '../app/refs';
import { viewState } from '../core/view-state';
import { dataState, scanState, uiState } from '../core/state';
import { DB_LISTENER_KEY_DAILY_PICKUP, DB_LISTENER_KEY_DAILY_REVENUE, DB_LISTENER_KEY_HISTORY } from '../core/text';
import { countPickedUpCustomers, getPickupPhoneKey } from '../domain/pickup';
import { scanConfirmedBarcodes } from '../domain/scan-protocol';
import { parseParcelNumber } from '../domain/parcel-number';
import { priceValueUnproven } from '../services/row-operation-lock';
import { getFilterTargetDateKey, pickupStatsAreMeasurable, pickupStatsScope } from './export';
import { dailyScopeLoaded } from '../services/daily-window';
import { requestDailyArchive, viewIsMeasurable } from '../services/db-listeners';
import { MONTHLY_REPORT_UNKNOWN } from './monthly-report';
import { triggerScanAction } from './scan-action';
import { resetLiveScanQuality, resetScanConfirm } from '../services/scan-engine';
import { onScanVideoPause } from '../ui/modal';
import type { ParcelRow } from '../domain/parcel';
import type { LedgerBucketView, PickupDayView } from '../domain/statistics';

export function updateDailyScheduleStats(filteredList: ParcelRow[], isSearchScoped = false) {
    let projectionUnknown = false;
    filteredList = filteredList.flatMap(item => {
        const barcodes = scanConfirmedBarcodes(item);
        if (barcodes === null || item.pricePending && priceValueUnproven(item)) { projectionUnknown = true; return []; }
        return item.scanPending ? [{ ...item, barcodes, count: barcodes.length }] : [item];
    });
    let selectedAllPackages = 0;
    let selectedClosedCount = 0;
    let selectedPackagesPickedUpCount = 0;
    let codTotal = 0;
    let dodTotal = 0;

    const targetDateKey = getFilterTargetDateKey();
    const statsScoped = !isSearchScoped && (!!targetDateKey || uiState.currentFilterMode === 'all');
    const statsScope = pickupStatsScope();
    const listUnknown = !filteredList.length && !viewIsMeasurable([DB_LISTENER_KEY_HISTORY]);
    const dailyUnknown = (days: Partial<Record<string, unknown>>, pathKey: string) => (targetDateKey ? !days[targetDateKey] : !Object.keys(days).length) && !viewIsMeasurable([pathKey]);
    const archiveNeeded = statsScoped && !dailyScopeLoaded(statsScope);
    if (archiveNeeded) requestDailyArchive();
    const revenueUnknown = statsScoped ? archiveNeeded || dailyUnknown(dataState.dailyRevenueData, DB_LISTENER_KEY_DAILY_REVENUE) : listUnknown;
    const pickupUnknown = statsScoped ? !pickupStatsAreMeasurable(statsScope) || dailyUnknown(dataState.dailyPickupData, DB_LISTENER_KEY_DAILY_PICKUP) : listUnknown;

    if (!isSearchScoped && targetDateKey && dataState.dailyRevenueData[targetDateKey]) {
        selectedAllPackages = parseParcelNumber(dataState.dailyRevenueData[targetDateKey].totalCount) || 0;
    } else if (!isSearchScoped && uiState.currentFilterMode === 'all') {
        selectedAllPackages = Object.values(dataState.dailyRevenueData).reduce((sum, d) => sum + (parseParcelNumber((d as LedgerBucketView).totalCount) || 0), 0);
    } else {
        selectedAllPackages = filteredList.reduce((sum, item) => {
            if (item.barcodes && Array.isArray(item.barcodes)) {
                return sum + item.barcodes.length;
            }
            return sum + (parseFloat(item.count) || 1);
        }, 0);
    }

    if (!isSearchScoped && targetDateKey && dataState.dailyPickupData[targetDateKey]) {
        selectedClosedCount = countPickedUpCustomers(dataState.dailyPickupData[targetDateKey]);
        selectedPackagesPickedUpCount = parseParcelNumber(dataState.dailyPickupData[targetDateKey].packagesPickedUp) || 0;
    } else if (!isSearchScoped && uiState.currentFilterMode === 'all') {
        selectedClosedCount = Object.values(dataState.dailyPickupData).reduce((sum, d) => sum + countPickedUpCustomers(d), 0);
        selectedPackagesPickedUpCount = Object.values(dataState.dailyPickupData).reduce((sum, d) => sum + (parseParcelNumber((d as PickupDayView).packagesPickedUp) || 0), 0);
    } else {
        const pickedPhones = new Set();
        selectedPackagesPickedUpCount = filteredList.reduce((sum, item) => {
            const picked = Array.isArray(item.barcodes)
                ? item.barcodes.filter(b => b && b.isClosed).length
                : item.isClosed ? (parseFloat(item.count) || 1) : 0;
            if (picked > 0) pickedPhones.add(getPickupPhoneKey(item));
            return sum + picked;
        }, 0);
        selectedClosedCount = pickedPhones.size;
    }

    codTotal = filteredList.reduce((sum, item) => {
        if (item.barcodes && Array.isArray(item.barcodes)) {
            return sum + item.barcodes.filter(b => !b.isClosed).reduce((bSum, b) => bSum + (parseFloat(b.cod) || 0), 0);
        }
        return sum + (!item.isClosed ? (parseFloat(item.cod) || 0) : 0);
    }, 0);

    dodTotal = filteredList.reduce((sum, item) => {
        if (item.barcodes && Array.isArray(item.barcodes)) {
            return sum + item.barcodes.filter(b => !b.isClosed).reduce((bSum, b) => bSum + (parseFloat(b.dod) || 0), 0);
        }
        return sum + (!item.isClosed ? (parseFloat(item.dod) || 0) : 0);
    }, 0);

    codTotal = Math.round(codTotal * 100) / 100;
    dodTotal = Math.round(dodTotal * 100) / 100;

    let combinedTotalDollar = Math.round((codTotal + dodTotal) * 100) / 100;
    let codRiel = Math.round(codTotal * dataState.exchangeRateRiel);
    let dodRiel = Math.round(dodTotal * dataState.exchangeRateRiel);
    let totalRiel = Math.round(combinedTotalDollar * dataState.exchangeRateRiel);

    let filteredRemainingCount = filteredList.reduce((sum, item) => {
        if (item.barcodes && Array.isArray(item.barcodes)) {
            return sum + item.barcodes.filter(b => !b.isClosed).length;
        }
        return sum + (!item.isClosed ? (parseFloat(item.count) || 1) : 0);
    }, 0);

    const summary: Record<string, string> = {
        grandTotalCount: String(filteredRemainingCount),
        todayTotalCount: revenueUnknown ? MONTHLY_REPORT_UNKNOWN : String(selectedAllPackages),
        todayClosedCount: pickupUnknown ? MONTHLY_REPORT_UNKNOWN : String(selectedClosedCount),
        todayPackagesPickedUpCount: pickupUnknown ? MONTHLY_REPORT_UNKNOWN : String(selectedPackagesPickedUpCount),
        summaryCodDollar: `$${codTotal.toFixed(2)}`,
        summaryCodRiel: `${codRiel.toLocaleString()} ៛`,
        summaryDodDollar: `$${dodTotal.toFixed(2)}`,
        summaryDodRiel: `${dodRiel.toLocaleString()} ៛`,
        summaryTotalDollar: `$${combinedTotalDollar.toFixed(2)}`,
        summaryTotalRiel: `${totalRiel.toLocaleString()} ៛`
    };
    const fromDailyRecords = ['todayTotalCount', 'todayClosedCount', 'todayPackagesPickedUpCount'];
    for (const key of Object.keys(summary)) if (projectionUnknown || listUnknown && !fromDailyRecords.includes(key)) summary[key] = MONTHLY_REPORT_UNKNOWN;
    viewState.dataSummary = summary;
}

export function submitManualBarcode() {
    if (uiState.isModalOpen) return;
    let scannedCode = fieldValue('hwScannerInput').trim();
    if (scannedCode) {
        setFieldValue('hwScannerInput', '');
        triggerScanAction(scannedCode);
    }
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
        } catch(e) {}
    }
}

export function showCameraClosedBox() {
    viewState.cameraView = 'closed';
}

export function closeCameraManually() {
    stopCurrentStream();
    showCameraClosedBox();
}

