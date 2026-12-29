import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { LazyScreen } from '../lazy-screen';

export function LazyWindow<Parts>({ screen, show }: { screen: LazyScreen<Parts>; show: (parts: Parts) => ReactNode }) {
    const parts = useSyncExternalStore(screen.subscribe, screen.ready, screen.ready);
    return parts ? show(parts) : null;
}
