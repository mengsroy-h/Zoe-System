import { refTo } from '../../refs';
import { viewState } from '../../../core/view-state';
import { useStoreFields, useStoreValue } from '../../hooks/useStore';
import { Modal } from './Modal';
import { onAct } from '../../actions';

export function EditBarcodePriceModal() {
    const v = useStoreFields(viewState, ['editBcPcText']);
    const busy = useStoreValue(viewState, (st) => !!st.editPriceBusy);
    return (
        <Modal
            id="editBarcodePriceModal"
            style={{ zIndex: "1050" }}
            close="closeEditBarcodeModal"
        >
            <div className="modal-content">
                <h3>💵 កែទឹកប្រាក់តាមកញ្ចប់ (COD & DOD)</h3>
                <p>
                    Barcode:{' '}
                    <strong id="editBcPcText" style={{ color: "var(--primary-text)" }}>{v.editBcPcText}</strong>
                </p>
                <input type="number" id="editBcCodInput" ref={refTo('editBcCodInput')} placeholder="តម្លៃ COD ថ្មី ($)" step={0.01} min={0} />
                <input
                    type="number"
                    id="editBcDodInput" ref={refTo('editBcDodInput')}
                    placeholder="តម្លៃ DOD ថ្មី ($)"
                    step={0.01}
                    min={0}
                    style={{ marginTop: "4px" }}
                />
                <div className="modal-btns" style={{ marginTop: "6px" }}>
                    <div className="modal-btns-row">
                        <button className="btn-confirm" id="editBcSaveBtn" disabled={busy} onClick={onAct("saveEditedBarcodePrice")}>រក្សាទុក</button>
                        <button className="btn-cancel" onClick={onAct("closeEditBarcodeModal")}>បោះបង់</button>
                    </div>
                </div>
            </div>
        </Modal>
    );
}
