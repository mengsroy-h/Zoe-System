/**
 * ទម្រង់សកលដែល App ពឹងលើ តែមិនបានបង្កើតដោយខ្លួនឯង។
 * ពួកវាផ្ទុកដោយ `<script>` ដាច់ដោយឡែក (CSP-safe · cache បាន · ក្រៅបណ្តាញបាន)
 * ដូច្នេះវាមិនមែនជា npm dependency ទេ — មើល `docs/zoew/ARCHITECTURE.md` ផ្នែក ៤។
 */

declare global {
    /** `parseFloat` បំប្លែង argument តាម `ToString` ៖ តម្លៃពី server (លេខ · អត្ថបទ · ទទេ) ចូលបានត្រង់ៗ។ */
    function parseFloat(value: string | number | null | undefined): number;

    /** `clearTimeout(null)` មិនធ្វើអ្វីទេ ➜ timer ដែល «មិនទាន់មាន» បញ្ជូនបានត្រង់ៗ។ */
    function clearTimeout(timer: ReturnType<typeof setTimeout> | null | undefined): void;

    interface ZoeErrorsApi {
        init(appName: string, release: string): Promise<unknown>;
        capture(error: unknown, context?: Record<string, unknown>): void;
        redactUrl?(value: string): string;
        redactEvent?(value: unknown): unknown;
    }

    interface ZoeLicensePayload {
        a?: string;
        id?: string;
        iat?: number;
        exp?: number;
    }

    /** ចម្លើយពិនិត្យ Key ៖ `valid: false` មាន `reason` ជានិច្ច · `unverified` = ពិនិត្យមិនបាន (មិនមែន Key ខុស)។ */
    interface ZoeLicenseVerdict {
        valid: boolean;
        reason?: string;
        unverified?: boolean;
        payload?: ZoeLicensePayload | null;
    }

    interface ZoeLicenseOnline {
        ok: boolean | null;
        reason?: string;
        protocol?: number;
        seat?: string;
        expiresAt?: number;
        releaseEpoch?: number;
        receipt?: unknown;
    }

    interface ZoeLicenseStatus {
        state: 'active' | 'required' | 'offline-grace-exceeded';
        reason?: string;
        exp?: number;
        daysLeft?: number;
        checkedOnline?: boolean;
    }

    interface ZoeSeatEnrollment {
        payload?: unknown;
        signature?: unknown;
        fingerprint: string;
    }

    interface ZoeServerTimeSample {
        source: string;
        generation: number;
        observation: number;
        epochMs: number;
        wallMs: number;
        monotonicMs: number;
        uncertaintyMs: number;
        estimateEpochMs?: number;
    }

    interface ZoeLicenseApi {
        getStatus(appCode: string): Promise<ZoeLicenseStatus>;
        activate(keyString: string, appCode: string, isOwnerCurrent?: () => boolean, requiredSeatProtocol?: number): Promise<ZoeLicenseVerdict>;
        verifyKeyString(keyString: string, appCode: string): Promise<ZoeLicenseVerdict>;
        checkOnline(appCode: string, keyId: string, options?: { priority?: boolean; claimSeat?: boolean }): Promise<ZoeLicenseOnline>;
        createSeatEnrollment(keyString: string, appCode: string): Promise<{ valid: boolean; reason?: string; enrollment?: ZoeSeatEnrollment | null }>;
        inspectSeatIdentity(keyString: string, appCode: string): Promise<{ valid: boolean; reason?: string; repairToken?: unknown; keyId?: unknown }>;
        repairSeatIdentity(token: unknown, isCurrent: () => boolean): Promise<{ valid: boolean; reason?: string }>;
        activationKeyString(appCode: string): string;
        announcementsUrl(appCode: string, limit?: number): string;
        getDeviceId(): string | null;
        setDeviceMeta(meta: { model?: string; platform?: string; serial?: string }): unknown;
        syncServerTime(options?: { priority?: boolean }): Promise<boolean>;
        setServerTimeSample(sample: unknown): boolean;
        setServerTimeOffset(offsetMs: number): void;
        getServerTimeOffset(): number | null;
        getServerNow(): number;
        getServerTimeGeneration(): number;
        getServerTimeSample(): ZoeServerTimeSample | null;
        getTrustedServerNow(): number | null;
    }

    /** `CloseWatcher` របស់ Chrome Android ៖ ការចុច Back បិទតែស្រទាប់មួយ។ */
    interface BackWatcher {
        onclose: (() => void) | null;
        destroy(): void;
    }

    interface Window {
        ZoeErrors?: ZoeErrorsApi;
        ZoeLicense?: ZoeLicenseApi;
        firebaseSDK?: import('../services/backend-types').BackendSdk;
        firebaseSDKFailed?: boolean;
        loadFirebaseSDK?: () => void;
        XLSX?: any;
        ZXingWASM?: any;
        Sentry?: any;
        BarcodeDetector?: any;
        visualViewport?: VisualViewport | null;
        standalone?: boolean;
        CloseWatcher?: new () => BackWatcher;
        webkitAudioContext?: typeof AudioContext;
    }

    interface Navigator {
        connection?: any;
        mozConnection?: any;
        webkitConnection?: any;
        standalone?: boolean;
        CloseWatcher?: new () => BackWatcher;
    }

    /** ចំនួនប្រាក់ និងត្រាពេលពី Server អាចជាលេខ អត្ថបទ ឬគ្មាន ➜ JavaScript បំប្លែងវាជាអត្ថបទដោយខ្លួនឯង (គ្មាន = NaN)។ */
    function parseFloat(value: number | string | null | undefined): number;
    function parseInt(value: number | string | null | undefined, radix?: number): number;

    /** `Number.isFinite`/`isInteger`/`isSafeInteger` ឆ្លើយ true តែលើលេខ ➜ ក្រោយពិនិត្យ TypeScript ដឹងថាតម្លៃជាលេខ។ */
    interface NumberConstructor {
        isFinite(value: number): boolean;
        isFinite(value: unknown): value is number;
        isInteger(value: number): boolean;
        isInteger(value: unknown): value is number;
        isSafeInteger(value: number): boolean;
        isSafeInteger(value: unknown): value is number;
    }

    /** ⛔ ឈ្មោះទទេ (មិនមែន `window.X`) ៖ script មិនទាន់ផ្ទុក ➜ ReferenceError មិនមែន undefined ➜ ពិនិត្យ `window.ZoeErrors` · `window.ZoeLicense` មុនហៅជានិច្ច។ */
    const ZoeErrors: ZoeErrorsApi;
    const ZoeLicense: ZoeLicenseApi;
    const XLSX: any;
    const ZXingWASM: any;
    const Sentry: any;
    const BarcodeDetector: any;

    /** ចាក់ដោយ Vite `define` ➜ ដេរីវេពី `src/core/version.ts` ពិត។ */
    const __APP_VERSION__: string;
    const __CACHE_VERSION__: string;
    const __FCM_CONFIGURED__: boolean;
    const __ZTO_PALM_EDGE_ORIGIN__: string;
}

declare module 'react' {
    /** អថេរ CSS (`--ឈ្មោះ`) ក្នុង `style` របស់ React។ */
    interface CSSProperties {
        [name: `--${string}`]: string | number | undefined;
    }
}

export {};
