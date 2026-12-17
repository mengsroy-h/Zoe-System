import realProcess from 'node:process';
import { Buffer } from 'node:buffer';
import { setImmediate, clearImmediate } from 'node:timers';
import palmStore from './zto-palm-store.cjs';

const raw = (name) => realProcess.env[name];
const read = (name) => (name === 'AWS_REGION' ? raw('AWS_REGION') || raw('SB_REGION') : raw(name));
const env = new Proxy(Object.create(null), {
    get(_target, name) {
        if (typeof name !== 'string') return undefined;
        if (name === 'SUPABASE_PUBLISHABLE_KEY') return palmStore.edgePublishableKey(read) || undefined;
        return read(name);
    },
    has(_target, name) {
        return typeof name === 'string' && (name === 'SUPABASE_PUBLISHABLE_KEY' ? !!palmStore.edgePublishableKey(read) : read(name) !== undefined);
    },
    set() { return false; },
    deleteProperty() { return false; }
});
const process = new Proxy(realProcess, {
    get(target, name) { return name === 'env' ? env : Reflect.get(target, name); }
});

export { process, Buffer, setImmediate, clearImmediate };
