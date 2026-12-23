import { uiState } from '../../../core/state';
import { useStoreValue } from '../../hooks/useStore';
import { onAct } from '../../actions';
import { refTo } from '../../refs';
import { Modal } from './Modal';

export function AskModal() {
    const question = useStoreValue(uiState, (s) => s.askQuestion);
    return (
        <Modal id="askModal" style={{ zIndex: "1060" }}>
            <div className="modal-content">
                <h3>❓ សូមបញ្ជាក់</h3>
                <p style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{question ? question.text : ''}</p>
                <div className="modal-btns" style={{ marginTop: "10px" }}>
                    <div className="modal-btns-row">
                        <button className="btn-confirm btn-danger" id="askYesBtn" onClick={onAct("acceptAsk")}>{question ? question.yes : ''}</button>
                        <button className="btn-cancel" id="askCancelBtn" ref={refTo("askCancelBtn")} onClick={onAct("closeModal", { args: ["askModal"] })}>ត្រឡប់ក្រោយ</button>
                    </div>
                </div>
            </div>
        </Modal>
    );
}
