import { createSupabaseSdk } from './supabase-sdk';
import { createSupabaseTransport } from './supabase-transport';

export function createZoeSupabaseSdk(env: Parameters<typeof createSupabaseSdk>[1]) {
    return createSupabaseSdk((cfg: Parameters<typeof createSupabaseTransport>[0]) => createSupabaseTransport(cfg), { ...env, dbOptions: { deltaPull: true, ...env.dbOptions } });
}
