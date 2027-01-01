import { viewState } from '../../../core/view-state';
import { type PhoneViewEntry, type PhoneViewState } from '../../../features/phone-view';
import { phoneViewMoneyText, phoneViewParts } from '../../../features/phone-view-text';
import { useStoreFields } from '../../hooks/useStore';
import { labelPrintable } from '../../../features/label-printer';
import { LabelPrinterBar } from './LabelPrinterBar';

const STATE_CLASS: Record<PhoneViewState, string> = { ok: '', wait: ' is-wait', warn: ' is-warn' };

function PhoneNumber({ phone, className }: { phone: string; className: string }) {
    const parts = phoneViewParts(phone);
    return (
        <span className={className}>
            {parts.head}
            {parts.tail ? <span className="phone-view-tail">{parts.tail}</span> : null}
        </span>
    );
}

function PhoneViewMeta({ entry }: { entry: PhoneViewEntry }) {
    const money = phoneViewMoneyText(entry);
    return (
        <span className="phone-view-meta">
            <span className="phone-view-code">{entry.code}</span>
            {entry.locker ? <span className="phone-view-locker">📍 {entry.locker}</span> : null}
            {money ? <span className="phone-view-money">{money}</span> : null}
        </span>
    );
}

function CurrentPhone({ entry }: { entry: PhoneViewEntry }) {
    return (
        <div className={'phone-view-current' + STATE_CLASS[entry.state]} id="phoneViewCurrent">
            {entry.phone
                ? <PhoneNumber phone={entry.phone} className="phone-view-number" />
                : <span className="phone-view-missing">{entry.state === 'wait' ? '🔎 កំពុងរកលេខ...' : '⚠️ គ្មានលេខទូរស័ព្ទ'}</span>}
            <PhoneViewMeta entry={entry} />
            {entry.note ? <span className="phone-view-note">{entry.note}</span> : null}
        </div>
    );
}

export function PhoneViewCard() {
    const v = useStoreFields(viewState, ['phoneViewRecent']);
    const entries = Array.isArray(v.phoneViewRecent) ? v.phoneViewRecent : [];
    const current = entries[0];
    const rest = entries.slice(1);
    return (
        <div className="phone-view-card" id="phoneViewCard" role="status" aria-live="polite">
            {current
                ? <CurrentPhone entry={current} />
                : <p className="phone-view-empty">🔎 ស្កេន Barcode កញ្ចប់ ➜ លេខទូរស័ព្ទបង្ហាញធំនៅទីនេះ · មិនបញ្ចូលទិន្នន័យ</p>}
            {rest.length ? (
                <ul className="phone-view-recent" id="phoneViewRecent">
                    {rest.map((entry) => (
                        <li key={entry.seq} className={'phone-view-recent-item' + STATE_CLASS[entry.state]}>
                            {entry.phone
                                ? <PhoneNumber phone={entry.phone} className="phone-view-recent-phone" />
                                : <span className="phone-view-recent-phone">{entry.state === 'wait' ? '🔎 ...' : '⚠️ —'}</span>}
                            <PhoneViewMeta entry={entry} />
                        </li>
                    ))}
                </ul>
            ) : null}
            <LabelPrinterBar canPrint={labelPrintable(current)} />
        </div>
    );
}
