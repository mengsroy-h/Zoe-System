import { createStore, registerStore } from './store';
import type { PhoneViewEntry } from '../ui/view-types';

export type ScanRemoveTextId = 'scanRemoveBarcodeText' | 'scanRemovePhoneText' | 'scanRemoveLockerText'
    | 'scanRemoveStateText' | 'scanRemoveCodText' | 'scanRemoveDodText';

export type EntryMode = 'parcel' | 'locker' | 'remove' | 'phone';

export type DataSummaryId = 'grandTotalCount' | 'todayTotalCount' | 'todayClosedCount' | 'todayPackagesPickedUpCount'
    | 'summaryCodDollar' | 'summaryCodRiel' | 'summaryDodDollar' | 'summaryDodRiel' | 'summaryTotalDollar' | 'summaryTotalRiel';

export interface ConfigLinkSummary {
    backend: 'firebase' | 'supabase' | 'lookup';
    lookupHost?: string;
    busy?: boolean;
    codeError?: string;
    host: string;
    invite: boolean;
    official: boolean;
    payload?: unknown;
}

export interface ViewState {
    appVersionLabel: string;

    connectionStatus: 'online' | 'connecting' | 'offline' | null;
    connectionText: string;
    connectionPhase: import('../services/connection-flow').ConnectionPhase;

    bootSplashPhase: 'shown' | 'out' | 'gone';
    bootRevealing: boolean;
    perfLite: boolean;
    documentTitle: string | null;

    loginBusy: boolean;
    backendKind: 'firebase' | 'supabase';
    configBackend: 'firebase' | 'supabase';
    configManual: boolean;
    configPendingLink: ConfigLinkSummary | null;
    loginMode: 'login' | 'register' | 'reset';

    appLockOpen: boolean;
    appLockForgetAsked: boolean;
    appLockMessage: string;
    appLockToggleText: string;
    appLockToggleOn: boolean;
    appLockBiometricVisible: boolean;
    changePinVisible: boolean;
    changePinError: string;
    changePinBusy: boolean;

    biometricToggleText: string;
    scanEvidenceRetained: number;
    priceOperationsStuck: number;
    biometricToggleOn: boolean;
    biometricUnsupported: boolean;
    pinBiometricVisible: boolean;
    pinBiometricBusy: boolean;

    drawerGroupsOpen: string[];
    drawerGroupsHidden: string[];
    ztoAutoCloseText: string;
    ztoAutoCloseOn: boolean;
    ztoAutoCloseVisible: boolean;
    ztoListSyncText: string;
    ztoListSyncOn: boolean;
    ztoListSyncDrawerVisible: boolean;
    ztoListSyncBtnVisible: boolean;

    selectedFilterTitle: string;
    historyCountText: string;
    ztoSyncModalNote: string;
    ztoListSyncNote: string;
    ztoListSyncSite: string;
    dataSummary: Record<DataSummaryId, string>;

    cameraView: 'initial' | 'live' | 'closed';
    cameraZoomDisplay: '' | 'none' | 'flex';
    cameraTorchDisplay: '' | 'none' | 'flex';
    cameraOverlayDisplay: '' | 'none' | 'flex';
    cameraZoomRange: { min: number; max: number; step: number } | null;
    cameraWebkitInline: boolean;

    entryModeShown: EntryMode;
    removeScanDetail: string;
    scanRemoveTexts: Record<ScanRemoveTextId, string>;
    entryListCountText: string;
    entryListEmpty: boolean;
    entryListEmptyText: string;
    lockerListEmpty: boolean;
    lockerListEmptyText: string;
    activeLockerLabel: string;

    modalBarcodeText: string;
    scanMoneyLocked: boolean;
    phoneModalBusy: boolean;
    lookupStatus: { kind: string; text: string };

    listModalPhoneText: string;
    editBcPcText: string;
    callMarkPhoneText: string;
    batchScanStatus: string;
    batchScanCountText: string;
    phoneViewRecent: PhoneViewEntry[];
    editModalBarcodeText: string;
    locationWarningText: string;

    siParts: Record<string, boolean>;
    siStatusFoot: string;
    siConfigSaving: boolean;
    siImportBtnDisabled: boolean;
    siImportBtnText: string;
    siClearBtnBusy: boolean;
    siDropHot: boolean;

    exportFilterLabel: string;

    activationMessage: string;
    activationAsksKey: boolean;
    activationBusy: boolean;
    invitationCode: string;
    invitationMessage: string;
    invitationVerificationCode: string;
    invitationBusy: boolean;
    seatEnrollmentEpoch: number;
    seatEnrollmentBusy: boolean;
    seatEnrollmentOnly: boolean;
    seatEnrollmentJson: string;
    seatEnrollmentFingerprint: string;
    seatEnrollmentMessage: string;

    healthRecheckBusy: boolean;
    healthRecheckCanInterrupt: boolean;

    lookupHeaderValuePlaceholder: string;
    lookupUrlKeyNote: string;
    lookupSecretUnreadable: '' | 'zto' | 'sheet' | 'custom';
    lookupMode: 'zto' | 'sheet' | 'custom';
    sheetKeyPlaceholder: string;
    palmProxyKeyOpen: boolean;
    lookupTestBusy: boolean;
    lookupTestResult: string;
    palmLoginBusy: boolean;
    palmLoginConnected: boolean;
    palmLoginStatus: string;
    manualAdjustBusy: boolean;
    editPriceBusy: object | null;
    editPhoneBusy: object | null;

    customerTableStatus: string;

    pinPromptVerifyText: string;
    pinPromptSetupText: string;
    pinSetupError: string;
}

export const viewState = createStore<ViewState>('viewState', {
    appVersionLabel: '',
    connectionStatus: null,
    connectionPhase: 'unconfigured',
    connectionText: 'ក្រៅបណ្ដាញ',
    bootSplashPhase: 'shown',
    bootRevealing: false,
    perfLite: false,
    documentTitle: null,

    loginBusy: false,
    backendKind: 'firebase',
    configBackend: 'firebase',
    configManual: false,
    configPendingLink: null,
    loginMode: 'login',

    appLockOpen: false,
    appLockForgetAsked: false,
    appLockMessage: '',
    appLockToggleText: 'បិទ',
    appLockToggleOn: false,
    appLockBiometricVisible: false,
    changePinVisible: false,
    changePinError: '',
    changePinBusy: false,

    biometricToggleText: 'បិទ',
    scanEvidenceRetained: 0,
    priceOperationsStuck: 0,
    biometricToggleOn: false,
    biometricUnsupported: false,
    pinBiometricVisible: false,
    pinBiometricBusy: false,

    drawerGroupsOpen: [],
    drawerGroupsHidden: [],
    ztoAutoCloseText: 'បើក',
    ztoAutoCloseOn: false,
    ztoAutoCloseVisible: false,
    ztoListSyncText: 'បិទ',
    ztoListSyncOn: false,
    ztoListSyncDrawerVisible: false,
    ztoListSyncBtnVisible: false,

    selectedFilterTitle: 'ថ្ងៃនេះ',
    historyCountText: '—',
    ztoSyncModalNote: '',
    ztoListSyncNote: '',
    ztoListSyncSite: '',
    dataSummary: {
        grandTotalCount: '—',
        todayTotalCount: '—',
        todayClosedCount: '—',
        todayPackagesPickedUpCount: '—',
        summaryCodDollar: '—',
        summaryCodRiel: '—',
        summaryDodDollar: '—',
        summaryDodRiel: '—',
        summaryTotalDollar: '—',
        summaryTotalRiel: '—',
    },

    cameraView: 'initial',
    cameraZoomDisplay: '',
    cameraTorchDisplay: '',
    cameraOverlayDisplay: '',
    cameraZoomRange: null,
    cameraWebkitInline: false,

    entryModeShown: 'parcel',
    removeScanDetail: 'ស្កេន Barcode ហើយផ្ទៀងផ្ទាត់ព័ត៌មានមុនដក។',
    scanRemoveTexts: {
        scanRemoveBarcodeText: '',
        scanRemovePhoneText: '',
        scanRemoveLockerText: '',
        scanRemoveStateText: '',
        scanRemoveCodText: '',
        scanRemoveDodText: '',
    },
    entryListCountText: '—',
    entryListEmpty: false,
    entryListEmptyText: '',
    lockerListEmpty: false,
    lockerListEmptyText: '',
    activeLockerLabel: '-',

    modalBarcodeText: '',
    scanMoneyLocked: false,
    phoneModalBusy: false,
    lookupStatus: { kind: '', text: '' },

    listModalPhoneText: '',
    editBcPcText: '',
    callMarkPhoneText: '',
    batchScanStatus: '',
    batchScanCountText: '',
    phoneViewRecent: [],
    editModalBarcodeText: '',
    locationWarningText: '',

    siParts: {
        siConfigSummary: false,
        siConfigForm: true,
        siConfigEditRow: false,
        siFileCard: false,
        siMapCard: false,
        siActionCard: false,
        siClearCard: false,
        siPreviewWrap: false,
    },
    siStatusFoot: '',
    siConfigSaving: false,
    siImportBtnDisabled: false,
    siImportBtnText: 'នាំចូលទៅ Sheet',
    siClearBtnBusy: false,
    siDropHot: false,

    exportFilterLabel: 'ថ្ងៃនេះ',
    activationMessage: 'សូមបញ្ចូល Activation Key សម្រាប់ ZoeW ដើម្បីបន្ត។',
    activationAsksKey: false,
    activationBusy: false,
    invitationCode: '',
    invitationMessage: '',
    invitationVerificationCode: '',
    invitationBusy: false,
    seatEnrollmentEpoch: 0,
    seatEnrollmentBusy: false,
    seatEnrollmentOnly: false,
    seatEnrollmentJson: '',
    seatEnrollmentFingerprint: '',
    seatEnrollmentMessage: '',
    healthRecheckBusy: false,
    healthRecheckCanInterrupt: false,
    lookupHeaderValuePlaceholder: 'ឧ. Bearer xxxxx ឬ Secret Key',
    lookupUrlKeyNote: '',
    lookupSecretUnreadable: '',
    lookupMode: 'zto',
    sheetKeyPlaceholder: 'API_KEY ដែលដាក់ក្នុង Script Properties',
    palmProxyKeyOpen: false,
    lookupTestBusy: false,
    lookupTestResult: '',
    palmLoginBusy: false,
    palmLoginConnected: false,
    palmLoginStatus: 'ចូលគណនី ZTO ដើម្បីទាញលេខទូរស័ព្ទ និង COD/DOD ពេលស្កេន។',
    manualAdjustBusy: false,
    editPriceBusy: null,
    editPhoneBusy: null,
    customerTableStatus: '',

    pinPromptVerifyText: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បី Config ឬ Reconfig',
    pinPromptSetupText: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការ Config លើកក្រោយ',
    pinSetupError: '',
});
registerStore(viewState);
viewState.markImmediate(['drawerGroupsOpen', 'drawerGroupsHidden', 'appLockOpen', 'entryModeShown',
    'ztoAutoCloseVisible', 'ztoListSyncDrawerVisible', 'cameraWebkitInline']);

export function domText(value: unknown): string {
    return value === null ? '' : String(value);
}
