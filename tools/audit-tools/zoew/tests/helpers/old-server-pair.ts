/**
 * Server Supabase មុន migration `zoe_paired_write` (A1072) បដិសេធ `cas` ពីរកន្លែង ➜ `runTransaction` ពិតបោះ `PAIR_REFUSED`
 * ហើយការកែស្ថិតិត្រឡប់ទៅធ្វើពីរជំហាន (ថ្ងៃ រួចខែ)។ mock ដែលសាកផ្លូវពីរជំហាននោះហៅ function នេះមុនគេ។
 */
export function pairRefusedByOldServer(update: unknown): Promise<never> | null {
    if (!(update as { txPartner?: { required?: boolean } }).txPartner?.required) return null;
    return Promise.reject(Object.assign(new Error('pair_refused'), { code: 'PAIR_REFUSED', txOutcome: 'not-applied', noRetry: true }));
}
