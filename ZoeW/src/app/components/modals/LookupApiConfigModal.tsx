import { viewState } from '../../../core/view-state';
import { useStoreFields } from '../../hooks/useStore';
import { refTo } from '../../refs';
import { Modal } from './Modal';
import { onAct } from '../../actions';

const MODE_TABS = [
    ['zto', '🔐 ZTO'],
    ['sheet', '📗 Google Sheet'],
    ['custom', '⚙️ API ផ្សេង'],
] as const;

export function LookupApiConfigModal() {
    const v = useStoreFields(viewState, ['lookupHeaderValuePlaceholder', 'lookupUrlKeyNote', 'lookupTestBusy', 'lookupTestResult', 'palmLoginBusy', 'palmLoginConnected', 'palmLoginStatus',
        'lookupMode', 'sheetKeyPlaceholder', 'palmProxyKeyOpen', 'lookupSecretUnreadable']);
    const mode = v.lookupMode;
    const zto = mode === 'zto';
    const lost = zto || v.lookupSecretUnreadable === 'zto' || mode === 'sheet' && v.lookupSecretUnreadable === 'custom' ? '' : v.lookupSecretUnreadable;
    const waitingLogin = zto && !v.palmLoginConnected;
    const loginForm = (
        <form className="lkp-login-form" onSubmit={onAct('submitZtoPalmLogin', { evt: true })} autoComplete="off">
            <label htmlFor="ztoPalmUsernameInput">👤 គណនី ZTO</label>
            <input id="ztoPalmUsernameInput" ref={refTo('ztoPalmUsernameInput')} type="text" autoCapitalize="none" spellCheck={false} disabled={v.palmLoginBusy} maxLength={128} placeholder="គណនីដែលប្រើក្នុង App ZTO" />
            <label htmlFor="ztoPalmPasswordInput">🔒 ពាក្យសម្ងាត់ ZTO</label>
            <input id="ztoPalmPasswordInput" ref={refTo('ztoPalmPasswordInput')} type="password" autoComplete="off" disabled={v.palmLoginBusy} maxLength={256} />
            <details className="lkp-proxy-key" open={v.palmProxyKeyOpen || undefined}>
                <summary>🔑 សោភ្ជាប់ ZoeW {v.palmProxyKeyOpen ? '(សុំពីអ្នកលក់)' : '(មានរួច)'}</summary>
                <input id="ztoPalmProxyKeyInput" ref={refTo('ztoPalmProxyKeyInput')} type="password" autoComplete="off" spellCheck={false} disabled={v.palmLoginBusy} maxLength={512}
                    placeholder={v.palmProxyKeyOpen ? 'សោដែលអ្នកលក់ផ្តល់ឲ្យ' : '•••••••• (មានរួច — ទុកទទេ)'} aria-label="សោភ្ជាប់ ZoeW" />
                <p className="lkp-hint">{'អ្នកលក់ផ្តល់ឲ្យ ឬមកជាមួយ Link/QR ពីអ្នកលក់' + (v.palmProxyKeyOpen ? '' : ' · មានរួច ➜ ទុកទទេ')}</p>
            </details>
            <div className="modal-btns">
                <div className="modal-btns-row">
                    <button type="submit" className="btn-info" disabled={v.palmLoginBusy}>{v.palmLoginBusy ? '⏳ កំពុងចូល…' : '🔐 Login ZTO'}</button>
                    {!v.palmLoginConnected && <button type="button" className="btn-confirm" disabled={v.palmLoginBusy} onClick={onAct('connectSharedZtoPalm')}>🏪 ប្រើ Login ZTO របស់ហាង</button>}
                </div>
            </div>
            <p className="lkp-hint">Login ម្តងលើទូរស័ព្ទមួយ ➜ ទូរស័ព្ទផ្សេងក្នុងហាងចុចតែ «🏪 ប្រើ Login ZTO របស់ហាង» (មិនបាច់ពាក្យសម្ងាត់)។ ពាក្យសម្ងាត់ ZTO មិនត្រូវបានរក្សាទុកក្នុងទូរស័ព្ទទេ។</p>
        </form>
    );
    return (
        <Modal id="lookupApiConfigModal">
            <div className="modal-content">
                <h3>🔌 API ស្វែងរកអតិថិជន</h3>
                <p className="lkp-lead">ស្កេន Barcode ➜ App បំពេញលេខទូរស័ព្ទ និង COD/DOD ដោយខ្លួនឯង។ ជ្រើសកន្លែងដែលមានទិន្នន័យ៖</p>
                <div className="lkp-tabs" role="tablist" aria-label="ប្រភពទិន្នន័យ">
                    {MODE_TABS.map(([id, label]) => (
                        <button key={id} type="button" role="tab" id={'lookupMode_' + id} className={'lkp-tab' + (mode === id ? ' active' : '')} aria-selected={mode === id}
                            disabled={v.palmLoginBusy} onClick={onAct('selectLookupMode', { args: [id] })}>{label}</button>
                    ))}
                </div>
                <div className="lkp-pane" hidden={!zto}>
                    <p className={'lookup-status' + (v.palmLoginConnected ? ' lookup-status-success' : '')} role="status" aria-live="polite">{v.palmLoginStatus}</p>
                    {v.palmLoginConnected
                        ? <details className="lkp-relogin"><summary>🔁 Login ZTO ម្តងទៀត (ប្តូរគណនី ឬ Session ផុតកំណត់)</summary>{loginForm}</details>
                        : loginForm}
                    {v.palmLoginConnected && <button type="button" className="btn-cancel lkp-disconnect" disabled={v.palmLoginBusy} onClick={onAct('disconnectZtoPalm')}>🔌 ផ្តាច់ ZTO លើទូរស័ព្ទនេះ</button>}
                    <p id="ztoPalmModeNote" className="lkp-hint">របៀប ZTO បំពេញលេខទូរស័ព្ទ និង COD/DOD ពេលស្កេន · ☰ ZTO ៖ ទាញបញ្ជីកញ្ចប់មកដល់ និងបិទតាម ZTO ដោយផ្ទៀងប្រវត្តិស្កេនមកដល់ និង «ចុះហត្ថលេខា» របស់សាខា។ របារ «ZTO មិនទាន់បិទ» រំលឹកកញ្ចប់ដែលបិទក្នុង ZoeW តែ ZTO មិនទាន់ចុះហត្ថលេខា។</p>
                </div>
                {lost ? <p id="lookupSecretUnreadable" className="lookup-status" role="alert">
                    {'⚠️ PIN នេះបើក ' + (lost === 'sheet' ? 'API_KEY' : 'តម្លៃ Header') + ' ដែលរក្សាទុកមិនបាន (ឧ. ក្រោយលុប PIN ចាស់) — សូមវាយវាម្តងទៀត។'}
                </p> : null}
                <div className="lkp-pane" hidden={mode !== 'sheet'}>
                    <ol className="lkp-steps">
                        <li>Sheet មាន tab <b>Customers</b> ៖ Barcode · DOD · COD · Phone</li>
                        <li>Extensions ➜ Apps Script ➜ ដាក់កូដ ZoeW ➜ Script Properties <b>API_KEY</b></li>
                        <li>Deploy ជា <b>Web app</b> (Anyone) ➜ ចម្លង URL ដែលបញ្ចប់ដោយ <b>/exec</b></li>
                    </ol>
                </div>
                <div className="lkp-pane" hidden={zto}>
                    <label className="lkp-label" htmlFor="lookupApiUrlInput">{mode === 'sheet' ? '🔗 URL Web App (…/exec)' : 'URL API (ដាក់ {barcode} ជំនួសកន្លែងលេខបាកូដ)'}</label>
                    <input
                        type="text"
                        id="lookupApiUrlInput" ref={refTo('lookupApiUrlInput')}
                        autoCapitalize="none" spellCheck={false}
                        placeholder={mode === 'sheet' ? 'https://script.google.com/macros/s/…/exec' : 'https://your-api.com/lookup?code={barcode}'}
                    />
                    {mode === 'custom' && v.lookupUrlKeyNote ? <p id="lookupApiUrlKeyNote" className="lkp-hint">{v.lookupUrlKeyNote}</p> : null}
                </div>
                <div className="lkp-pane" hidden={mode !== 'sheet'}>
                    <label className="lkp-label" htmlFor="sheetApiKeyInput">🔑 API_KEY (ដូចក្នុង Script Properties)</label>
                    <input type="password" autoComplete="off" spellCheck={false} id="sheetApiKeyInput" ref={refTo('sheetApiKeyInput')} placeholder={v.sheetKeyPlaceholder} />
                    <p className="lkp-hint">🔒 API_KEY រក្សាទុកអ៊ិនគ្រីបក្រោម PIN — មិនបង្ហាញក្នុង URL ទេ</p>
                </div>
                <div className="lkp-pane" hidden={mode !== 'custom'}>
                    <label className="lkp-label" htmlFor="lookupApiHeaderNameInput">ឈ្មោះ Header (ជម្រើស, ឧ. X-API-Key)</label>
                    <input type="text" id="lookupApiHeaderNameInput" ref={refTo('lookupApiHeaderNameInput')} placeholder="ឧ. X-API-Key ឬ Authorization" />
                    <label className="lkp-label" htmlFor="lookupApiHeaderValueInput">តម្លៃ Header / API Key / Secret (ជម្រើស — ទុកទទេដើម្បីរក្សាតម្លៃចាស់)</label>
                    <input
                        type="password"
                        autoComplete="off"
                        id="lookupApiHeaderValueInput" ref={refTo('lookupApiHeaderValueInput')}
                        placeholder={v.lookupHeaderValuePlaceholder}
                    />
                    <label className="lkp-label" htmlFor="lookupApiPhoneFieldInput">ឈ្មោះ Field លេខទូរស័ព្ទក្នុង JSON</label>
                    <input type="text" id="lookupApiPhoneFieldInput" ref={refTo('lookupApiPhoneFieldInput')} placeholder="ឧ. phone ឬ data.phone" />
                    <label className="lkp-label" htmlFor="lookupApiCodFieldInput">ឈ្មោះ Field COD ក្នុង JSON</label>
                    <input type="text" id="lookupApiCodFieldInput" ref={refTo('lookupApiCodFieldInput')} placeholder="ឧ. cod ឬ data.cod" />
                    <label className="lkp-label" htmlFor="lookupApiDodFieldInput">ឈ្មោះ Field DOD ក្នុង JSON</label>
                    <input type="text" id="lookupApiDodFieldInput" ref={refTo('lookupApiDodFieldInput')} placeholder="ឧ. dod ឬ data.dod" />
                    <label className="remember-container">
                        <input type="checkbox" id="lookupApiFastModeCheckbox" ref={refTo('lookupApiFastModeCheckbox')} />
                        <span>Fast Mode សម្រាប់ ZTO Lookup</span>
                    </label>
                </div>
                <label className="remember-container lkp-enabled" hidden={waitingLogin}>
                    <input type="checkbox" id="lookupApiEnabledCheckbox" ref={refTo('lookupApiEnabledCheckbox')} />
                    <span>✅ បើកការស្វែងរកស្វ័យប្រវត្តិពេលស្កេន</span>
                </label>
                {v.lookupTestResult && <div className="lkp-test-result">
                    <label htmlFor="lookupApiTestResult">លទ្ធផល JSON ពេញ (អូសមើល និងចម្លងដើម្បីផ្ទៀងផ្ទាត់ Field)៖</label>
                    <textarea id="lookupApiTestResult" readOnly rows={14} value={v.lookupTestResult} />
                </div>}
                <div className="modal-btns">
                    {!waitingLogin && <div className="modal-btns-row">
                        <button className="btn-info" disabled={v.lookupTestBusy} onClick={onAct("testLookupApiConfig", { self: true })}>🧪 សាកល្បង</button>
                        <button className="btn-confirm" disabled={v.palmLoginBusy} onClick={onAct("saveLookupApiConfig")}>💾 រក្សាទុក</button>
                    </div>}
                    <button className="btn-cancel" onClick={onAct("closeModal", { args: ["lookupApiConfigModal"] })}>{waitingLogin ? 'បិទ' : 'បោះបង់'}</button>
                </div>
            </div>
        </Modal>
    );
}
