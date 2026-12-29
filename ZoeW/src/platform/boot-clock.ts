import { isNativeAndroid } from './native';
import { failureOf } from '../core/check';

export const BOOT_CLOCK_PLUGIN_NAME = 'ZoeBootClock';

type BootClockPlugin = { read(): Promise<{ sleptMs: number }> };

let bootClockPlugin: BootClockPlugin | null = null;
let bootClockMissing = false;

export async function readNativeSleptMs(): Promise<number | null> {
    if (!isNativeAndroid() || bootClockMissing) return null;
    try {
        if (!bootClockPlugin) {
            const { registerPlugin } = await import('@capacitor/core');
            bootClockPlugin = registerPlugin<BootClockPlugin>(BOOT_CLOCK_PLUGIN_NAME);
        }
        const sleptMs = (await bootClockPlugin.read())?.sleptMs;
        return typeof sleptMs === 'number' && Number.isFinite(sleptMs) && sleptMs >= 0 ? sleptMs : null;
    } catch (e) {
        if (failureOf(e).code === 'UNIMPLEMENTED') bootClockMissing = true;
        return null;
    }
}
