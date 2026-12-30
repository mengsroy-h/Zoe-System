import { elapsedSince } from './elapsed';

const RETRY_REST_MAX_MS = 5 * 60 * 1000;
const RETRY_REST_STEPS = 10;

export function createRetryPace(freeTries: number) {
    const rests = new Map<string, { triedAt: number; tries: number }>();
    return {
        resting(id: string) {
            const rest = rests.get(id);
            return !!rest && rest.tries > freeTries && elapsedSince(rest.triedAt) < Math.min(1000 * 2 ** (rest.tries - freeTries), RETRY_REST_MAX_MS);
        },
        tried(id: string) {
            rests.set(id, { triedAt: Date.now(), tries: Math.min((rests.get(id)?.tries ?? 0) + 1, freeTries + RETRY_REST_STEPS) });
        },
        keepOnly(ids: Iterable<string>) {
            const kept = new Set(ids);
            for (const id of [...rests.keys()]) if (!kept.has(id)) rests.delete(id);
        }
    };
}
