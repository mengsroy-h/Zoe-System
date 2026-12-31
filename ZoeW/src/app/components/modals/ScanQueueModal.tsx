import { useState, type ReactElement } from 'react';
import { originLabel } from '../../../features/known-origin';
import { SCAN_QUEUE_IMPORT_MAX, clearScanQueue, fillScanQueueRow, importScanQueue, openScanQueueModal, removeScanQueueRow, retryScanQueueLookups, scanQueueRowCounts, unlockScanQueueLookups } from '../../../features/scan-queue';
import { scanQueueState, type ScanQueueRow } from '../../../features/scan-shared';
import { closeModal } from '../../../ui/modal';
import { useStoreFields } from '../../hooks/useStore';
import { Modal } from './Modal';

const PAGE_ROWS = 20;

function moneyText(row: ScanQueueRow) {
    const parts = [];
    if (row.cod > 0) parts.push('COD $' + row.cod.toFixed(2));
    if (row.dod > 0) parts.push('DOD $' + row.dod.toFixed(2));
    return parts.length ? parts.join(' · ') : 'COD $0.00';
}

function importLabel(found: number) {
    return '📥 បញ្ចូល ' + Math.min(found, SCAN_QUEUE_IMPORT_MAX);
}

export function ScanQueueStrip() {
    const v = useStoreFields(scanQueueState, ['rows', 'importing', 'progress', 'locked']);
    if (!v.rows.length) return null;
    const counts = scanQueueRowCounts(v.rows);
    const ready = v.rows.filter((row) => row.state === 'found').length;
    const text = v.importing && v.progress ? v.progress
        : '📥 ជួរ ' + v.rows.length + ' · ✅ ' + counts.found + ' · ⚠️ ' + counts.missing + ' · 🔎 ' + counts.looking + (v.locked ? ' · 🔒 PIN' : '');
    return (
        <div className="batch-scan-status scan-queue-strip" id="scanQueueStrip" role="status" aria-live="polite">
            <span>{text}</span>
            <span className="scan-queue-strip-btns">
                <button type="button" className="scan-queue-go" disabled={v.importing || !ready} onClick={() => { void importScanQueue(); }}>{importLabel(ready)}</button>
                <button type="button" className="scan-queue-open" onClick={openScanQueueModal}>👁️ មើល</button>
            </span>
        </div>
    );
}

function QueueSection({ title, rows, render }: { title: string; rows: ScanQueueRow[]; render: (row: ScanQueueRow) => ReactElement }) {
    const [shown, setShown] = useState(PAGE_ROWS);
    if (!rows.length) return null;
    return (
        <section className="scan-queue-section">
            <h4>{title + ' (' + rows.length + ')'}</h4>
            <ul className="scan-queue-list">{rows.slice(0, shown).map(render)}</ul>
            {rows.length > shown ? (
                <button type="button" className="scan-queue-more" onClick={() => setShown(shown + PAGE_ROWS)}>{'បង្ហាញបន្ថែម (នៅសល់ ' + (rows.length - shown) + ')'}</button>
            ) : null}
        </section>
    );
}

export function ScanQueueModal() {
    const v = useStoreFields(scanQueueState, ['rows', 'importing', 'progress', 'locked']);
    const found = v.rows.filter((row) => row.state === 'found' || row.state === 'saving');
    const missing = v.rows.filter((row) => row.state === 'missing' || row.state === 'failed' || row.state === 'locked');
    const looking = v.rows.filter((row) => row.state === 'wait' || row.state === 'looking' || row.state === 'retry');
    const ready = v.rows.filter((row) => row.state === 'found').length;
    return (
        <Modal id="scanQueueModal">
            <div className="modal-content scan-queue-content">
                <h3>📥 ជួរបញ្ចូលកញ្ចប់</h3>
                <p className="batch-scan-hint">Lookup រកលេខទូរស័ព្ទ និង COD/DOD ដោយស្វ័យប្រវត្តិ ➜ ចុច «📥 បញ្ចូល» ដើម្បីបញ្ចូលទៅប្រវត្តិ (ម៉ោង = ពេលចុច · ទីតាំង N/A)។ Barcode ដែលរកមិនឃើញនៅក្នុងជួររហូតដល់អ្នកបំពេញ ឬដកចេញ។</p>
                {v.progress ? <p className="scan-queue-progress" role="status">{v.progress}</p> : null}
                {v.locked ? (
                    <div className="modal-btns"><button type="button" className="btn-info" onClick={unlockScanQueueLookups}>🔒 វាយ PIN ដើម្បី Lookup</button></div>
                ) : null}
                {!v.rows.length ? <p className="scan-queue-empty" role="status">គ្មាន Barcode ក្នុងជួរ។</p> : null}
                <QueueSection title="✅ រកឃើញ" rows={found} render={(row) => (
                    <li key={row.code} className="scan-queue-row">
                        <span className="scan-queue-code">{row.code}</span>
                        <span className="scan-queue-meta">{row.phone + ' · ' + moneyText(row) + (row.from ? ' · ' + originLabel(row.from).short : '')}</span>
                        {row.note ? <span className="scan-queue-note">{row.note}</span> : null}
                        {row.state === 'saving' ? <span className="scan-queue-note">⏳</span> : (
                            <span className="scan-queue-actions">
                                <button type="button" className="scan-queue-btn" aria-label={'កែ ' + row.code} onClick={() => fillScanQueueRow(row.code)}>✏️</button>
                                <button type="button" className="scan-queue-btn" aria-label={'ដក ' + row.code + ' ចេញពីជួរ'} onClick={() => removeScanQueueRow(row.code)}>✕</button>
                            </span>
                        )}
                    </li>
                )} />
                <QueueSection title="🔎 កំពុងរក" rows={looking} render={(row) => (
                    <li key={row.code} className="scan-queue-row">
                        <span className="scan-queue-code">{row.code}</span>
                        <span className="scan-queue-note">{row.note && row.note !== '🔎' ? row.note : '🔎 កំពុងរក...'}</span>
                        <span className="scan-queue-actions">
                            <button type="button" className="scan-queue-btn" aria-label={'ដក ' + row.code + ' ចេញពីជួរ'} onClick={() => removeScanQueueRow(row.code)}>✕</button>
                        </span>
                    </li>
                )} />
                <QueueSection title="⚠️ រកមិនឃើញ" rows={missing} render={(row) => (
                    <li key={row.code} className="scan-queue-row">
                        <span className="scan-queue-code">{row.code}</span>
                        <span className="scan-queue-note">{row.note || '⚠️ រកមិនឃើញ'}</span>
                        <span className="scan-queue-actions">
                            <button type="button" className="scan-queue-btn" aria-label={'បំពេញ ' + row.code} onClick={() => fillScanQueueRow(row.code)}>✏️ បំពេញ</button>
                            <button type="button" className="scan-queue-btn" aria-label={'រក ' + row.code + ' ម្ដងទៀត'} onClick={() => retryScanQueueLookups(row.code)}>🔄</button>
                            <button type="button" className="scan-queue-btn" aria-label={'ដក ' + row.code + ' ចេញពីជួរ'} onClick={() => removeScanQueueRow(row.code)}>✕</button>
                        </span>
                    </li>
                )} />
                <div className="modal-btns">
                    <button type="button" className="btn-confirm" disabled={v.importing || !ready} onClick={() => { void importScanQueue(); }}>{importLabel(ready)}</button>
                    {missing.length ? <button type="button" className="btn-info" onClick={() => retryScanQueueLookups()}>🔄 រកម្ដងទៀត ({missing.length})</button> : null}
                    {v.rows.length ? <button type="button" className="btn-cancel" disabled={v.importing} onClick={clearScanQueue}>🗑️ សម្អាតជួរ</button> : null}
                    <button type="button" className="btn-cancel" onClick={() => closeModal('scanQueueModal')}>បិទ</button>
                </div>
            </div>
        </Modal>
    );
}
