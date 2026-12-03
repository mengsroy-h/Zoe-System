import { useEffect } from 'react';
import { dataState, uiState } from '../../../core/state';
import { viewState } from '../../../core/view-state';
import { updateLabelPrintPreview, type LabelPrintPreview } from '../../../features/label-print';
import type { LabelScanEntry } from '../../../features/label-scan';
import { onAct } from '../../actions';
import { useStore, useStoreFields } from '../../hooks/useStore';
import { refTo } from '../../refs';
import { LabelSheet } from '../PdfPrintArea';
import { Modal } from './Modal';

export function LabelPrintModal() {
    const revision = useStore(dataState);
    const selection = useStoreFields(uiState, ['modalDisplay', 'currentFilterMode', 'customFilterDate', 'historyRenderSeq']);
    const v = useStoreFields(viewState, ['labelPrintTitle', 'labelPrintSummary', 'labelPrintPreview', 'labelScanRecent']);
    const preview = v.labelPrintPreview as LabelPrintPreview | null;
    const recent = (Array.isArray(v.labelScanRecent) ? v.labelScanRecent : []) as LabelScanEntry[];
    useEffect(() => {
        if (selection.modalDisplay.labelPrintModal === 'flex') updateLabelPrintPreview();
    }, [revision, selection]);
    return (
        <Modal id="labelPrintModal">
            <div className="modal-content label-print-modal-content">
                <h3>🖨️ បោះពុម្ពស្លាកកញ្ចប់</h3>
                <form className="label-scan-form" onSubmit={onAct('submitLabelScanForm', { evt: true })} autoComplete="off">
                    <label className="label-scan-title" htmlFor="labelScanInput">⚡ ស្កេនកញ្ចប់ ➜ បោះពុម្ពស្លាកភ្លាម</label>
                    <div className="label-scan-row">
                        <input
                            type="text"
                            id="labelScanInput"
                            name="labelScanBarcode"
                            ref={refTo('labelScanInput')}
                            placeholder="ស្កេន ឬវាយ Barcode"
                            autoComplete="off"
                            autoCapitalize="characters"
                            spellCheck={false}
                            enterKeyHint="go"
                        />
                        <button type="submit" className="label-scan-go" aria-label="បោះពុម្ពស្លាក Barcode នេះ">🖨️</button>
                        <label className="label-scan-photo" htmlFor="labelScanImageInput" onClick={onAct('pickLabelScanPhoto')} aria-label="យក Barcode ពីរូបភាព">📷</label>
                        <input
                            type="file"
                            id="labelScanImageInput"
                            ref={refTo('labelScanImageInput')}
                            accept="image/*"
                            onChange={onAct('decodeLabelScanImage', { evt: true })}
                        />
                    </div>
                </form>
                {recent.length ? (
                    <div className="label-scan-recent" id="labelScanRecent" aria-live="polite">
                        {recent.map((entry) => (
                            <div key={entry.seq} className={entry.state === 'ok' ? 'label-scan-item is-ok' : (entry.state === 'wait' ? 'label-scan-item is-wait' : 'label-scan-item is-warn')}>
                                <div className="label-scan-main">
                                    <span className="label-scan-phone">{entry.phone || (entry.state === 'wait' ? '⏳' : '—')}</span>
                                    <span className="label-scan-code">{entry.code}</span>
                                </div>
                                {entry.note ? <div className="label-scan-note">{entry.note}</div> : null}
                                {entry.row ? (
                                    <div className="label-scan-actions">
                                        <button type="button" onClick={onAct('reprintLabelScan', { args: [entry.seq] })} aria-label="បោះពុម្ពម្ដងទៀត">🖨️</button>
                                        <button type="button" onClick={onAct('saveLabelScanImage', { args: [entry.seq] })} aria-label="រក្សាទុកជារូបភាព">🖼️</button>
                                    </div>
                                ) : null}
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className="label-print-hint">💡 ស្កេនតាមម៉ាស៊ីនស្កេន (Bluetooth · USB) វាយលេខ ឬថត 📷 ➜ រកក្នុងប្រវត្តិ ➜ ជួរ «📥» ➜ API Lookup ហើយបោះពុម្ពស្លាកលេខទូរស័ព្ទភ្លាម។</p>
                )}
                <p className="label-print-scope">
                    វិសាលភាព ៖ <strong id="labelPrintTitle">{v.labelPrintTitle}</strong>
                </p>
                <p className="label-print-summary" id="labelPrintSummary" aria-live="polite">{v.labelPrintSummary}</p>
                <label className="label-print-field">
                    <span>ទំហំស្លាក</span>
                    <select id="labelLayoutSelect" ref={refTo('labelLayoutSelect')} onChange={onAct('updateLabelPrintPreview')}>
                        <option value="50x30">ស្លាក 50×30mm (ម៉ាស៊ីនបោះពុម្ពស្លាកតូច)</option>
                        <option value="40x30">ស្លាក 40×30mm</option>
                        <option value="60x40">ស្លាក 60×40mm</option>
                        <option value="single">ស្លាកទំហំផ្សេង (ទំហំតាម print dialog)</option>
                        <option value="a4-3">ក្រដាស A4 ផ្ដេក · ៣ ជួរឈរ (៩ ស្លាកក្នុងមួយទំព័រ)</option>
                        <option value="a4-2">ក្រដាស A4 ផ្ដេក · ២ ជួរឈរ (ស្លាកធំ)</option>
                    </select>
                </label>
                <p className="label-print-hint" id="labelPrintPaperHint">💡 ក្រដាសតាមផ្ទាំងបោះពុម្ព ៖ ក្រដាសស្លាក (50×30 · 40×30 · 60×40) ➜ ១ ស្លាកក្នុងមួយទំព័រ · A4 · A5 · Letter ➜ ស្លាកច្រើនក្នុងមួយទំព័រ។</p>
                <div className="label-print-toggles">
                    <label className="remember-container">
                        <input type="checkbox" id="labelShowMoney" ref={refTo('labelShowMoney')} onChange={onAct('updateLabelPrintPreview')} />
                        <span>បង្ហាញតម្លៃ COD/DOD ($)</span>
                    </label>
                    <label className="remember-container">
                        <input type="checkbox" id="labelShowDate" ref={refTo('labelShowDate')} onChange={onAct('updateLabelPrintPreview')} />
                        <span>បង្ហាញថ្ងៃ/ខែ</span>
                    </label>
                    <label className="remember-container">
                        <input type="checkbox" id="labelShowLocker" ref={refTo('labelShowLocker')} onChange={onAct('updateLabelPrintPreview')} />
                        <span>បង្ហាញទីតាំង Locker</span>
                    </label>
                    <label className="remember-container">
                        <input type="checkbox" id="labelOpenOnly" ref={refTo('labelOpenOnly')} onChange={onAct('updateLabelPrintPreview')} />
                        <span>បង្ហាញតែកញ្ចប់មិនទាន់យក</span>
                    </label>
                </div>
                <div className="label-preview" id="labelPrintPreview" aria-label="គំរូស្លាក">
                    {preview && preview.rows.length
                        ? <LabelSheet view={{ kind: 'labels', title: '', labels: preview.rows, options: preview.options }} />
                        : <div className="label-preview-empty">📭 គ្មានស្លាកសម្រាប់បង្ហាញ</div>}
                </div>
                <button type="button" className="label-image-btn" id="labelImageBtn" onClick={onAct('saveLabelImagesFromModal')} disabled={!preview || !preview.total}>
                    🖼️ រក្សាទុកជារូបភាព (NIIMBOT · App ស្លាក)
                </button>
                <p className="label-print-hint">💡 NIIMBOT ៖ រក្សាទុករូបភាព ➜ បើក App NIIMBOT ➜ បញ្ចូលរូបពី Gallery ➜ បោះពុម្ព (រូបមួយស្លាកមួយ · ទំហំតាមស្លាកដែលជ្រើស)។</p>
                <div className="modal-btns">
                    <button className="btn-confirm" onClick={onAct('printLabelsFromModal')} disabled={!preview || !preview.total}>🖨️ បោះពុម្ព</button>
                    <button className="btn-cancel" onClick={onAct('closeModal', { args: ['labelPrintModal'] })}>បិទ</button>
                </div>
            </div>
        </Modal>
    );
}
