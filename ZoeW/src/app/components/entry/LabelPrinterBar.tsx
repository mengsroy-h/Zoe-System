import { labelPrinterAvailability, labelPrinterState } from '../../../features/label-printer';
import { onAct } from '../../actions';
import { useStoreFields } from '../../hooks/useStore';

const STATUS_TEXT = {
    off: '🖨️ មិនទាន់ភ្ជាប់ម៉ាស៊ីនព្រីនស្លាក',
    connecting: '🔎 កំពុងភ្ជាប់...',
    ready: '🖨️ ភ្ជាប់រួច',
    printing: '🖨️ កំពុងព្រីន...',
    error: '🖨️ ម៉ាស៊ីនព្រីនស្លាក'
};

export function LabelPrinterBar({ canPrint }: { canPrint: boolean }) {
    const p = useStoreFields(labelPrinterState, ['status', 'model', 'deviceName', 'note', 'paper', 'fastAvailable', 'autoPrint', 'fastSend']);
    if (labelPrinterAvailability() === 'none') {
        return <p className="label-printer-bar" id="labelPrinterBar">🖨️ ព្រីនស្លាក Niimbot បានតែក្នុង App Android ឬ Chrome លើ Android</p>;
    }
    const linked = p.status === 'ready' || p.status === 'printing';
    const name = [p.model, p.deviceName].filter(Boolean).join(' · ');
    return (
        <div className={linked ? 'label-printer-bar is-ready' : 'label-printer-bar'} id="labelPrinterBar">
            <div className="label-printer-row">
                <span className="label-printer-status">{STATUS_TEXT[p.status]}{linked && name ? ' ' + name : ''}</span>
                {linked
                    ? <button type="button" className="btn-sm" id="labelPrinterDisconnectBtn" onClick={onAct('disconnectLabelPrinter')}>ផ្តាច់</button>
                    : <button type="button" className="btn-sm" id="labelPrinterConnectBtn" disabled={p.status === 'connecting'} onClick={onAct('connectLabelPrinter')}>ភ្ជាប់ម៉ាស៊ីន</button>}
            </div>
            {linked && p.paper ? <span className="label-printer-note" id="labelPrinterPaper">{p.paper}</span> : null}
            {linked ? (
                <div className="label-printer-row">
                    <label className="label-printer-auto">
                        <input type="checkbox" id="labelAutoPrintToggle" checked={p.autoPrint} onChange={onAct('toggleLabelAutoPrint')} />
                        <span>ព្រីនភ្លាមក្រោយស្កេន</span>
                    </label>
                    <button type="button" className="btn-sm" id="labelPrintAgainBtn" disabled={!canPrint} onClick={onAct('printLatestPhoneLabel')}>ព្រីនម្តងទៀត</button>
                </div>
            ) : null}
            {linked && p.fastAvailable ? (
                <div className="label-printer-row">
                    <label className="label-printer-auto">
                        <input type="checkbox" id="labelFastSendToggle" checked={p.fastSend} onChange={onAct('toggleLabelFastSend')} />
                        <span>⚡ ផ្ញើលឿន (បិទវា បើស្លាកចេញខូច)</span>
                    </label>
                </div>
            ) : null}
            {p.note ? <span className="label-printer-note">{p.note}</span> : null}
        </div>
    );
}
