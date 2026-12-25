import { uiState } from '../../../core/state';
import { useStore } from '../../hooks/useStore';
import { onAct } from '../../actions';

export interface DailyStatCard {
    label: string;
    key: string;
    count: number;
    codText: string;
    dodText: string;
    collectedText: string;
    collectedRielText: string;
    totalText: string;
    pendingText: string;
}

export interface CollectedCloserRow {
    key: string;
    name: string;
    detail: string;
    count: number;
    total: string;
    riel: string;
    share: string;
    known: boolean;
    closer: string;
}

export interface CollectedStatCard {
    day: string;
    count: number;
    cod: string;
    dod: string;
    total: string;
    riel: string;
    devices?: CollectedCloserRow[];
}

export interface CardsView<T> { empty: string | null; cards: T[]; note?: string | null }

export function DailyStatsCards() {
    useStore(uiState);
    const view = uiState.dailyStatsView as CardsView<DailyStatCard> | null;
    if (!view) return null;
    if (view.empty !== null) {
        return <p style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '12px' }}>{view.empty}</p>;
    }
    return (
        <>
            {view.cards.map((c) => (
                <div className="stat-card-item" key={c.key}>
                    <div className="m-title">📅 {c.label}៖ {c.key}</div>
                    <div className="m-details">
                        <span>កញ្ចប់សរុប៖ <strong>{c.count}</strong></span>
                        <span>COD: <strong className="money-collected">{c.codText}</strong> | DOD: <strong className="money-collected kind-dod">{c.dodText}</strong></span>
                    </div>
                    <div className="stat-money-row money-collected">
                        ចំណូល (យករួច)៖ <strong>{c.collectedText}</strong> ({c.collectedRielText})
                    </div>
                    <div className="stat-money-row stat-money-breakdown">
                        <span className="money-total">តម្លៃកញ្ចប់ទាំងអស់៖ ${c.totalText}</span>
                        <span className="money-pending">មិនទាន់យក៖ {c.pendingText}</span>
                    </div>
                </div>
            ))}
            {view.note ? <p style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '12px' }}>{view.note}</p> : null}
        </>
    );
}

export function CollectedStatsCards() {
    useStore(uiState);
    const view = uiState.collectedStatsView as CardsView<CollectedStatCard> | null;
    if (!view) return null;
    if (view.empty !== null) {
        return <p style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '12px' }}>{view.empty}</p>;
    }
    return (
        <>
            {view.cards.map((c) => (
                <div className="stat-card-item" key={c.day}>
                    <div className="m-title">💵 ថ្ងៃយក៖ {c.day}</div>
                    <div className="m-details">
                        <span>កញ្ចប់យករួច៖ <strong>{c.count}</strong></span>
                        <span>COD: <strong className="money-collected">${c.cod}</strong> | DOD: <strong className="money-collected kind-dod">${c.dod}</strong></span>
                    </div>
                    <div className="stat-money-row money-collected">
                        ចំណូលថ្ងៃនេះ៖ <strong>${c.total}</strong> ({c.riel} ៛)
                    </div>
                    {c.devices && c.devices.length ? (
                        <div className="collected-closers">
                            <div className="collected-closers-title">📱 តាមទូរស័ព្ទដែលចុច «យក» ឬ Sign</div>
                            {c.devices.map((d) => (
                                <div className={d.known ? 'collected-closer' : 'collected-closer is-unknown'} key={d.key}>
                                    <div className="collected-closer-row">
                                        <span className="collected-closer-label">
                                            <span className="collected-closer-name">{d.name}</span>
                                            {d.closer ? (
                                                <button type="button" className="collected-closer-rename" aria-label="ដាក់ឈ្មោះទូរស័ព្ទ" title="ដាក់ឈ្មោះទូរស័ព្ទ" onClick={onAct("renameShopDevice", { args: [d.closer] })}>✏️</button>
                                            ) : null}
                                        </span>
                                        <span className="collected-closer-sum"><strong>{d.count}</strong> កញ្ចប់ · <strong className="money-collected">${d.total}</strong></span>
                                    </div>
                                    <div className="collected-closer-row">
                                        <span>{d.detail}</span>
                                        <span className="collected-closer-sum">{d.riel} ៛ · {d.share}</span>
                                    </div>
                                    <div className="collected-closer-bar"><span style={{ width: d.share }} /></div>
                                </div>
                            ))}
                        </div>
                    ) : null}
                </div>
            ))}
        </>
    );
}
