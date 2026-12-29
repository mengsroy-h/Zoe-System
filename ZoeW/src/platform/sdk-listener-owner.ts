import { quietFailure } from '../core/quiet';

type WindowListenerCall = (this: Window, type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => void;

export function createWithWindowListenerOwner<T>(factory: () => T) {
    const target = typeof window === 'undefined' ? null : window;
    const owned: { type: string; listener: EventListenerOrEventListenerObject; capture: boolean }[] = [];
    const add = target && target.addEventListener;
    const remove = target && target.removeEventListener;
    const release = () => {
        owned.splice(0).forEach(({ type, listener, capture }) => {
            try { (remove as WindowListenerCall).call(target as Window, type, listener, capture); } catch (e) { quietFailure('sdk-listener-owner', e); }
        });
    };
    if (!target || !add || !remove) return { value: factory(), release };
    const descriptor = Object.getOwnPropertyDescriptor(target, 'addEventListener');
    const tracked: WindowListenerCall = function (type, listener, options) {
        (add as WindowListenerCall).call(this, type, listener, options);
        if (this === target) owned.push({ type, listener, capture: typeof options === 'boolean' ? options : !!(options && options.capture) });
    };
    Object.defineProperty(target, 'addEventListener', { configurable: true, writable: true, value: tracked });
    try {
        return { value: factory(), release };
    } catch (e) {
        release();
        throw e;
    } finally {
        if (descriptor) Object.defineProperty(target, 'addEventListener', descriptor);
        else delete (target as { addEventListener?: unknown }).addEventListener;
    }
}
