import { must } from '../core/check';
import { ztoExpectedTexts, ztoMismatchTexts, ztoTextWithCodePoints } from '../core/text';
import { safeLookupReason } from '../services/lookup-mode';

type UpstreamScan = { count?: unknown; avgMs?: unknown; lastMs?: unknown; timeouts?: unknown } | null | undefined;
type UpstreamSides<Side> = { palm?: Side; argus?: Side } | null;
type UpstreamScanSide = { fresh?: UpstreamScan; reused?: UpstreamScan; closes?: unknown; keepAliveSec?: unknown } | null | undefined;
type UpstreamTiming = { detail?: UpstreamScan; palm?: { detail?: UpstreamScan } | null; connections?: UpstreamSides<UpstreamScan>; scans?: UpstreamSides<UpstreamScanSide> } | null;
type HealthCookie = { source?: unknown; blobSyncAgeMs?: unknown; blobRenewAgeMs?: unknown; life?: unknown; renewals?: unknown } | null;
type SignedMismatch = { observed?: unknown; count?: unknown; ageMs?: unknown; texts?: unknown; expected?: unknown };

type HealthDiagnostics = {
    cookie?: HealthCookie;
    upstreamTiming?: UpstreamTiming;
    runtime?: { region?: unknown } | null;
    access?: { keyLabel?: unknown; identity?: unknown } | null;
    sessionRenewal?: { observed?: unknown; setCookie?: unknown } | null;
    list?: { signedMismatch?: SignedMismatch | null } | null;
} | null | undefined;

export function durationText(ms: unknown) {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '';
    const min = Math.floor(ms / 60000);
    if (min < 1) return 'មិនដល់ ១ នាទី';
    if (min < 60) return min + ' នាទី';
    const hours = Math.floor(min / 60);
    if (hours < 48) return hours + ' ម៉ោង';
    return Math.floor(hours / 24) + ' ថ្ងៃ';
}

export function ztoBlobAgeText(cookie: HealthCookie | undefined) {
    if (!cookie || cookie.source !== 'blob') return '';
    const synced = durationText(cookie.blobSyncAgeMs);
    const renewed = durationText(cookie.blobRenewAgeMs);
    if (!synced && !renewed) return ' · អាយុក្នុង Blob ៖ មិនទាន់ស្គាល់ (Sync ម្តងទៀតដើម្បីវាស់)';
    return (synced ? ' · Sync ចូល Blob ' + synced + 'មុន' : '') + (renewed ? ' · បន្តអាយុចុងក្រោយ ' + renewed + 'មុន' : '');
}

function lifeDurationText(ms: unknown) {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '';
    const min = Math.floor(ms / 60000);
    if (min < 60) return durationText(ms);
    const rest = min % 60;
    return Math.floor(min / 60) + ' ម៉ោង' + (rest ? ' ' + rest + ' នាទី' : '');
}

export function ztoCookieLifeText(body: HealthDiagnostics) {
    const life = body && body.cookie && Array.isArray(body.cookie.life) ? body.cookie.life : [];
    const parts = [];
    for (let i = 0; i < life.length && i < 8 && parts.length < 3; i++) {
        const entry = life[i];
        if (!entry || entry.ended !== true) continue;
        const alive = lifeDurationText(entry.aliveMs);
        const rejected = lifeDurationText(entry.rejectedAfterMs);
        if (!alive && !rejected) continue;
        const idle = lifeDurationText(entry.idleMs);
        parts.push((alive ? 'ប្រើបាន ' + alive : 'មិនដែលប្រើបាន') + (rejected ? ' ➜ បដិសេធនៅ ' + rejected : '')
            + (idle ? ' (ទំនេរ ' + idle + ' មុនបដិសេធ)' : ''));
    }
    return parts.length ? ' · អាយុ Cookie ក្រោយ Sync ៖ ' + parts.join(' / ') : '';
}

function upstreamMs(value: unknown) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function upstreamSeconds(ms: number) {
    return (ms / 1000).toFixed(2) + ' វិនាទី';
}

export function ztoUpstreamTimingText(body: HealthDiagnostics, palm: boolean) {
    const timing = body && typeof body.upstreamTiming === 'object' ? body.upstreamTiming : null;
    if (!timing) return '';
    const scan = palm ? (timing.palm && timing.palm.detail) : timing.detail;
    const count = scan && typeof scan.count === 'number' && Number.isFinite(scan.count) ? Math.max(0, Math.round(scan.count)) : 0;
    const avg = scan ? upstreamMs(scan.avgMs) : null;
    const last = scan ? upstreamMs(scan.lastMs) : null;
    if (!scan || !count || avg === null || last === null) return ' · ពេល ZTO ឆ្លើយ ៖ ស្កេនកញ្ចប់ ១ រួចពិនិត្យម្តងទៀតដើម្បីឃើញ';
    let text = ' · ZTO ឆ្លើយពេលស្កេន ៖ មធ្យម ' + upstreamSeconds(avg) + ' · ចុងក្រោយ ' + upstreamSeconds(last) + ' (' + count + ' ដង)';
    const timeouts = typeof scan.timeouts === 'number' && Number.isFinite(scan.timeouts) ? Math.round(scan.timeouts) : 0;
    if (timeouts > 0) text += ' · ហួសពេល ' + timeouts + ' ដង';
    const conn = timing.connections && typeof timing.connections === 'object'
        ? (palm ? timing.connections.palm : timing.connections.argus) : null;
    const connCount = conn && typeof conn.count === 'number' && Number.isFinite(conn.count) ? Math.max(0, Math.round(conn.count)) : 0;
    const connAvg = conn ? upstreamMs(conn.avgMs) : null;
    if (connCount > 0) text += ' · ភ្ជាប់ថ្មីទៅ ZTO ' + connCount + ' ដង' + (connAvg === null ? '' : ' (មធ្យម ' + upstreamSeconds(connAvg) + ')');
    return text + ztoScanConnectionText(timing.scans && typeof timing.scans === 'object' ? (palm ? timing.scans.palm : timing.scans.argus) : null)
        + ztoRuntimeText(must(body, 'body').runtime);
}

function upstreamCount(value: unknown) {
    return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

function ztoScanConnectionText(side: UpstreamScanSide) {
    if (!side || typeof side !== 'object') return '';
    let text = '';
    for (const [key, label] of [['fresh', 'ស្កេនលើការភ្ជាប់ថ្មី'], ['reused', 'ស្កេនលើការភ្ជាប់ដែលបើករួច']]) {
        const bucket = side[key as 'fresh' | 'reused'];
        const count = bucket ? upstreamCount(bucket.count) : 0;
        const avg = bucket ? upstreamMs(bucket.avgMs) : null;
        if (count && avg !== null) text += ' · ' + label + ' មធ្យម ' + upstreamSeconds(avg) + ' (' + count + ' ដង)';
    }
    if (!text) return '';
    if (upstreamCount(side.closes) > 0) return text + ' · ZTO បិទការភ្ជាប់ក្រោយឆ្លើយ';
    const keepAlive = upstreamCount(side.keepAliveSec);
    return text + (keepAlive > 0 ? ' · ZTO ទុកការភ្ជាប់ ' + keepAlive + ' វិនាទី' : ' · ZTO មិនប្រាប់រយៈទុកការភ្ជាប់');
}

function ztoRuntimeText(runtime: { region?: unknown } | null | undefined) {
    const region = runtime && typeof runtime.region === 'string' ? runtime.region : '';
    return /^[a-z]{2}(?:-[a-z]+)+-\d{1,2}$/.test(region) ? ' · Function នៅ ' + region : '';
}

export function ztoAccessText(body: HealthDiagnostics) {
    const access = body && body.access;
    if (!access || typeof access !== 'object') return '';
    const label = safeLookupReason(access.keyLabel);
    const mode = safeLookupReason(access.identity);
    return (label ? ' · សោហាង ' + label : '') + (mode && mode !== 'off' ? ' · ផ្ទៀងគណនី ' + mode : '');
}

export function ztoRenewalText(body: HealthDiagnostics) {
    const cookie = body && typeof body.cookie === 'object' ? body.cookie : null;
    const signal = body && typeof body.sessionRenewal === 'object' && body.sessionRenewal
        && !Array.isArray(body.sessionRenewal) ? body.sessionRenewal : null;
    const renewals = cookie && Number.isFinite(cookie.renewals)
        ? Math.max(0, Math.round(cookie.renewals)) : 0;
    if (renewals > 0) return ' · បន្តអាយុស្វ័យប្រវត្តិ ' + renewals + ' ដង';
    if (!signal || signal.observed !== true) return ' · ការបន្តអាយុមិនទាន់វាស់';
    return signal.setCookie === true
        ? ' · ZTO ផ្ញើ Cookie ថ្មី ➜ បន្តអាយុបាន'
        : ' · ZTO មិនផ្ញើ Cookie ថ្មី ➜ ត្រូវ Sync ដោយដៃពេលផុត';
}

export function ztoSignedMismatchText(body: HealthDiagnostics) {
    const signal = body && body.list && body.list.signedMismatch;
    const count = signal && signal.observed === true && Number.isFinite(signal.count) && signal.count > 0 ? signal.count : 0;
    if (!signal || !count) return '';
    const age = durationText(signal.ageMs);
    const seen = ztoMismatchTexts(signal.texts);
    const expected = ztoExpectedTexts(signal.expected);
    return ' · ⚠️ បញ្ជី «ចុះហត្ថលេខា» ៖ ZTO ផ្ញើ ' + count + ' កញ្ចប់ ដែលអត្ថបទប្រភេទស្កេនខុសពី ZTO_LIST_SIGNED_SCAN_DESC'
        + (age ? ' (ចុងក្រោយ ' + age + 'មុន)' : '')
        + (seen.length ? ' — Function ទទួល ' + seen.map(ztoTextWithCodePoints).join(' / ') + (expected.length ? ' ≠ Server រំពឹង ' + expected.map(ztoTextWithCodePoints).join(' / ') : '') : '')
        + ' ➜ មិនរាប់ជាភស្តុតាងបិទ — សូមកែអត្ថបទនោះនៅ Netlify';
}
