import { ztoListGroupModel } from '../app/components/zto/model';
import { dataState, ztoState } from '../core/state';
import { DB_LISTENER_KEY_DAILY_PICKUP, VIEW_NOT_MEASURABLE_NOTICE, VIEW_NOT_MEASURABLE_TEXT, ZTO_SYNC_VIEW_KEYS, ztoExpectedTexts, ztoMismatchTexts, ztoTextWithCodePoints } from '../core/text';
import { pickupBarcodeKey } from '../domain/pickup-marks';
import { dailyScopeLoaded } from '../services/daily-window';
import { anyDbListenerViewIsStale } from '../services/listener-health';
import { ZTO_LIST_CLIENT_MAX_PAGES } from './zto-list-fetch';
import { classifyZtoListRows, ztoListCloseTargets, ztoListPositiveCount, ztoListTrashLabel } from './zto-list-model';
import { setZtoListSyncNote } from './zto-palm-pull';
import { ztoReturnedTargets } from './zto-returned';
import { ztoAutoCloseEnabled } from './zto-switches';
import type { ZtoListSyncResult } from '../core/state';

export const ZTO_PALM_UNVERIFIED_SHOWN = 5;

export function renderZtoListSyncPreview() {
    const result = ztoState.ztoListSyncResult;
    if (!result) {
        ztoState.ztoListPreview = { empty: 'ជ្រើសជួរកាលបរិច្ឆេទ រួចចុច «📥 ទាញបញ្ជី» ដើម្បីមើលកញ្ចប់ពី ZTO។', groups: [] };
        ztoState.touch();
        return;
    }
    const groups = classifyZtoListRows(result.rows, dataState.scanHistory, dataState.deletedItems, result.signedRows, result, dataState.dailyPickupData);
    const closeTargets = ztoListCloseTargets(groups.existing);
    const closeKeys = new Set(closeTargets.map((entry) => entry.key));
    for (const row of groups.existing) {
        row.closeInZoew = closeKeys.has(row.key);
    }
    const openReturned = new Set<string>();
    ztoReturnedTargets(result.returned, dataState.scanHistory, result.signed).forEach((target) => target.codes.forEach((code) => openReturned.add(pickupBarcodeKey(code))));
    const autoClose = ztoAutoCloseEnabled();
    const removeReturned = autoClose && result.signedState === 'ok';
    for (const row of groups.returned) {
        row.openInZoew = openReturned.has(row.key);
        row.removeInZoew = removeReturned && row.openInZoew;
        row.removeHeld = row.openInZoew && !removeReturned ? (autoClose ? 'signed' : 'switch') : '';
    }
    const misplacedCount = groups.returned.filter((row) => row.misplaced === true).length;
    const sentOutCount = groups.returned.filter((row) => row.sentOut === true).length;
    const removedLabels = ['ត្រឡប់', 'ខុសទីតាំង', 'បញ្ជូនចេញ'].filter((label) => groups.returned.some((row) => row.removeInZoew && ztoListTrashLabel(row) === label));
    const stale = anyDbListenerViewIsStale([...ZTO_SYNC_VIEW_KEYS, DB_LISTENER_KEY_DAILY_PICKUP]) || !dailyScopeLoaded('');
    const freshTitle = stale ? '🆕 ថ្មី ➜ ' + VIEW_NOT_MEASURABLE_TEXT : '🆕 ថ្មី (មិនទាន់មានក្នុង ZoeW)';
    const existingTitle = stale ? '✅ មានក្នុង ZoeW រួច ➜ ' + VIEW_NOT_MEASURABLE_TEXT : '✅ មានក្នុង ZoeW រួច';
    ztoState.ztoListPreview = {
        empty: null,
        groups: [
            ztoListGroupModel(freshTitle, groups.fresh, 'zto-list-fresh'),
            ztoListGroupModel(existingTitle, groups.existing, 'zto-list-existing'),
            ztoListGroupModel(misplacedCount || sentOutCount ? '↩️ មានក្នុងបញ្ជី តែស្កេនត្រឡប់ ឬបញ្ជូនចេញរួច (រំលង · មិនបញ្ចូល)'
                : '↩️ មានក្នុងបញ្ជី តែស្កេនត្រឡប់រួច (រំលង · មិនបញ្ចូល)', groups.returned, 'zto-list-returned'),
            ztoListGroupModel('♻️ ស្ទួនក្នុងបញ្ជី ZTO', groups.duplicate, 'zto-list-dup'),
            ztoListGroupModel('⏭️ រំលង (មិនបញ្ចូល)', groups.skipped, 'zto-list-skip')
        ]
    };
    ztoState.touch();
    const truncated = result.truncated
        ? ' · ⚠️ បញ្ជីវែងជាង ' + (result.pageLimit || ZTO_LIST_CLIENT_MAX_PAGES) + ' ទំព័រ ➜ សូមបំបែកជួរកាលបរិច្ឆេទ'
        : '';
    const bornClosed = groups.fresh.filter((row) => row.closedAtZto === true && !row.signedOnly).length;
    const signedOnly = groups.fresh.filter((row) => row.signedOnly).length;
    const pulled = Number(result.total) > result.rows.length ? ' (ZTO រាយ ' + result.total + ')' : '';
    setZtoListSyncNote('ZTO ' + result.rows.length + ' ជួរ' + pulled
        + ' · ' + result.from + ' ➜ ' + result.to + truncated
        + ztoListSignedNote(result, bornClosed, closeTargets.length, signedOnly, groups.returned.length, removeReturned ? openReturned.size : 0, misplacedCount, sentOutCount, removedLabels)
        + (stale ? ' · ' + VIEW_NOT_MEASURABLE_NOTICE : '')
        + ' · មើលជាមុន');
}

export function ztoListSignedNote(result: Partial<ZtoListSyncResult> | null | undefined, bornClosed: number, closeCount: number, signedOnly = 0, returnedCount = 0, removedCount = 0, misplacedCount = 0, sentOutCount = 0,
    removedLabels = ['ត្រឡប់']) {
    const parts: string[] = [];
    const other = Number(result && result.otherScans);
    if (isFinite(other) && other > 0 && !(result && result.palm)) parts.push('⏭️ ស្កេនផ្សេង ' + other + ' មិនរាប់');
    if (bornClosed > 0) parts.push('🔒 ZTO បិទរួច ' + bornClosed + ' ➜ «យករួច»');
    if (signedOnly > 0) parts.push('✍️ ចុះហត្ថលេខា (មកដល់មុន ' + (result && result.from) + ') ' + signedOnly + ' ➜ «យករួច»');
    if (closeCount > 0) parts.push('🔒 មានក្នុង ZoeW ZTO បិទរួច ' + closeCount + ' ➜ បិទពេល «បញ្ចូល»');
    const misplaced = Math.max(0, Math.min(returnedCount, misplacedCount));
    const sentOut = Math.max(0, Math.min(returnedCount - misplaced, sentOutCount));
    if (returnedCount - misplaced - sentOut > 0) parts.push('↩️ ស្កេនត្រឡប់រួច ' + (returnedCount - misplaced - sentOut) + ' ➜ រំលង មិនបញ្ចូល');
    if (misplaced > 0) parts.push('📍 ខុសទីតាំង (បញ្ជូនចេញរួច) ' + misplaced + ' ➜ រំលង មិនបញ្ចូល');
    if (sentOut > 0) parts.push('📤 បញ្ជូនចេញរួច ' + sentOut + ' ➜ រំលង មិនបញ្ចូល');
    if (removedCount > 0) parts.push('🗑️ ដកចេញពី ZoeW ' + removedCount + ' (ធុងសំរាម «' + (removedLabels.length ? removedLabels : ['ត្រឡប់']).join('»/«') + '» · ដកលុយ)');
    const returnedState = result && result.returnedState;
    if (returnedState === 'failed' || returnedState === 'partial') parts.push('⚠️ ពិនិត្យកញ្ចប់ត្រឡប់ទៅវិញមិនបានគ្រប់ ➜ សូមទាញម្តងទៀត');
    const sentState = result && result.sentState;
    if (sentState === 'failed' || sentState === 'partial') parts.push('⚠️ ពិនិត្យកញ្ចប់បញ្ជូនចេញ · ខុសទីតាំង មិនបានគ្រប់ ➜ សូមទាញម្តងទៀត');
    const unverified = result && Array.isArray(result.unverified) ? result.unverified : [];
    if (unverified.length) {
        parts.push('⚠️ ZTO មិនឆ្លើយ track ' + unverified.length + ' កញ្ចប់ ('
            + unverified.slice(0, ZTO_PALM_UNVERIFIED_SHOWN).join(', ') + (unverified.length > ZTO_PALM_UNVERIFIED_SHOWN ? ', …' : '')
            + ') ➜ មិនទាន់នៅក្នុងបញ្ជី — សូមទាញម្តងទៀត');
    }
    const failedPages = result && Array.isArray(result.failedPages) ? result.failedPages : [];
    if (failedPages.length) parts.push('⚠️ ទាញមិនបាន ' + failedPages.length + ' ទំព័រ (ZTO មិនឆ្លើយ) ➜ បញ្ជីមិនទាន់ពេញ — សូមទាញម្តងទៀត');
    if (result && result.palm && ztoListPositiveCount(result.candidates) > 0) {
        parts.push('⏱ ' + (ztoListPositiveCount(result.elapsedMs) / 1000).toFixed(1) + ' វិ');
    }
    const state = result && result.signedState;
    if (state === 'partial') parts.push('⚠️ បញ្ជីចុះហត្ថលេខា ZTO ទាញបានមិនគ្រប់ ➜ ខ្លះនៅបើក (បិទតាម ZTO ស្វ័យប្រវត្តិ ពិនិត្យបន្ត)');
    else if (state === 'failed') parts.push('⚠️ ទាញបញ្ជីចុះហត្ថលេខា ZTO មិនបាន ➜ កញ្ចប់ថ្មីបញ្ចូលជា «មិនទាន់យក» (បិទតាម ZTO ស្វ័យប្រវត្តិ ពិនិត្យបន្ត)');
    const mismatch = ztoListPositiveCount(result && result.signedMismatch);
    if (mismatch > 0) {
        const seen = ztoMismatchTexts(result && result.signedMismatchTexts);
        const expected = ztoExpectedTexts(result && result.signedDescExpected);
        const detail = seen.length
            ? ' — Function ទទួលពី ZTO ' + seen.map(ztoTextWithCodePoints).join(' / ') + (expected.length ? ' ≠ Server រំពឹង ' + expected.map(ztoTextWithCodePoints).join(' / ') : '')
            : '';
        parts.push('⚠️ ZTO ផ្ញើជួរ «ចុះហត្ថលេខា» ' + mismatch + ' ជួរ ដែលអត្ថបទប្រភេទស្កេនខុសពីការកំណត់ Server ➜ មិនរាប់ជាភស្តុតាងបិទ'
            + detail + ' (សូមប្រាប់អ្នកគ្រប់គ្រងប្រព័ន្ធឲ្យពិនិត្យ ZTO_LIST_SIGNED_SCAN_DESC)');
    }
    return parts.length ? ' · ' + parts.join(' · ') : '';
}
