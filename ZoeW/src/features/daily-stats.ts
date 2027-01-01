import { fieldValue, setFieldValue } from '../app/refs';
import { viewState } from '../core/view-state';
import { dataState, uiState } from '../core/state';
import { DB_LISTENER_KEY_DAILY_PICKUP, DB_LISTENER_KEY_DAILY_REVENUE, DB_LISTENER_KEY_HISTORY } from '../core/text';
import { countPickedUpCustomers, getPickupPhoneKey } from '../domain/pickup-marks';
import { scanConfirmedBarcodes } from '../domain/scan-protocol';
import { parseParcelNumber } from '../domain/parcel-number';
import { priceValueUnproven } from '../services/row-operation-lock';
import { getFilterTargetDateKey, pickupStatsAreMeasurable, pickupStatsScope } from './export';
import { dailyScopeLoaded } from '../services/daily-window';
import { requestDailyArchive } from '../services/db-listeners';
import { stopCurrentStream, showCameraClosedBox } from '../services/camera-stream';
import type { ParcelRow } from '../domain/parcel';
import type { LedgerBucketView, PickupDayView } from '../domain/statistics';
import { MONTHLY_REPORT_UNKNOWN } from '../ui/money-text';
import { triggerScanAction } from '../core/app-calls';
import { viewIsMeasurable } from '../services/listener-health';
import { roundMoney } from '../core/money';
export { stopCurrentStream, showCameraClosedBox } from '../services/camera-stream';

export function updateDailyScheduleStats(filteredList: ParcelRow[], isSearchScoped = false) {
    let projectionUnknown = false;
    filteredList = filteredList.flatMap(item => {
        const barcodes = scanConfirmedBarcodes(item);
        if (barcodes === null || item.pricePending && priceValueUnproven(item)) { projectionUnknown = true; return []; }
        return item.scanPending ? [{ ...item, barcodes, count: barcodes.length }] : [item];
    });
    let selectedAllPackages: number;
    let selectedClosedCount: number;
    let selectedPackagesPickedUpCount: number;
    let codTotal: number;
    let dodTotal: number;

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

    codTotal = roundMoney(codTotal);
    dodTotal = roundMoney(dodTotal);

    const combinedTotalDollar = roundMoney(codTotal + dodTotal);
    const codRiel = Math.round(codTotal * dataState.exchangeRateRiel);
    const dodRiel = Math.round(dodTotal * dataState.exchangeRateRiel);
    const totalRiel = Math.round(combinedTotalDollar * dataState.exchangeRateRiel);

    const filteredRemainingCount = filteredList.reduce((sum, item) => {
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
    const scannedCode = fieldValue('hwScannerInput').trim();
    if (scannedCode) {
        setFieldValue('hwScannerInput', '');
        triggerScanAction(scannedCode);
    }
}

export function closeCameraManually() {
    stopCurrentStream();
    showCameraClosedBox();
}
