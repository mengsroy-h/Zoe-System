import { flushSync } from 'react-dom';
import { showToast } from '../ui/toast';

export const LAZY_SCREEN_FAILED_TEXT = '⚠️ ផ្ទុកផ្ទាំងនេះមិនបាន — សូមពិនិត្យអ៊ីនធឺណិត រួចបិទ App ហើយបើកឡើងវិញ។';

export interface LazyScreen<Parts> {
    ready: () => Parts | null;
    load: () => Promise<Parts>;
    give: (parts: Parts) => void;
    run: (work: (parts: Parts) => void) => void;
    subscribe: (listener: () => void) => () => void;
}

export function lazyScreen<Parts>(name: string, fetchParts: () => Promise<Parts>): LazyScreen<Parts> {
    const listeners = new Set<() => void>();
    let loaded: Parts | null = null;
    let loading: Promise<Parts> | null = null;
    const give = (parts: Parts) => {
        if (loaded) return;
        loaded = parts;
        if (listeners.size) flushSync(() => listeners.forEach((listener) => listener()));
    };
    const load = (): Promise<Parts> => {
        if (loaded) return Promise.resolve(loaded);
        loading ??= fetchParts().then((parts) => {
            give(parts);
            return parts;
        }).finally(() => { loading = null; });
        return loading;
    };
    return {
        ready: () => loaded,
        load,
        give,
        run(work) {
            if (loaded) {
                work(loaded);
                return;
            }
            load().then(work, (error) => {
                showToast(LAZY_SCREEN_FAILED_TEXT);
                if (window.ZoeErrors) window.ZoeErrors.capture(error, { zone: 'boot', context: 'lazy screen', screen: name });
            });
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        }
    };
}
