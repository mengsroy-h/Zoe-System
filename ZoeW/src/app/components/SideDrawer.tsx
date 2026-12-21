import { firebaseState, uiState } from '../../core/state';
import { viewState } from '../../core/view-state';
import { onAct } from '../actions';
import { useStoreFields, useStoreValue } from '../hooks/useStore';
import { DeviceInfoLine } from './device/DeviceInfoLine';
import { DrawerGroup } from './DrawerGroup';
import { keyboardTraceState } from '../behaviors/keyboard-trace';
import { SCAN_EVIDENCE_EXIT_LABEL } from '../../services/scan-pending';
import { PRICE_EXIT_LABEL } from '../../core/text';

interface DrawerToggleProps {
    id: string;
    stateId: string;
    icon: string;
    label: string;
    action: string;
    on: boolean;
    visible?: boolean;
    extraClass?: string;
    stateText: string;
}

function DrawerToggle({ id, stateId, icon, label, action, on, visible = true, extraClass, stateText }: DrawerToggleProps) {
    let className = 'drawer-item drawer-toggle';
    if (!visible) className += ' hidden';
    if (on) className += ' is-on';
    if (extraClass) className += ' ' + extraClass;
    return (
        <button type="button" className={className} id={id} onClick={onAct(action)}>
            <span className="ico">{icon}</span>
            <span className="drawer-toggle-label">{label}</span>
            <span className="drawer-toggle-state" id={stateId}>{stateText}</span>
        </button>
    );
}

const THEME_OPTIONS = [
    { pref: 'system', id: 'themePrefSystem', icon: '📱', label: 'តាមទូរស័ព្ទ' },
    { pref: 'light', id: 'themePrefLight', icon: '☀️', label: 'ភ្លឺ' },
    { pref: 'dark', id: 'themePrefDark', icon: '🌙', label: 'ងងឹត' }
] as const;

function ThemePicker() {
    const current = useStoreValue(uiState, (s) => s.themePref);
    return (
        <div className="drawer-theme" id="drawerThemeItem">
            <div className="drawer-theme-head">
                <span className="ico">🎨</span>
                <span id="drawerThemeLabel">រូបរាង (ពណ៌ App)</span>
            </div>
            <div className="theme-seg" role="radiogroup" aria-labelledby="drawerThemeLabel">
                {THEME_OPTIONS.map((option) => (
                    <button
                        key={option.pref}
                        type="button"
                        role="radio"
                        id={option.id}
                        aria-checked={current === option.pref ? 'true' : 'false'}
                        className={current === option.pref ? 'theme-seg-btn is-on' : 'theme-seg-btn'}
                        onClick={onAct('setThemePreference', { args: [option.pref] })}
                    >
                        <span className="theme-seg-ico" aria-hidden="true">{option.icon}</span>
                        <span>{option.label}</span>
                    </button>
                ))}
            </div>
        </div>
    );
}

export function SideDrawer() {
    const open = useStoreValue(uiState, (s) => s.drawerOpen);
    const loggedIn = useStoreValue(firebaseState, (s) => s.authButtonIsLoggedIn);
    const versionLabel = useStoreValue(viewState, (s) => s.appVersionLabel);
    const traceOn = useStoreValue(keyboardTraceState, (s) => s.on);
    const traceMode = useStoreValue(keyboardTraceState, (s) => s.mode);
    const v = useStoreFields(viewState, ['backendKind', 'changePinVisible', 'ztoAutoCloseOn', 'ztoAutoCloseVisible', 'ztoAutoCloseText', 'ztoListSyncOn',
        'ztoListSyncDrawerVisible', 'ztoListSyncText', 'appLockToggleOn', 'appLockToggleText', 'biometricToggleOn',
        'biometricUnsupported', 'biometricToggleText', 'connectionPhase', 'scanEvidenceRetained', 'priceOperationsStuck']);
    return (
        <aside className={open ? 'side-drawer open' : 'side-drawer'} id="sideDrawer" aria-hidden={open ? 'false' : 'true'}>
            <div className="drawer-head">
                <div className="drawer-title">⚙️ ការកំណត់</div>
                <button
                    type="button"
                    className="drawer-close"
                    title="បិទ"
                    aria-label="បិទ"
                    onClick={onAct("closeSideDrawer")}
                >
                    ✖
                </button>
            </div>
            <div className="drawer-body">
                <DrawerGroup id="drawerGroupConnect" headId="drawerGroupHeadConnect" bodyId="drawerGroupBodyConnect" icon="🔗" label="ការតភ្ជាប់ និងទិន្នន័យ">
                    <button type="button" className="drawer-item" onClick={onAct("drawerConfigFlow")}>
                        <span className="ico">⚙️</span>
                        <span>Config / Reconfig</span>
                    </button>
                    <button type="button" className="drawer-item" onClick={onAct("drawerLookupApiFlow")}>
                        <span className="ico">🔌</span>
                        <span>API ស្វែងរកអតិថិជន</span>
                    </button>
                    <button type="button" className="drawer-item" onClick={onAct("drawerCustomerTableFlow")}>
                        <span className="ico">📊</span>
                        <span>តារាងអតិថិជន</span>
                    </button>
                    <button type="button" className="drawer-item" onClick={onAct("drawerSheetImportFlow")}>
                        <span className="ico">📥</span>
                        <span>នាំចូល Excel ទៅ Sheet</span>
                    </button>
                </DrawerGroup>
                <DrawerGroup id="drawerGroupZto" headId="drawerGroupHeadZto" bodyId="drawerGroupBodyZto" icon="🚚" label="ZTO">
                    <DrawerToggle
                        id="ztoAutoCloseBtn"
                        stateId="ztoAutoCloseState"
                        icon="🔄"
                        label="បិទតាម ZTO ស្វ័យប្រវត្តិ"
                        action="drawerZtoAutoCloseFlow"
                        on={v.ztoAutoCloseOn}
                        visible={v.ztoAutoCloseVisible}
                        stateText={v.ztoAutoCloseText}
                    />
                    <DrawerToggle
                        id="ztoListSyncDrawerBtn"
                        stateId="ztoListSyncState"
                        icon="📥"
                        label="ទាញបញ្ជីកញ្ចប់ពី ZTO"
                        action="drawerZtoListSyncFlow"
                        on={v.ztoListSyncOn}
                        visible={v.ztoListSyncDrawerVisible}
                        stateText={v.ztoListSyncText}
                    />
                </DrawerGroup>
                <DrawerGroup id="drawerGroupLock" headId="drawerGroupHeadLock" bodyId="drawerGroupBodyLock" icon="🔒" label="ចាក់សោ និងសុវត្ថិភាព">
                    <DrawerToggle
                        id="appLockToggleBtn"
                        stateId="appLockToggleState"
                        icon="🔒"
                        label="ចាក់សោពេលបើក App"
                        action="drawerAppLockFlow"
                        on={v.appLockToggleOn}
                        stateText={v.appLockToggleText}
                    />
                    <DrawerToggle
                        id="biometricToggleBtn"
                        stateId="biometricToggleState"
                        icon="🔐"
                        label="ចូលដោយក្រយៅដៃ ឬមុខ"
                        action="drawerBiometricFlow"
                        on={v.biometricToggleOn}
                        extraClass={v.biometricUnsupported ? 'is-unsupported' : undefined}
                        stateText={v.biometricToggleText}
                    />
                    <button
                        type="button"
                        className={v.changePinVisible ? 'drawer-item' : 'drawer-item hidden'}
                        id="changePinDrawerBtn"
                        onClick={onAct("drawerChangePinFlow")}
                    >
                        <span className="ico">🔑</span>
                        <span>ប្តូរ PIN</span>
                    </button>
                </DrawerGroup>
                <DrawerGroup id="drawerGroupTools" headId="drawerGroupHeadTools" bodyId="drawerGroupBodyTools" icon="🧰" label="ឧបករណ៍">
                    <ThemePicker />
                    <button type="button" className="drawer-item" onClick={onAct("drawerLockerSettingsFlow")}>
                        <span className="ico">🗄️</span>
                        <span>កំណត់ទូ Locker</span>
                    </button>
                    <button type="button" className="drawer-item" onClick={onAct("openHealthCheck")}>
                        <span className="ico">🩺</span>
                        <span>ពិនិត្យសុខភាពប្រព័ន្ធ</span>
                    </button>
                    <button type="button" className="drawer-item" id="keyboardTraceToggleBtn" onClick={onAct("toggleKeyboardTrace")}>
                        <span className="ico">🔬</span>
                        <span>វាស់ keyboard (បណ្ដោះអាសន្ន)</span>
                        <span>{traceOn ? '(បើក)' : '(បិទ)'}</span>
                    </button>
                    <button type="button" className="drawer-item" id="keyboardTraceModeBtn" onClick={onAct("cycleKeyboardTraceMode")}>
                        <span className="ico">🔬</span>
                        <span>{'ផ្នែកវាស់ m' + traceMode}</span>
                    </button>
                    <button
                        type="button"
                        className={v.connectionPhase === 'blocked' ? 'drawer-item' : 'drawer-item hidden'}
                        id="discardPendingWritesBtn"
                        onClick={onAct("drawerDiscardPendingWritesFlow")}
                    >
                        <span className="ico">🧹</span>
                        <span>លុបការសរសេររង់ចាំ</span>
                    </button>
                    <button
                        type="button"
                        className={v.scanEvidenceRetained > 0 ? 'drawer-item' : 'drawer-item hidden'}
                        id="resolveScanEvidenceBtn"
                        onClick={onAct("drawerResolveScanEvidenceFlow")}
                    >
                        <span className="ico">🧾</span>
                        <span>{SCAN_EVIDENCE_EXIT_LABEL}</span>
                        <span>{'(' + v.scanEvidenceRetained + ')'}</span>
                    </button>
                    <button
                        type="button"
                        className={v.priceOperationsStuck > 0 ? 'drawer-item' : 'drawer-item hidden'}
                        id="resolvePriceOperationsBtn"
                        onClick={onAct("drawerResolvePriceOperationsFlow")}
                    >
                        <span className="ico">🏷️</span>
                        <span>{PRICE_EXIT_LABEL}</span>
                        <span>{'(' + v.priceOperationsStuck + ')'}</span>
                    </button>
                </DrawerGroup>
            </div>
            <div className="drawer-foot">
                <button
                    type="button"
                    className="drawer-item drawer-auth"
                    id="navAuthBtn"
                    onClick={onAct("drawerAuthFlow")}
                >
                    <span className="ico">{loggedIn ? '🚪' : '🔑'}</span>
                    <span className="drawer-auth-label">{loggedIn ? 'ចាកចេញ' : 'ចូល'}</span>
                </button>
                {loggedIn && v.backendKind === 'firebase' && <button type="button" className="drawer-item" id="drawerSeatEnrollment" onClick={onAct('openSeatEnrollment')}>🔐 ចុះឈ្មោះឧបករណ៍</button>}
                <a
                    className="app-version-line"
                    data-app-version=""
                    href="./guide.html"
                    target="_self"
                    rel="noopener"
                    aria-label="បើកសៀវភៅណែនាំ ZoeW"
                >{versionLabel}</a>
                <DeviceInfoLine id="drawerDeviceInfo" />
                <div className="app-copyright-line">រក្សាសិទ្ធិគ្រប់យ៉ាង © 2026 ហ៊ុន ម៉េង ស្រូយ (MENGSROY HEN)</div>
                <div className="app-copyright-line app-copyright-en">Copyright © 2026 MENGSROY HEN. All rights reserved.</div>
            </div>
        </aside>
    );
}
