import { originLabel } from '../../../features/known-origin';
import { ZTO_LIST_PREVIEW_ROWS, ztoListSkipText, ztoListTrashLabel } from '../../../features/zto-list-model';
import type { ZtoListRow } from '../../../features/zto-list-model';
import type { ZtoListGroup } from './ZtoListSyncBody';

export function ztoListGroupModel(title: string, rows: ZtoListRow[], tone: string): ZtoListGroup {
    const shown = rows.slice(0, ZTO_LIST_PREVIEW_ROWS);
    return {
        title: title + ' (' + rows.length + ')',
        tone,
        more: Math.max(0, rows.length - shown.length),
        rows: shown.map((row) => {
            const money = [
                row.cod ? 'COD $' + row.cod.toFixed(2) : '',
                row.dod ? 'DOD $' + row.dod.toFixed(2) : ''
            ].filter(Boolean).join(' · ');
            const arrived = row.signedOnly ? 'មុនថ្ងៃ ' + row.arrivedBefore + ' (ក្រៅចន្លោះ)' : row.at;
            return {
                barcode: row.barcode || '—',
                primary: [row.phone || '—', money].filter(Boolean).join(' · '),
                origin: originLabel(row.from).full,
                notes: [
                    arrived ? '📥 មកដល់ ៖ ' + arrived : '',
                    row.signedAt ? '✍️ ZTO ចុះហត្ថលេខា (បិទ) ៖ ' + row.signedAt : '',
                    row.closedAtZto === true ? '🔒 ZTO បិទបញ្ជីរួច ➜ បញ្ចូលជា «យករួច»' : '',
                    row.closeInZoew === true ? '🔒 ZTO បិទបញ្ជីរួច ➜ បិទក្នុង ZoeW ពេលចុច «បញ្ចូល»' : '',
                    row.returnedAt ? (row.misplaced ? '📍 ខុសទីតាំង · ZTO ស្កេនបញ្ជូនចេញ ៖ '
                        : (row.sentOut ? '📤 ZTO ស្កេនបញ្ជូនចេញ ៖ ' : '↩️ ZTO ត្រឡប់ស្កេន ៖ ')) + row.returnedAt : '',
                    row.removeInZoew === true ? '🗑️ បើកក្នុង ZoeW ➜ ធុងសំរាម «' + ztoListTrashLabel(row) + '» (ដកលុយ និងចំនួនកញ្ចប់)' : '',
                    row.removeHeld === 'switch' ? '📌 បើកក្នុង ZoeW · «បិទតាម ZTO ស្វ័យប្រវត្តិ» បិទ ➜ មិនដក' : '',
                    row.removeHeld === 'signed' ? '📌 បើកក្នុង ZoeW · អានបញ្ជីចុះហត្ថលេខាមិនគ្រប់ ➜ មិនទាន់ដក (ទាញម្តងទៀត)' : '',
                    ztoListSkipText(row.skip) || ''].filter(Boolean)
            };
        })
    };
}
