import { AUTO_LOOKUP_FAIL_COOLDOWN_MS, AUTO_LOOKUP_TRANSIENT_COOLDOWN_MS } from './auto-lookup';

export function lookupFailureCooldownMs(kind: string) {
    return kind === 'transient' ? AUTO_LOOKUP_TRANSIENT_COOLDOWN_MS : AUTO_LOOKUP_FAIL_COOLDOWN_MS;
}
