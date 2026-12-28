/**
 * ទម្រង់សកលដែល App ពឹងលើ តែមិនបានបង្កើតដោយខ្លួនឯង។
 * ពួកវាផ្ទុកដោយ `<script>` ដាច់ដោយឡែក (CSP-safe · cache បាន · ក្រៅបណ្តាញបាន)
 * ដូច្នេះវាមិនមែនជា npm dependency ទេ — មើល `docs/zoew/ARCHITECTURE.md` ផ្នែក ៤។
 */

interface ZoeErrorsApi {
    capture(error: unknown, context?: Record<string, unknown>): void;
    setUser?(user: unknown): void;
    redactDeep?(value: unknown): unknown;
    [key: string]: any;
}

interface ZoeLicenseApi {
    getStatus(...args: any[]): any;
    activate(...args: any[]): any;
    checkOnline(...args: any[]): any;
    syncServerTime(...args: any[]): any;
    [key: string]: any;
}

declare global {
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
        webkitAudioContext?: typeof AudioContext;
    }

    interface Navigator {
        connection?: any;
        mozConnection?: any;
        webkitConnection?: any;
        standalone?: boolean;
    }

    /** ចំនួនប្រាក់ និងត្រាពេលពី Server អាចជាលេខ អត្ថបទ ឬគ្មាន ➜ JavaScript បំប្លែងវាជាអត្ថបទដោយខ្លួនឯង (គ្មាន = NaN)។ */
    function parseFloat(value: number | string | null | undefined): number;

    const ZoeErrors: ZoeErrorsApi | undefined;
    const ZoeLicense: ZoeLicenseApi | undefined;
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

export {};

/** `retryAsync` ដូចគ្នាគ្រប់តួអក្សរក្នុង App ទាំងពីរ ➜ type របស់ `lease` នៅទីនេះ មិនមែនក្នុងកូដទេ។ */
declare module '../services/network' {
    export function retryAsync<T>(fn: () => Promise<T>, attempts: number, delayMs: number, lease: { current(): boolean } | null): Promise<T>;
}
