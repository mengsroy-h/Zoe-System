const EDGE_ORIGIN_RE = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export function ztoPalmEdgeOriginFromEnv(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    const value = raw.trim().replace(/\/+$/, '').toLowerCase();
    return EDGE_ORIGIN_RE.test(value) ? value : '';
}

export function ztoPalmEdgeOriginForBuild(env: Record<string, string | undefined>): string {
    const origin = ztoPalmEdgeOriginFromEnv(env.SUPABASE_URL);
    if (!origin && env.NETLIFY === 'true') {
        throw new Error('SUPABASE_URL ខ្វះ ឬមិនមែន https://<project>.supabase.co ➜ ដាក់ក្នុង Netlify env (Builds) ហើយ deploy ម្តងទៀត');
    }
    return origin;
}
