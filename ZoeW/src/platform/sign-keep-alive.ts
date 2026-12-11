import { isNativeAndroid } from './native';

export const SIGN_KEEP_ALIVE_PLUGIN_NAME = 'ZoeSignKeepAlive';

type SignKeepAlivePlugin = { hold(options: { pending: boolean }): Promise<{ held?: boolean }> };

let signKeepAlivePlugin: SignKeepAlivePlugin | null = null;
let sent: boolean | null = null;
let chain: Promise<void> = Promise.resolve();

export function holdSignKeepAlive(pending: boolean): Promise<void> {
    if (!isNativeAndroid()) return Promise.resolve();
    const wanted = pending === true;
    if (sent === wanted) return chain;
    sent = wanted;
    chain = chain.then(async () => {
        try {
            if (!signKeepAlivePlugin) {
                const { registerPlugin } = await import('@capacitor/core');
                signKeepAlivePlugin = registerPlugin<SignKeepAlivePlugin>(SIGN_KEEP_ALIVE_PLUGIN_NAME);
            }
            await signKeepAlivePlugin.hold({ pending: wanted });
        } catch {
            if (sent === wanted) sent = null;
        }
    });
    return chain;
}
