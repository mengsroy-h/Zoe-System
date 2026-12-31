import { uiState } from '../core/state';
import { isNativeAndroid } from '../platform/native';
import { withTimeout } from '../services/network';
import { quietFailure } from '../core/quiet';
type WebDeviceHints = { model?: unknown; platform?: unknown; platformVersion?: unknown } | null | undefined;
type BrowserNavigator = Navigator & { userAgentData?: { platform?: unknown; getHighEntropyValues?: (names: string[]) => Promise<WebDeviceHints> } };
interface DevicePlugin {
    notifications(options: { channel: string }): Promise<{ shown?: unknown } | null | undefined>;
    info(): Promise<{ release?: unknown; androidId?: unknown; manufacturer?: unknown; model?: unknown } | null | undefined>;
}

export const DEVICE_PLUGIN_NAME = 'ZoeDevice';
export const DEVICE_INFO_TIMEOUT_MS = 4000;

export type DeviceInfo = {
    state: 'idle' | 'checking' | 'ready';
    model: string;
    platform: string;
    serial: string;
    serialKind: 'android-id' | 'app-id' | '';
};

const ANDROID_ID_RE = /^[0-9a-fA-F]{8,32}$/;
const APP_SERIAL_SALT = 'zoew-device-serial:';
const APP_SERIAL_BYTES = 8;
const REDUCED_UA_MODEL = 'K';
const IOS_FROZEN_MAJOR = 18;
const IOS_FROZEN_MINOR = 6;
const IOS_UNFROZEN_MAJOR = 26;
const SAFARI_26_FEATURES = ['anchor-name: --zoe', 'animation-timeline: scroll()'];

const CLOSER_SALT = 'zoew-closer:';
const CLOSER_BYTES = 4;

let devicePending: Promise<DeviceInfo> | null = null;
let devicePlugin: Promise<{ ZD: DevicePlugin }> | null = null;
let closerKey = '';

function cleanDeviceText(value: unknown, max: number): string {
    if (typeof value !== 'string') return '';
    const text = value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim();
    return text.length > max ? text.slice(0, max).trim() : text;
}

function titleCase(word: string): string {
    return word ? word.charAt(0).toUpperCase() + word.slice(1) : '';
}

export function nativeModelName(manufacturer: unknown, model: unknown): string {
    const maker = cleanDeviceText(manufacturer, 40);
    const name = cleanDeviceText(model, 80);
    if (!maker) return name;
    if (!name) return titleCase(maker);
    if (name.toLowerCase().indexOf(maker.toLowerCase()) === 0) return name;
    return cleanDeviceText(titleCase(maker) + ' ' + name, 80);
}

export function webKitAtLeast26(): boolean {
    try {
        const css = window.CSS;
        if (!css || typeof css.supports !== 'function') return false;
        return SAFARI_26_FEATURES.some((q) => (css as typeof CSS).supports(q) === true);
    } catch (e) {
        return false;
    }
}

function applePlatform(ua: string, major: string, minor: string, engine26: boolean): string {
    const safari = /\bVersion\/(\d{1,3})(?:\.(\d{1,3}))?(?:\.\d{1,3})?(?![\d.])/.exec(ua);
    if (safari && Number(safari[1]) >= IOS_UNFROZEN_MAJOR) return 'iOS ' + safari[1] + (safari[2] ? '.' + safari[2] : '');
    const frozen = Number(major) === IOS_FROZEN_MAJOR && Number(minor) >= IOS_FROZEN_MINOR;
    if (frozen && !safari && engine26) return 'iOS ' + IOS_UNFROZEN_MAJOR + '+';
    return 'iOS ' + major + '.' + minor;
}

export function deviceFromUserAgent(ua: unknown, engine26 = false): { model: string; platform: string } {
    const s = typeof ua === 'string' ? ua : '';
    const apple = /\b(iPhone|iPad|iPod)\b[^)]*?OS (\d+)[_.](\d+)/.exec(s);
    if (apple) {
        const [, model = '', major = '', minor = ''] = apple;
        return { model, platform: applePlatform(s, major, minor, engine26 === true) };
    }
    const android = /Android (\d+(?:\.\d+)?)(?:;\s*([^;)]+))?/.exec(s);
    if (android) {
        const name = cleanDeviceText((android[2] || '').replace(/\s*Build\/.*$/, ''), 80);
        return { model: name && name !== REDUCED_UA_MODEL ? name : '', platform: 'Android ' + android[1] };
    }
    if (/Windows NT/.test(s)) return { model: '', platform: 'Windows' };
    if (/CrOS/.test(s)) return { model: '', platform: 'ChromeOS' };
    if (/Mac OS X|Macintosh/.test(s)) return { model: '', platform: 'macOS' };
    if (/Linux/.test(s)) return { model: '', platform: 'Linux' };
    return { model: '', platform: '' };
}

async function webDeviceInfo(): Promise<{ model: string; platform: string }> {
    const nav: BrowserNavigator = window.navigator;
    const fromUa = deviceFromUserAgent(nav && nav.userAgent, webKitAtLeast26());
    let model = fromUa.model;
    let platform = fromUa.platform;
    const uad = nav && nav.userAgentData;
    if (uad && typeof uad.getHighEntropyValues === 'function') {
        try {
            const hints = await withTimeout(Promise.resolve().then(() => (uad as Required<typeof uad>).getHighEntropyValues(['model', 'platformVersion'])),
                DEVICE_INFO_TIMEOUT_MS, 'Device hints timed out');
            const hintModel = cleanDeviceText(hints && hints.model, 80);
            const hintPlatform = cleanDeviceText((hints && hints.platform) || uad.platform, 40);
            const [major = ''] = cleanDeviceText(hints && hints.platformVersion, 20).split('.');
            if (hintModel) model = hintModel;
            if (hintPlatform === 'Android' && /^\d+$/.test(major)) platform = 'Android ' + major;
            else if (hintPlatform && !platform) platform = hintPlatform;
        } catch (e) { quietFailure('device-info', e); }
    }
    return { model: model, platform: platform };
}

function loadDevicePlugin(): Promise<{ ZD: DevicePlugin }> {
    if (!devicePlugin) {
        devicePlugin = import('@capacitor/core').then((core) => ({ ZD: core.registerPlugin<DevicePlugin>(DEVICE_PLUGIN_NAME) }));
        devicePlugin.catch(() => { devicePlugin = null; });
    }
    return devicePlugin;
}

export async function phoneShowsNotifications(channel: string): Promise<boolean> {
    try {
        const answer = await withTimeout(loadDevicePlugin().then(({ ZD }) => ZD.notifications({ channel: channel })),
            DEVICE_INFO_TIMEOUT_MS, 'Phone notification setting timed out');
        return !answer || answer.shown !== false;
    } catch (e) {
        return true;
    }
}

async function nativeDeviceInfo(): Promise<{ model: string; platform: string; serial: string }> {
    const { ZD } = await loadDevicePlugin();
    const info = await ZD.info();
    const release = cleanDeviceText(info && info.release, 20);
    const androidId = cleanDeviceText(info && info.androidId, 32);
    return {
        model: nativeModelName(info && info.manufacturer, info && info.model),
        platform: release ? 'Android ' + release : 'Android',
        serial: ANDROID_ID_RE.test(androidId) ? androidId.toLowerCase() : ''
    };
}

function licenseDeviceId(): string {
    try {
        const lic = window.ZoeLicense;
        if (!lic || typeof lic.getDeviceId !== 'function') return '';
        return cleanDeviceText(lic.getDeviceId(), 64);
    } catch (e) {
        return '';
    }
}

export async function appSerialOf(appId: string): Promise<string> {
    if (!appId) return '';
    try {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(APP_SERIAL_SALT + appId));
        return Array.from(new Uint8Array(digest).slice(0, APP_SERIAL_BYTES)).map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch (e) {
        return '';
    }
}

export async function closerKeyOf(serial: string): Promise<string> {
    if (!serial) return '';
    try {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(CLOSER_SALT + serial));
        return Array.from(new Uint8Array(digest).slice(0, CLOSER_BYTES)).map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch (e) {
        return '';
    }
}

export function deviceCloserKey(): string {
    return closerKey;
}

function shareWithLicense(info: DeviceInfo): boolean {
    try {
        const lic = window.ZoeLicense;
        if (!lic || typeof lic.setDeviceMeta !== 'function') return false;
        lic.setDeviceMeta({ model: info.model, platform: info.platform, serial: info.serial });
        return true;
    } catch (e) {
        return false;
    }
}

export function loadDeviceInfo(): Promise<DeviceInfo> {
    if (devicePending) return devicePending;
    if (uiState.deviceInfo.state !== 'ready') uiState.deviceInfo = { ...uiState.deviceInfo, state: 'checking' };
    const run = (async (): Promise<DeviceInfo> => {
        let model = '';
        let platform = '';
        let serial = '';
        let serialKind: DeviceInfo['serialKind'] = '';
        if (isNativeAndroid()) {
            try {
                const native = await withTimeout(nativeDeviceInfo(), DEVICE_INFO_TIMEOUT_MS, 'Device info timed out');
                model = native.model;
                platform = native.platform;
                if (native.serial) { serial = native.serial; serialKind = 'android-id'; }
            } catch (e) { quietFailure('device-info', e); }
        }
        if (!model && !platform) {
            const web = await webDeviceInfo();
            model = web.model;
            platform = web.platform;
        }
        const appId = serial ? '' : licenseDeviceId();
        if (appId) {
            serial = await withTimeout(appSerialOf(appId), DEVICE_INFO_TIMEOUT_MS, 'Device serial timed out').catch(() => '');
            if (serial) serialKind = 'app-id';
        }
        const closer = serial ? await withTimeout(closerKeyOf(serial), DEVICE_INFO_TIMEOUT_MS, 'Device closer timed out').catch(() => '') : '';
        if (closer) closerKey = closer;
        const info: DeviceInfo = { state: 'ready', model: model, platform: platform, serial: serial, serialKind: serialKind };
        uiState.deviceInfo = info;
        const licenseLoaded = shareWithLicense(info) || !!window.ZoeLicense;
        if (!licenseLoaded || !serial) devicePending = null;
        return info;
    })();
    devicePending = run;
    return run;
}
