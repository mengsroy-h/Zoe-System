import { dataState, firebaseState, uiState } from '../core/state';
import { liveShopScope } from '../core/shop-scope';
import { countPickedUpCustomers } from '../domain/pickup';
import { getCurrentFilterLabel, getPickupResetTargetDates, pickupStatsAreMeasurable, pickupStatsScope } from './export';
import { requestPinBeforeConfig } from './pin';
import { requestDailyArchive } from '../services/db-listeners';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { askInApp } from '../ui/ask';
import { showToast, startJobToast } from '../ui/toast';
import { parseParcelNumber } from '../domain/parcel-number';
import { PICKUP_RESET_CHECKED_TEXT, PICKUP_RESET_PENDING_TEXT, PICKUP_RESET_UNAVAILABLE_TEXT, pickupResetPendingState, resumePickupResetOutcomes, runPickupResetBatch } from '../services/pickup-reset';
import type { PickupDayView } from '../domain/statistics';
import type { BackendPickupResetResult } from '../services/backend-types';

let pickupResetCheck: { generation: number } | null = null;

function toldPickupResetRuns() {
    const runs = dataState.pickupResetInFlight || pickupResetCheck?.generation === firebaseState.authGeneration;
    if (runs) showToast('⏳ Reset មុនកំពុងដំណើរការ — សូមរង់ចាំវាចប់សិន។');
    return runs;
}

export function requestPinBeforeResetPickup() {
    if (toldPickupResetRuns()) return;
    requestPinBeforeConfig(resetPickupStats, 'resetPickup');
}

let pickupResetOwner: object | null = null;

function applyPickupResetSnapshot(dateKey: string, result: Pick<BackendPickupResetResult, 'snapshot'> | null | undefined) {
    const saved = result?.snapshot?.val() as PickupDayView | null | undefined;
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return;
    const currentRevision = dataState.dailyPickupData[dateKey]?.pickupRevision;
    if (Number.isSafeInteger(currentRevision) && (!Number.isSafeInteger(saved.pickupRevision) || (currentRevision as number) > (saved.pickupRevision as number))) return;
    dataState.dailyPickupData[dateKey] = { ...saved, pickedUpPhones: saved.pickedUpPhones || {}, pickedUpBarcodes: saved.pickedUpBarcodes || {} };
}

async function recheckPickupReset(scope: string, uid: string) {
    const check = { generation: firebaseState.authGeneration };
    pickupResetCheck = check;
    const job = startJobToast('⏳ កំពុងពិនិត្យ Reset មុនជាមួយ Server...');
    try { await resumePickupResetOutcomes(); }
    finally {
        job.end();
        if (pickupResetCheck === check) pickupResetCheck = null;
    }
    if (scope !== liveShopScope() || uid !== firebaseState.auth?.currentUser?.uid) return;
    const state = pickupResetPendingState(scope, uid);
    showToast(state === 'unavailable' ? PICKUP_RESET_UNAVAILABLE_TEXT : state ? PICKUP_RESET_PENDING_TEXT : PICKUP_RESET_CHECKED_TEXT);
}

export async function resetPickupStats() {
    if (toldPickupResetRuns()) return;
    const resetScope = liveShopScope();
    const resetUid = firebaseState.auth?.currentUser?.uid;
    const pendingState = resetScope && resetUid ? pickupResetPendingState(resetScope, resetUid) : '';
    if (pendingState === 'pending') return recheckPickupReset(resetScope, resetUid as string);
    if (pendingState) {
        showToast(PICKUP_RESET_UNAVAILABLE_TEXT);
        return;
    }
    const filterLabel = getCurrentFilterLabel();
    if (!pickupStatsAreMeasurable(pickupStatsScope())) {
        requestDailyArchive();
        showToast(`⏳ ចំនួន «យករួច» មិនទាន់ Sync — សូមរង់ចាំបន្តិច រួច Reset តម្រង «${filterLabel}» ម្តងទៀត។`);
        return;
    }
    const targetDates = getPickupResetTargetDates();
    if (!targetDates.length) {
        showToast(`⚠️ គ្មានទិន្នន័យ «យករួច» ក្នុងតម្រង «${filterLabel}» ដើម្បី Reset ទេ។`);
        return;
    }
    const customersNow = () => targetDates.reduce((sum, d) => sum + countPickedUpCustomers(dataState.dailyPickupData[d]), 0);
    const packagesNow = () => targetDates.reduce((sum, d) => sum + (parseParcelNumber((dataState.dailyPickupData[d] || {}).packagesPickedUp) || 0), 0);
    const currentCustomers = customersNow();
    const currentPackages = packagesNow();
    if (!currentCustomers && !currentPackages) {
        showToast(`⚠️ តម្រង «${filterLabel}» មានចំនួនយករួច 0 រួចជាស្រេច — គ្មានអ្វីត្រូវ Reset ទេ។`);
        return;
    }
    const scopeNote = uiState.currentFilterMode === 'all'
        ? `ទិន្នន័យ ${targetDates.length} ថ្ងៃ`
        : `ថ្ងៃផ្សេងមិនប៉ះពាល់ទេ`;
    if (!await askInApp(`តើអ្នកពិតជាចង់ Reset ចំនួនអតិថិជនយក (${currentCustomers}) និងចំនួនកញ្ចប់យក (${currentPackages}) ក្នុងតម្រង «${filterLabel}» ទៅ 0 មែនទេ?\n\n· ${scopeNote}\n· ទឹកប្រាក់ COD/DOD និងបញ្ជីកញ្ចប់ មិនប្តូរទេ`,
        'Reset ទៅ 0', () => !dataState.pickupResetInFlight && customersNow() === currentCustomers && packagesNow() === currentPackages)) return;
    if (!firebaseState.dbRefDailyPickup || !firebaseState.db || !firebaseState.fb) {
        showToast("⚠️ មិនអាច Reset បានទេ! សូមពិនិត្យការតភ្ជាប់ Firebase ហើយសាកល្បងម្តងទៀត។");
        return;
    }
    if (!resetScope || !resetUid) {
        showToast('⚠️ មិនទាន់ផ្ទៀងផ្ទាត់ហាង និងគណនីសម្រាប់ Reset ទេ។');
        return;
    }
    const confirmedPendingState = pickupResetPendingState(resetScope, resetUid);
    if (confirmedPendingState) {
        showToast(confirmedPendingState === 'unavailable' ? PICKUP_RESET_UNAVAILABLE_TEXT : PICKUP_RESET_PENDING_TEXT);
        return;
    }

    const resetDatabase = firebaseState.db;
    const resetAuthGeneration = firebaseState.authGeneration;
    const resetSdk = firebaseState.fb;
    const resetOwner = {};
    pickupResetOwner = resetOwner;
    const resetIsCurrent = () => pickupResetOwner === resetOwner && resetDatabase === firebaseState.db && resetSdk === firebaseState.fb
        && resetAuthGeneration === firebaseState.authGeneration && resetScope === liveShopScope() && resetUid === firebaseState.auth?.currentUser?.uid;
    dataState.pickupResetInFlight = true;
    let result;
    let resetDays = 0;
    const progress = () => `⏳ កំពុង Reset ${resetDays}/${targetDates.length} ថ្ងៃ...`;
    const job = startJobToast(progress());
    try {
        result = await runPickupResetBatch(targetDates, resetIsCurrent, (dateKey, saved) => {
            if (!resetIsCurrent()) return;
            applyPickupResetSnapshot(dateKey, saved);
            resetDays++;
            job.step(progress());
        });
    } finally {
        job.end();
        if (resetIsCurrent()) dataState.pickupResetInFlight = false;
    }
    if (!resetIsCurrent()) return;
    refreshCurrentHistoryView();
    if (!result || result.status === 'hold') {
        showToast((result?.doneCount ? `⏳ Reset បានផ្ទៀងផ្ទាត់ ${result.doneCount} ថ្ងៃ។ ` : '') + PICKUP_RESET_PENDING_TEXT);
    } else if (result.status === 'unavailable') {
        showToast(PICKUP_RESET_UNAVAILABLE_TEXT);
    } else if (result.status !== 'stale' && !result.doneCount && result.failedCount > 0) {
        showToast('❌ Reset មិនបានជោគជ័យទេ — គ្មានការសម្អាតដែលបានបញ្ជាក់។ សូម Sync រួចពិនិត្យមុនសាកល្បងម្តងទៀត។');
    } else if (result.status === 'complete') {
        showToast(`✅ Reset ចំនួនអតិថិជន និងកញ្ចប់យករួច ក្នុងតម្រង «${filterLabel}» ជោគជ័យ!`);
    } else if (result.status !== 'stale') {
        showToast(`⚠️ Reset បានផ្ទៀងផ្ទាត់ ${result.doneCount} ថ្ងៃ — សូមពិនិត្យទិន្នន័យមុនស្នើ Reset ថ្មី។`);
    }
}
