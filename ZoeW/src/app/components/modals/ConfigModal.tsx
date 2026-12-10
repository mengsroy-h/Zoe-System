import { refTo } from '../../refs';
import { Modal } from './Modal';
import { onAct } from '../../actions';
import { viewState } from '../../../core/view-state';
import { useStoreFields } from '../../hooks/useStore';
import { SellerTelegramLink } from '../shell/SellerTelegramLink';
import { FirebaseMark, SupabaseMark } from '../shell/BackendMark';

export function ConfigModal() {
    const v = useStoreFields(viewState, ['configBackend', 'configManual', 'configPendingLink']);
    const supabase = v.configBackend === 'supabase';
    const link = v.configPendingLink;
    const linkSupabase = !!link && link.backend === 'supabase';
    return (
        <Modal id="configModal">
            <div className="modal-content">
                <h3>⚙️ ភ្ជាប់ប្រព័ន្ធ</h3>
                <p className="cfg-lead">
                    ស្កេន QR ឬបិទភ្ជាប់ <b>Link</b> ដែលអ្នកលក់ផ្ញើឲ្យ ➜ App ភ្ជាប់ហាងដោយខ្លួនឯង (មិនបាច់វាយអ្វីផ្សេង)។
                </p>
                {link ? (
                    <div className={linkSupabase ? 'cfg-link-card cfg-sb' : 'cfg-link-card cfg-fb'} id="configLinkCard">
                        <div className="cfg-link-card-head">
                            {link.backend === 'lookup' ? <span aria-hidden="true">🔎</span> : linkSupabase ? <SupabaseMark /> : <FirebaseMark />}
                            <span>Setup Link ៖ {link.backend === 'lookup' ? 'API ស្វែងរកអតិថិជន' : linkSupabase ? 'Supabase' : 'Firebase'}</span>
                        </div>
                        <div className="cfg-link-card-host">{link.host}</div>
                        {link.official ? null : (
                            <div className="cfg-link-card-warn" id="configLinkWarn">
                                ⚠️ Server នេះមិននៅលើ domain ផ្លូវការរបស់ {linkSupabase ? 'Supabase' : 'Firebase'} — ចុច «✅ ភ្ជាប់» តែពេលអ្នកប្រាកដថាអ្នកលក់ផ្ញើ Link នេះ
                            </div>
                        )}
                        {link.invite ? <div className="cfg-link-card-note">📝 មានកូដអញ្ជើញ ➜ ភ្ជាប់រួច បង្កើតឈ្មោះគណនី និងពាក្យសម្ងាត់របស់អ្នក</div> : null}
                        <form className="cfg-link-card-form" onSubmit={onAct("connectPendingSetupLink", { evt: true })}>
                            {link.lookupHost ? (
                                <div className="cfg-link-code" id="configLinkCodeBox">
                                    <label htmlFor="setupLookupCodeInput">🔐 កូដ ១៦ តួ ដែលអ្នកលក់ផ្ញើដាច់ពី Link</label>
                                    <input
                                        type="text"
                                        id="setupLookupCodeInput"
                                        ref={refTo('setupLookupCodeInput')}
                                        placeholder="XXXX-XXXX-XXXX-XXXX"
                                        autoComplete="off"
                                        autoCapitalize="characters"
                                        autoCorrect="off"
                                        spellCheck={false}
                                        maxLength={40}
                                        enterKeyHint="go"
                                        aria-invalid={link.codeError ? true : undefined}
                                        aria-describedby={link.codeError ? 'configLinkCodeError' : 'configLinkCodeHint'}
                                    />
                                    {link.codeError
                                        ? <div className="cfg-link-code-error" id="configLinkCodeError" role="alert">⚠️ {link.codeError}</div>
                                        : <div className="cfg-link-card-note" id="configLinkCodeHint">🔎 ភ្ជាប់ API ស្វែងរកអតិថិជន ({link.lookupHost}) ផង · អក្សរតូច ឬដកឃ្លាក៏បាន</div>}
                                </div>
                            ) : null}
                            <button type="submit" className="cfg-link-card-btn" id="configLinkConnectBtn" disabled={!!link.busy}>{link.busy ? '⏳ កំពុងភ្ជាប់…' : '✅ ភ្ជាប់'}</button>
                        </form>
                    </div>
                ) : null}
                <div className="cfg-quick">
                    <button type="button" className="cfg-scan-btn" onClick={onAct("openConfigQrScanner")}>📷 ស្កេន QR (Setup Link)</button>
                    <label className="cfg-image-btn" htmlFor="configQrImageInput">🖼️ QR ពីរូបភាព</label>
                    <input
                        type="file"
                        id="configQrImageInput"
                        ref={refTo('configQrImageInput')}
                        className="hidden"
                        accept="image/*"
                        onChange={onAct("decodeConfigQrImage", { evt: true })}
                    />
                    <div className="cfg-link-row">
                        <input
                            type="text"
                            id="setupLinkInput"
                            ref={refTo('setupLinkInput')}
                            placeholder="បិទភ្ជាប់ Link ពីអ្នកលក់ (https://…#setup=…)"
                            autoComplete="off"
                            spellCheck={false}
                        />
                        <button type="button" className="btn-info" id="setupLinkApplyBtn" onClick={onAct("applySetupLinkFromInput")}>ប្រើ Link</button>
                    </div>
                </div>
                <label className="cfg-manual-toggle">
                    <input
                        type="checkbox"
                        id="configManualToggle"
                        role="switch"
                        checked={v.configManual}
                        onChange={onAct("toggleConfigManual")}
                    />
                    <span className="cfg-switch" aria-hidden="true"></span>
                    <span>✍️ បំពេញ Config ដោយដៃ</span>
                </label>
                <div className={v.configManual ? 'cfg-manual' : 'cfg-manual hidden'} id="configManualSection">
                    <div className="cfg-choice" role="radiogroup" aria-label="ប្រភេទ Server">
                        <label className={supabase ? 'cfg-choice-item cfg-fb' : 'cfg-choice-item cfg-fb is-on'}>
                            <input type="radio" name="configBackend" checked={!supabase} onChange={onAct("selectConfigBackend", { args: ['firebase'] })} />
                            <FirebaseMark />
                            Firebase
                        </label>
                        <label className={supabase ? 'cfg-choice-item cfg-sb is-on' : 'cfg-choice-item cfg-sb'}>
                            <input type="radio" name="configBackend" checked={supabase} onChange={onAct("selectConfigBackend", { args: ['supabase'] })} />
                            <SupabaseMark />
                            Supabase
                        </label>
                    </div>
                    <p className={supabase ? 'cfg-hint hidden' : 'cfg-hint'}>
                        បិទភ្ជាប់ Config ពី{' '}
                        <b>Firebase Console ➜ Project settings ➜ Your apps</b>
                        {' '}ទាំងស្រុងបានតែម្តង — រួមទាំង{' '}
                        <code>import</code>
                        , comment និង{' '}
                        <code>const firebaseConfig = …</code>
                        ។
                    </p>
                    <textarea
                        id="firebaseConfigInput" ref={refTo('firebaseConfigInput')}
                        className={supabase ? 'hidden' : undefined}
                        placeholder={"បិទភ្ជាប់អ្វីដែល copy ពី Firebase Console ទាំងស្រុងបានតែម្តង៖\n\nconst firebaseConfig = {\n  apiKey: \"...\",\n  authDomain: \"...\",\n  databaseURL: \"...\",\n  projectId: \"...\"\n};"}
                    ></textarea>
                    <div className={supabase ? 'cfg-supabase' : 'cfg-supabase hidden'}>
                        <p className="cfg-hint">Supabase ➜ Project Settings ➜ API ៖ Project URL និង <b>Publishable key</b> (⛔ មិនមែន Secret key)។</p>
                        <input type="url" id="sbUrlInput" ref={refTo('sbUrlInput')} placeholder="https://xxxx.supabase.co" autoComplete="off" spellCheck={false} />
                        <input type="text" id="sbKeyInput" ref={refTo('sbKeyInput')} placeholder="sb_publishable_…" autoComplete="off" spellCheck={false} />
                        <input type="text" id="sbDomainInput" ref={refTo('sbDomainInput')} placeholder="loginDomain (ស្រេចចិត្ត ៖ users.zoew.invalid)" autoComplete="off" spellCheck={false} />
                    </div>
                    <button className="btn-confirm cfg-save-btn" id="configSaveBtn" onClick={onAct("saveFirebaseConfig")}>រក្សាទុក និងភ្ជាប់</button>
                </div>
                <p className="cfg-contact">
                    មិនទាន់មានគណនី? ទាក់ទង{' '}
                    <SellerTelegramLink />
                    {' '}តាម Telegram ដើម្បីបង្កើតគណនី
                </p>
                <div className="modal-btns">
                    <button className="btn-cancel" onClick={onAct("closeModal", { args: ["configModal"] })}>បោះបង់</button>
                </div>
            </div>
        </Modal>
    );
}
