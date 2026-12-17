const EDGE_ORIGIN_RE = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.supabase\.co$/;

export function ztoPalmEdgeOriginFromEnv(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    const value = raw.trim().replace(/\/+$/, '').toLowerCase();
    return EDGE_ORIGIN_RE.test(value) ? value : '';
}
