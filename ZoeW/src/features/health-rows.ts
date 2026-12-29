export interface HealthRow { state: string; icon: string; cls: string; label: string; detail: string | null }

export function healthRow(state: string, label: string, detail: string): HealthRow {
    const known = !!HEALTH_ICONS[state as keyof typeof HEALTH_ICONS];
    return {
        state,
        icon: HEALTH_ICONS[state as keyof typeof HEALTH_ICONS] || HEALTH_ICONS.info,
        cls: 'health-row health-' + (known ? state : 'info'),
        label,
        detail
    };
}

export function healthPendingRow(): HealthRow {
    return { state: 'info', icon: '⏳', cls: 'health-row health-info', label: 'កំពុងពិនិត្យ…', detail: null };
}

export function healthWaitingRow(server = ''): HealthRow {
    return {
        state: 'info', icon: '⏳', cls: 'health-row health-info', label: server || 'ស្ថានភាពទើបប្តូរ',
        detail: (server ? 'ភ្ជាប់ហើយ តែមិនទាន់ផ្ទៀងផ្ទាត់ · ' : '')
            + 'App ពិនិត្យឡើងវិញដោយខ្លួនឯងក្នុង 30 វិនាទី — ចង់ដឹងភ្លាម ចុច «ពិនិត្យម្តងទៀត»'
    };
}

export const HEALTH_ICONS = { ok: '✅', warn: '⚠️', bad: '❌', info: 'ℹ️' };
