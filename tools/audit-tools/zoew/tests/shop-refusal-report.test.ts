// A775 ៖ ហាង Supabase ផុតកំណត់ ឬបិទ ➜ ការបដិសេធ `zoe_pull` តែមួយកាត់ listener ទាំង ៧ ➜ Sentry ទទួល ៧ ព្រឹត្តិការណ៍រាល់ពេលបើក App
// (production 2026-12-18 ៖ 07:44 និង 08:11 UTC)។ ឥឡូវ ការបដិសេធមួយ = ព្រឹត្តិការណ៍មួយ ហើយមកវិញក្រោយ listener រស់។
import { beforeEach, expect, it, vi } from 'vitest';
import { createSupabaseDatabase, SbRpcError } from '../../../../ZoeW/src/services/supabase-rtdb';
import { DB_LISTENER_KEYS } from '../../../../ZoeW/src/core/text';
import { handleDbListenerError, noteDbListenerAlive, resetDbListenerHealthState } from '../../../../ZoeW/src/services/db-listeners';

const capture = vi.fn();
beforeEach(() => { capture.mockClear(); resetDbListenerHealthState(); vi.stubGlobal('ZoeErrors', { capture }); vi.spyOn(console, 'error').mockImplementation(() => {}); });

async function refuse(keys: readonly string[]) {
    let refused = 0;
    const transport = { rpc: async () => { refused++; throw new SbRpcError('permission_denied', '42501', 403, ''); }, ping: async () => true, subscribe: () => () => {} };
    const db: any = createSupabaseDatabase(transport as any, { onListenerError: () => {}, onSynced: () => {}, onForbidden: () => {}, onTxOutcomeUnknown: () => {} } as any, { pollFallbackMs: 600000 } as any);
    const failed: string[] = [];
    keys.forEach((key) => db.onValue(db.ref('root_' + key), () => {}, (err: any) => { failed.push(key); handleDbListenerError(err, key); }));
    db.setAuthed(true, 'scope-a');
    await vi.waitFor(() => expect(failed.length).toBe(keys.length));
    db.close();
    return refused;
}

it('ការបដិសេធហាងមួយ ➜ listener ទាំងអស់ដឹង តែ Sentry ទទួលម្តង · រស់វិញ ហើយបដិសេធម្តងទៀត ➜ ម្តងទៀត', async () => {
    expect(DB_LISTENER_KEYS.length).toBe(7);
    expect(await refuse(DB_LISTENER_KEYS)).toBe(1);
    expect(capture).toHaveBeenCalledTimes(1);
    await refuse(DB_LISTENER_KEYS);
    expect(capture).toHaveBeenCalledTimes(1);
    noteDbListenerAlive(DB_LISTENER_KEYS[0]);
    await refuse(DB_LISTENER_KEYS);
    expect(capture).toHaveBeenCalledTimes(2);
});

it('ទិសផ្ទុយ ៖ listener Firebase ដាច់ម្នាក់ៗដោយឡែក ➜ នៅរាយការណ៍តាម path', () => {
    DB_LISTENER_KEYS.forEach((key) => handleDbListenerError(new Error('permission_denied at /' + key), key));
    expect(capture).toHaveBeenCalledTimes(7);
});
