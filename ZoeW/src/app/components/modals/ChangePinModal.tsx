import { Modal } from './Modal';
import { viewState } from '../../../core/view-state';
import { onAct } from '../../actions';
import { useStoreFields } from '../../hooks/useStore';
import { refTo } from '../../refs';

export function ChangePinModal() {
    const v = useStoreFields(viewState, ['changePinError', 'changePinBusy']);
    return (
        <Modal id="changePinModal" close="cancelChangePinFlow">
            <div className="modal-content">
                <h3>🔑 ប្តូរ PIN</h3>
                <p className="pin-setup-note">វាយ PIN ថ្មីពីរដង (យ៉ាងតិច ៦ ខ្ទង់)។ API ស្វែងរក · Login ZTO · នាំចូល Excel និងការងារ Sign នៅប្រើបានដដែលជាមួយ PIN ថ្មី។ ការចូលដោយក្រយៅដៃ ឬមុខត្រូវបើកម្តងទៀត។</p>
                <form className="pin-setup-form" onSubmit={onAct("saveChangedSecurityPin", { evt: true })}>
                    <input
                        type="password"
                        id="changePinNewInput"
                        ref={refTo('changePinNewInput')}
                        inputMode="numeric"
                        enterKeyHint="next"
                        placeholder="PIN ថ្មី (យ៉ាងតិច ៦ ខ្ទង់)"
                        aria-label="PIN ថ្មី"
                        autoComplete="off"
                        disabled={v.changePinBusy}
                    />
                    <input
                        type="password"
                        id="changePinConfirmInput"
                        ref={refTo('changePinConfirmInput')}
                        inputMode="numeric"
                        enterKeyHint="done"
                        placeholder="វាយ PIN ថ្មីដដែលម្តងទៀត"
                        aria-label="វាយ PIN ថ្មីដដែលម្តងទៀត"
                        autoComplete="off"
                        disabled={v.changePinBusy}
                    />
                    {v.changePinError ? <p className="pin-setup-error" id="changePinError" role="alert">⚠️ {v.changePinError}</p> : null}
                    <div className="modal-btns">
                        <button type="button" className="btn-cancel" onClick={onAct("cancelChangePinFlow")} disabled={v.changePinBusy}>បោះបង់</button>
                        <button type="submit" className="btn-confirm" id="changePinSaveBtn" disabled={v.changePinBusy}>{v.changePinBusy ? '⏳ កំពុងប្តូរ…' : 'ប្តូរ PIN'}</button>
                    </div>
                </form>
            </div>
        </Modal>
    );
}
