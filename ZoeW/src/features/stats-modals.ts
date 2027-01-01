import { fieldHasBadInput, fieldValue, focusField, setFieldValue } from '../app/refs';
import { viewState } from '../core/view-state';
import { dataState, firebaseState, uiState } from '../core/state';
import { getServerNow } from '../core/clock';
import { modalIsOpen } from '../core/modals';
import { DB_LISTENER_KEY_DAILY_REVENUE, DB_LISTENER_KEY_MONTHLY_REVENUE, STATS_COLLECTED_VIEW_KEYS, STATS_DAILY_VIEW_KEYS } from '../core/text';
import { getFormattedDate } from '../core/timezone';
import { sanitizeInput } from '../domain/barcode';
import { COLLECTED_CLOSER_UNKNOWN, COLLECTED_CLOSER_ZTO, DAILY_COLLECTED_DAY_PATTERN, DAILY_COLLECTED_KEEP_DAYS, collectedClosersOfDay, collectedTotalsOfDay } from '../domain/collected';
import { deviceCloserKey } from './device-info';
import { SHOP_DEVICE_LABEL_MAX, refreshShopDeviceDirectory, setShopDeviceLabel, shopDeviceCanLabel, shopDeviceLabelText, shopDeviceNameOf } from './shop-device';
import { addRevenueToDailyAndMonthlyRecord, correctDailyLedgerToActual, correctRevenueLedgerToActual, statsMoney } from '../domain/ledger';
import { collectedValueIsMeasurable, collectedValueOf, uncollectedValueByDate } from './export';
import { statsCount } from './monthly-report';
import { requestDailyArchive } from '../services/db-listeners';
import { dailyArchiveNote, dailyScopeLoaded, watchDailyArchive } from '../services/daily-window';
import { commitManualAdjustment, commitPairedAdjustment, settleManualMonth } from '../services/manual-adjust';
import type { ManualAdjustStatus } from '../services/manual-adjust';
import { askInApp } from '../ui/ask';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { closeModal, openModalHelper } from '../ui/modal';
import { buildCollectedCardItem, buildStatCardItem } from '../ui/modal-stack';
import { showToast } from '../ui/toast';
import { moneyEditBlockText } from './data-source';
import { SCAN_MONEY_MAX } from '../domain/parcel-number';
import { dbListenerViewIsStale, emptyViewMessage } from '../services/listener-health';
import { moneyCents, roundMoney } from '../core/money';

export function isMonthKeyRetained(ymKey: string) {
    const keys = new Set(Object.keys(dataState.monthlyRevenueData));
    keys.add(ymKey);
    const latestThreeKeys = Array.from(keys).sort().reverse().slice(0, 3);
    return latestThreeKeys.includes(ymKey);
}

export function openManualAdjustModal() {
    const blocked = moneyEditBlockText();
    if (blocked) { showToast(blocked); return; }
    setFieldValue('manualDateInput', getFormattedDate());
    setFieldValue('manualCodChangeInput', '');
    setFieldValue('manualDodChangeInput', '');
    setFieldValue('manualCountChangeInput', '');
    openModalHelper('manualAdjustModal');
}

function manualAdjustTyped() {
    return [fieldValue('manualDateInput'), fieldValue('manualCodChangeInput'), fieldValue('manualDodChangeInput'), fieldValue('manualCountChangeInput')].join('\n');
}

export async function submitManualAdjustment(oldMonthAgreed = '') {
    if (viewState.manualAdjustBusy) return;
    const blocked = moneyEditBlockText();
    if (blocked) { showToast(blocked); return; }

    const dateVal = sanitizeInput(fieldValue('manualDateInput').trim());
    let codChange = Number(fieldValue('manualCodChangeInput').trim());
    let dodChange = Number(fieldValue('manualDodChangeInput').trim());
    const countChange = Number(fieldValue('manualCountChangeInput').trim());

    if (fieldHasBadInput('manualCodChangeInput') || fieldHasBadInput('manualDodChangeInput') || fieldHasBadInput('manualCountChangeInput')
        || !Number.isSafeInteger(moneyCents(codChange)) || !Number.isSafeInteger(moneyCents(dodChange)) || !Number.isSafeInteger(countChange)) {
        alert("សូមបញ្ចូលទឹកប្រាក់ជាលេខត្រឹមត្រូវ និងចំនួនកញ្ចប់ជាចំនួនគត់ដែលអាចគណនាបាន។");
        return;
    }
    if ([codChange, dodChange].some((value) => roundMoney(value) !== value)) {
        alert("ទឹកប្រាក់ COD និង DOD មានបានត្រឹម ២ ខ្ទង់ក្រោយចុច (ឧ. 1.25)។ មិនបានរក្សាទុកទេ។");
        return;
    }
    codChange = roundMoney(codChange);
    dodChange = roundMoney(dodChange);

    const tooLarge = ([
        { field: 'manualCodChangeInput', label: 'COD', unit: '$', value: codChange },
        { field: 'manualDodChangeInput', label: 'DOD', unit: '$', value: dodChange },
        { field: 'manualCountChangeInput', label: 'ចំនួនកញ្ចប់', unit: '', value: countChange }
    ] as const).find(({ value }) => Math.abs(value) > SCAN_MONEY_MAX);
    if (tooLarge) {
        const { field, label, unit, value } = tooLarge;
        showToast(`⚠️ ${label} ${value < 0 ? '-' : ''}${unit}${Math.abs(value)} ធំខុសធម្មតា (លើស ${unit}${SCAN_MONEY_MAX}) — ប្រហែលជាលេខ Barcode ឬលេខទូរស័ព្ទចូលខុសប្រអប់។ មិនបានកែប្រែទេ ៖ សូមកែ ${label} ហើយចុច «បញ្ជាក់ការកែប្រែ» ម្ដងទៀត។`);
        focusField(field);
        return;
    }

    if (!codChange && !dodChange && !countChange) {
        alert("សូមបញ្ចូលយ៉ាងហោចណាស់ការកែប្រែ COD, DOD ឬចំនួនកញ្ចប់មួយ!");
        return;
    }

    const dateRegex = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
    if (!dateVal || !dateRegex.test(dateVal)) {
        alert("សូមបញ្ចូលកាលបរិច្ឆេទឱ្យបានត្រឹមត្រូវតាមទម្រង់ YYYY-MM-DD (ឧ. 2026-06-05)!");
        return;
    }
    const [adjYear = NaN, adjMonth = NaN, adjDay = NaN] = dateVal.split('-').map(Number);
    const adjParsedDate = new Date(adjYear, adjMonth - 1, adjDay);
    if (adjParsedDate.getFullYear() !== adjYear || adjParsedDate.getMonth() !== adjMonth - 1 || adjParsedDate.getDate() !== adjDay) {
        alert("កាលបរិច្ឆេទមិនត្រឹមត្រូវទេ! សូមពិនិត្យខែ/ថ្ងៃម្តងទៀត (ឧ. ខែកុម្ភៈគ្មានថ្ងៃទី 30 ទេ)។");
        return;
    }

    if (dateVal > getFormattedDate() && !dataState.dailyRevenueData[dateVal]) {
        alert("ថ្ងៃ " + dateVal + " មិនទាន់មកដល់ទេ! សូមពិនិត្យឆ្នាំ ខែ និងថ្ងៃ ហើយសាកម្តងទៀត។");
        return;
    }

    if (dailyScopeLoaded(dateVal) && !dbListenerViewIsStale(DB_LISTENER_KEY_DAILY_REVENUE)) {
        const day = dataState.dailyRevenueData[dateVal] || {};
        const tooLow = ([
            { field: 'manualCodChangeInput', change: codChange, stored: statsMoney(day.codDollar), text: (value: number) => 'COD $' + value.toFixed(2) },
            { field: 'manualDodChangeInput', change: dodChange, stored: statsMoney(day.dodDollar), text: (value: number) => 'DOD $' + value.toFixed(2) },
            { field: 'manualCountChangeInput', change: countChange, stored: statsCount(day.totalCount), text: (value: number) => value + ' កញ្ចប់' }
        ] as const).find(({ change, stored }) => moneyCents(stored + change) < 0);
        if (tooLow) {
            showToast('⚠️ ថ្ងៃ ' + dateVal + ' មានតែ ' + tooLow.text(tooLow.stored) + ' — ដក ' + tooLow.text(-tooLow.change) + ' មិនបានទេ។ សូមពិនិត្យលេខ ហើយរក្សាទុកម្តងទៀត។');
            focusField(tooLow.field);
            return;
        }
    }

    const adjYmKey = dateVal.substring(0, 7);
    const monthKept = isMonthKeyRetained(adjYmKey);
    if (!monthKept) {
        if (dbListenerViewIsStale(DB_LISTENER_KEY_MONTHLY_REVENUE)) {
            showToast("⏳ ស្ថិតិប្រចាំខែមិនទាន់ Sync — សូមរង់ចាំបន្តិច ហើយកែម្ដងទៀត។");
            return;
        }
        const typed = manualAdjustTyped();
        if (oldMonthAgreed !== typed) {
            if (await askInApp("ខែ " + adjYmKey + " ចាស់ជាង ៣ ខែដែលសរុបប្រចាំខែរក្សាទុក ➜ ការកែប្រែរក្សាទុកតែក្នុងស្ថិតិថ្ងៃ " + dateVal + " (របាយការណ៍ប្រចាំខែគណនាពីថ្ងៃ)។ តើអ្នកចង់បន្តទេ?", '✅ បន្ត',
                () => modalIsOpen('manualAdjustModal') && manualAdjustTyped() === typed)) await submitManualAdjustment(typed);
            return;
        }
    }

    viewState.manualAdjustBusy = true;
    const operationDb = firebaseState.db;
    const operationAuth = firebaseState.authGeneration;
    const native = !firebaseState.fb?.__supabase;
    const manualAt = getServerNow();
    const isCurrent = () => operationDb === firebaseState.db && operationAuth === firebaseState.authGeneration;
    const saveInTwoSteps = (): Promise<ManualAdjustStatus> => settleManualMonth(dateVal, correctRevenueLedgerToActual(dateVal,
        addRevenueToDailyAndMonthlyRecord(dateVal, codChange, dodChange, countChange, undefined, manualAt), codChange, dodChange, countChange),
    { cod: codChange, dod: dodChange, count: countChange }, isCurrent);
    const reconciled: Promise<ManualAdjustStatus> = native
        ? commitManualAdjustment(dateVal, codChange, dodChange, countChange, monthKept)
        : monthKept
            ? commitPairedAdjustment(dateVal, codChange, dodChange, countChange, manualAt).then((status): ManualAdjustStatus | Promise<ManualAdjustStatus> => (status.refused && isCurrent() ? saveInTwoSteps() : status))
            : correctDailyLedgerToActual(dateVal, codChange, dodChange, countChange, manualAt);
    reconciled.then((status) => {
        if (!isCurrent() || (status && status.stale)) return;
        if (status && status.ok) {
            showToast(monthKept ? "✅ កែប្រែស្ថិតិ COD, DOD និងកញ្ចប់ដោយដៃបានជោគជ័យ!" : "✅ កែប្រែស្ថិតិថ្ងៃ " + dateVal + " ដោយដៃបានជោគជ័យ!");
            return;
        }
        const ledgerErr = new Error('Manual revenue reconciliation did not commit');
        if (window.ZoeErrors) ZoeErrors.capture(ledgerErr, { zone: 'money', context: 'submitManualAdjustment ledger reconciliation' });
        showToast("⚠️ ការកែប្រែមិនទាន់រក្សាទុកពេញលេញទេ! សូមពិនិត្យស្ថិតិដែលបានរក្សាទុក និងបណ្តាញ ហើយប្រាប់ Admin មុនធ្វើការកែប្រែដដែលម្តងទៀត។");
    }, (ledgerErr) => {
        if (!isCurrent()) return;
        if (window.ZoeErrors) ZoeErrors.capture(ledgerErr, { zone: 'money', context: 'submitManualAdjustment ledger reconciliation' });
        showToast("⚠️ ការកែប្រែមិនទាន់រក្សាទុកពេញលេញទេ! សូមពិនិត្យស្ថិតិដែលបានរក្សាទុក និងបណ្តាញ ហើយប្រាប់ Admin មុនធ្វើការកែប្រែដដែលម្តងទៀត។");
    }).finally(() => {
        if (isCurrent()) viewState.manualAdjustBusy = false;
    });

    closeModal('manualAdjustModal');
    showToast("⏳ កំពុងផ្ទៀងផ្ទាត់ការកែប្រែស្ថិតិជាមួយ Firebase…");
    refreshCurrentHistoryView();
}

export function renderDailyStatsView() {
    const sortedKeys = Object.keys(dataState.dailyRevenueData).filter((dateStr) => dailyScopeLoaded(dateStr)).sort().reverse();
    const uncollectedMap = uncollectedValueByDate();
    const archiveNote = dailyArchiveNote();

    if (sortedKeys.length === 0) {
        uiState.dailyStatsView = { empty: archiveNote || emptyViewMessage(STATS_DAILY_VIEW_KEYS, 'គ្មានទិន្នន័យប្រចាំថ្ងៃទេ'), cards: [], note: null };
    } else {
        uiState.dailyStatsView = {
            empty: null,
            note: archiveNote,
            cards: sortedKeys.map((dateStr) => {
                const data = dataState.dailyRevenueData[dateStr] || {};
                return buildStatCardItem('ថ្ងៃទី', dateStr,
                    statsMoney(data.codDollar), statsMoney(data.dodDollar), statsCount(data.totalCount),
                    collectedValueOf(data.codDollar, data.dodDollar, uncollectedMap[dateStr]), collectedValueIsMeasurable(dateStr));
            })
        };
    }
    uiState.touch();
}

export function openDailyStatsModal() {
    requestDailyArchive();
    renderDailyStatsView();
    openModalHelper('dailyStatsModal');
}

watchDailyArchive(() => {
    if (modalIsOpen('dailyStatsModal')) renderDailyStatsView();
});

function collectedCloserLabel(closer: string) {
    if (closer === COLLECTED_CLOSER_ZTO) return { name: 'បិទតាម ZTO ស្វ័យប្រវត្តិ', detail: 'ZTO បិទបញ្ជីរួច', known: false, editable: false };
    if (closer === COLLECTED_CLOSER_UNKNOWN) return { name: 'មិនដឹងទូរស័ព្ទ', detail: 'គ្មានព័ត៌មានទូរស័ព្ទ', known: false, editable: false };
    const tail = '••' + closer.slice(-4);
    const named = shopDeviceNameOf(closer);
    const editable = shopDeviceCanLabel(closer);
    if (closer === deviceCloserKey()) {
        const model = uiState.deviceInfo && uiState.deviceInfo.model;
        if (named && named.label) return { name: named.label, detail: 'ទូរស័ព្ទនេះ · ' + (model ? model + ' · ' : '') + tail, known: true, editable };
        return { name: model || 'ទូរស័ព្ទនេះ', detail: 'ទូរស័ព្ទនេះ · ' + tail, known: true, editable };
    }
    if (named && named.label) return { name: named.label, detail: (named.model ? named.model + ' · ' : '') + (named.platform ? named.platform + ' · ' : '') + tail, known: true, editable };
    if (named && named.model) return { name: named.model, detail: (named.platform ? named.platform + ' · ' : '') + tail, known: true, editable };
    return { name: 'ទូរស័ព្ទ ' + tail, detail: named && named.platform ? named.platform : 'ទូរស័ព្ទផ្សេង', known: true, editable };
}

const SHOP_DEVICE_LABEL_RESULT_TEXT: Record<string, string> = {
    missing: '❌ រកទូរស័ព្ទនេះក្នុងបញ្ជីហាងមិនឃើញ — បើក App លើទូរស័ព្ទនោះម្តង ហើយសាកម្តងទៀត។',
    invalid: '❌ ឈ្មោះវែងពេក — យ៉ាងច្រើន ' + SHOP_DEVICE_LABEL_MAX + ' តួ។',
    offline: '📴 គ្មានអ៊ីនធឺណិត — ឈ្មោះមិនទាន់រក្សាទុកទេ។',
    failed: '❌ មិនអាចរក្សាទុកឈ្មោះទូរស័ព្ទបានទេ — សាកម្តងទៀត។'
};

const shopDeviceLabelSaving = { closer: '' };

export async function renameShopDevice(closer: unknown) {
    const key = typeof closer === 'string' ? closer : '';
    if (!shopDeviceCanLabel(key) || shopDeviceLabelSaving.closer) return;
    const current = collectedCloserLabel(key);
    const named = shopDeviceNameOf(key);
    const typed = prompt('ឈ្មោះទូរស័ព្ទ «' + current.name + '» (យ៉ាងច្រើន ' + SHOP_DEVICE_LABEL_MAX + ' តួ · ទុកទទេ ➜ បង្ហាញម៉ូដែល)៖', named ? named.label : '');
    if (typed === null) return;
    if (!shopDeviceLabelText(typed) && named && named.label
        && !await askInApp('លុបឈ្មោះ «' + named.label + '» ហើយបង្ហាញម៉ូដែលវិញ?', '🗑️ លុបឈ្មោះ', () => shopDeviceNameOf(key)?.label === named.label)) return;
    shopDeviceLabelSaving.closer = key;
    let result;
    try {
        result = await setShopDeviceLabel(key, typed);
    } finally {
        shopDeviceLabelSaving.closer = '';
    }
    if (result === 'stale') return;
    if (result !== 'saved') {
        showToast(SHOP_DEVICE_LABEL_RESULT_TEXT[result] || SHOP_DEVICE_LABEL_RESULT_TEXT.failed || '');
        return;
    }
    showToast(shopDeviceLabelText(typed) ? '✅ បានរក្សាទុកឈ្មោះទូរស័ព្ទ' : '✅ ទូរស័ព្ទនេះបង្ហាញម៉ូដែលវិញ');
    if (modalIsOpen('collectedStatsModal')) renderCollectedStatsView();
    void refreshShopDeviceDirectory().then((fresh) => {
        if (fresh && modalIsOpen('collectedStatsModal')) renderCollectedStatsView();
    });
}

function renderCollectedStatsView() {
    const days = Object.keys(dataState.dailyCollectedData || {})
        .filter((day) => DAILY_COLLECTED_DAY_PATTERN.test(day))
        .sort().reverse()
        .slice(0, DAILY_COLLECTED_KEEP_DAYS);

    if (!days.length) {
        uiState.collectedStatsView = { empty: emptyViewMessage(STATS_COLLECTED_VIEW_KEYS, 'មិនទាន់មានកញ្ចប់ណាបិទ «យក» ក្នុង ៧ ថ្ងៃចុងក្រោយទេ'), cards: [] };
    } else {
        const rows = [...(dataState.scanHistory || []), ...(dataState.deletedItems || [])];
        uiState.collectedStatsView = {
            empty: null,
            cards: days.map((day) => {
                const record = dataState.dailyCollectedData[day];
                const closers = collectedClosersOfDay(day, record, rows).map((tally) => ({ ...tally, ...collectedCloserLabel(tally.closer) }));
                return buildCollectedCardItem(day, collectedTotalsOfDay(record), closers);
            })
        };
    }
    uiState.touch();
}

export function openCollectedStatsModal() {
    renderCollectedStatsView();
    openModalHelper('collectedStatsModal');
    void refreshShopDeviceDirectory().then((fresh) => {
        if (fresh && modalIsOpen('collectedStatsModal')) renderCollectedStatsView();
    });
}
