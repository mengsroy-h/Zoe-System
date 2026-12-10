import { Modal } from './Modal';
import { viewState } from '../../../core/view-state';
import { onAct } from '../../actions';
import { useStoreFields } from '../../hooks/useStore';
import { refTo } from '../../refs';

export function PinSetupModal() {
    const v = useStoreFields(viewState, ['pinPromptSetupText', 'pinSetupError']);
    return (
        <Modal id="pinSetupModal" close="cancelPinSetupFlow">
            <div className="modal-content">
                <h3>🔐 បង្កើតលេខ PIN</h3>
                <p id="pinSetupModalDesc">{v.pinPromptSetupText}</p>
                <p className="pin-setup-note">PIN ការពារការកំណត់សំខាន់ៗ (ភ្ជាប់ហាង · API · កែប្រាក់) ពីអ្នកដទៃ។ ប្រើលេខយ៉ាងតិច ៦ ខ្ទង់ ហើយចងចាំឲ្យបាន។</p>
                <form className="pin-setup-form" onSubmit={onAct("saveNewSecurityPin", { evt: true })}>
                    <input
                        type="password"
                        id="newSecurityPinInput"
                        ref={refTo('newSecurityPinInput')}
                        inputMode="numeric"
                        enterKeyHint="next"
                        placeholder="PIN ថ្មី (យ៉ាងតិច ៦ ខ្ទង់)"
                        aria-label="PIN ថ្មី"
                        autoComplete="off"
                    />
                    <input
                        type="password"
                        id="confirmSecurityPinInput"
                        ref={refTo('confirmSecurityPinInput')}
                        inputMode="numeric"
                        enterKeyHint="done"
                        placeholder="វាយ PIN ដដែលម្តងទៀត"
                        aria-label="វាយ PIN ដដែលម្តងទៀត"
                        autoComplete="off"
                    />
                    {v.pinSetupError ? <p className="pin-setup-error" id="pinSetupError" role="alert">⚠️ {v.pinSetupError}</p> : null}
                    <div className="modal-btns">
                        <button type="button" className="btn-cancel" onClick={onAct("cancelPinSetupFlow")}>បោះបង់</button>
                        <button type="submit" className="btn-confirm" id="pinSetupSaveBtn">រក្សាទុក PIN</button>
                    </div>
                </form>
            </div>
        </Modal>
    );
}
