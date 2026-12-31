import { lookupApiIsPalm, safeLookupReason } from '../services/lookup-mode';
import { ZTO_BRANCH_UNSET_TEXT, palmSessionLostText, ztoBranchUnsetReason } from './zto-palm-session';
import type { LookupConfig } from '../services/lookup-types';
import type { LookupFailure } from '../services/network';

export type LookupError = (LookupFailure & { lookupReason: string }) | null;
export type LookupFailureStanding = { identityRetry: boolean; palmRenewing: boolean; palmHeld: boolean };

export function ztoOtherBranchText(data: { code?: string; reason?: string }) {
    const reason = safeLookupReason(data.reason);
    if (!reason || reason === 'branch:other') return '⚠️ កញ្ចប់នេះជារបស់សាខាផ្សេង — ZTO មិនបង្ហាញព័ត៌មានអតិថិជនទេ';
    if (reason === 'branch:palm-other-branch') return '🏢 Login ZTO លើទូរស័ព្ទនេះជាសាខាផ្សេងពីគណនី ZoeW — សូម Login ZTO របស់សាខានេះក្នុង «API ស្វែងរកអតិថិជន»';
    if (ztoBranchUnsetReason(data)) return '⚙️ ' + ZTO_BRANCH_UNSET_TEXT + ' (' + reason + ')';
    return '⚙️ ផ្ទៀងសាខាកញ្ចប់នេះមិនបាន (Config សាខា ZTO នៅ Netlify) — ជាប់ត្រង់ ' + reason;
}

function sessionLostText(cfg: LookupConfig, reason: string) {
    return lookupApiIsPalm(cfg)
        ? '🔒 ' + palmSessionLostText(cfg, reason) + ' — សូម Login ZTO ម្តងទៀតក្នុងការកំណត់ API ស្វែងរក'
        : '🔒 ZTO បដិសេធ Cookie — សូមចូល Argus ហើយរត់ ZTO Cookie Sync លើ Windows ដើម្បីផ្ទៀងផ្ទាត់ និង Sync ម្ដងទៀត';
}

function lookupCodeText(cfg: LookupConfig, source: string, e: NonNullable<LookupError>, identityRetry: boolean) {
    const stuckAt = e.lookupReason ? ' — ជាប់ត្រង់ ' + e.lookupReason : '';
    switch (e.lookupCode) {
        case 'ZTO_AUTH_EXPIRED': return sessionLostText(cfg, e.lookupReason);
        case 'ZTO_IDENTITY_REQUIRED':
            if (!identityRetry) return '🔒 ZTO ត្រូវការគណនីដែលកំពុងចូល — សូមចាកចេញ ហើយចូលគណនីម្តងទៀត';
            return '⚠️ ផ្ទៀងផ្ទាត់គណនីជាមួយ Server មិនបាន — សូមស្កេនម្ដងទៀត';
        case 'ZTO_IDENTITY_UNAVAILABLE': return '⚠️ ផ្ទៀងផ្ទាត់គណនីជាមួយ Server មិនបាន — សូមស្កេនម្ដងទៀត';
        case 'ZTO_AUTH_NOT_CONFIGURED': return '🔒 Netlify មិនទាន់មាន Cookie ឬ Token សម្រាប់ ZTO';
        case 'ZTO_CONFIG_INVALID':
        case 'ZTO_PROXY_NOT_CONFIGURED':
        case 'ZTO_PALM_NOT_CONFIGURED': return '⚙️ Config ZTO នៅ Netlify មិនត្រឹមត្រូវ' + stuckAt;
        case 'ZTO_RATE_LIMITED': return '🚦 ZTO កំណត់ល្បឿន — សូមរង់ចាំបន្តិច ហើយស្កេនម្ដងទៀត';
        case 'ZTO_TIMEOUT': return '⏱️ ZTO ឆ្លើយតបយឺតពេក — សូមស្កេនម្ដងទៀត';
        case 'LOOKUP_BAD_BODY': return '⚠️ ' + source + ' ឆ្លើយមកខូច (មិនពេញលេញ) — សូមស្កេនម្ដងទៀត';
        case 'ZTO_UPSTREAM_REJECTED': return lookupApiIsPalm(cfg) ? '⚠️ ZTO បដិសេធសំណើ' + stuckAt + ' — សូមស្កេនម្ដងទៀត ឬ Login ZTO ម្តងទៀត' : '';
        case 'ZTO_UPSTREAM_UNAVAILABLE': return '📡 ZTO ឆ្លើយមិនចេញ — សូមស្កេនម្ដងទៀត';
        default: return '';
    }
}

export function lookupFailureText(cfg: LookupConfig, source: string, e: LookupError, standing: LookupFailureStanding) {
    if (e && e.message === 'Auto lookup timed out') return '⏱️ ' + source + ' ឆ្លើយតបយឺតពេក — សូមស្កេនម្ដងទៀត';
    if (standing.palmHeld) return '⚙️ ' + ZTO_BRANCH_UNSET_TEXT + ' — Login ZTO នៅរក្សាទុក ហើយដំណើរការវិញដោយខ្លួនឯង';
    if (standing.palmRenewing) return '🔄 Session ZTO ផុតកំណត់ — កំពុង Login ZTO ឡើងវិញ ➜ សូមស្កេនម្ដងទៀតបន្តិចទៀត';
    const text = e && lookupCodeText(cfg, source, e, standing.identityRetry);
    if (text) return text;
    if (e && /^HTTP (401|403)$/.test(e.message || '')) return '🔒 ' + source + ' Secret មិនត្រឹមត្រូវ ឬផុតកំណត់';
    return '⚠️ មិនអាចភ្ជាប់ ' + source + ' បាន — សូមស្កេនម្ដងទៀត';
}
