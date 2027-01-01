import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { measureElement, observeElementOffset, observeElementRect, useVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import { dataState, firebaseState, uiState } from '../../../core/state';
import { getServerNow } from '../../../core/clock';
import { sessionVerificationRequired, sessionUserActionAllowed } from '../../../core/session-verification';
import { parseTimestampFromId } from '../../../domain/barcode';
import { DB_LISTENER_KEY_HISTORY } from '../../../core/text';
import { useStore, useStoreFields } from '../../hooks/useStore';
import { act, onAct } from '../../actions';
import { HISTORY_PAGE_ROWS, historyRenderCap, historyRowsWindowed } from '../../../ui/history-render';
import { buildHistoryRowModel } from './rowModel';
import { HistoryRow } from './HistoryRow';
import { ReadingPlace, browserKeepsReadingPlace } from './ReadingPlace';
import { elementOf, setElementScrollTop } from '../../refs';
import { FOUR_HOURS_MS } from '../../../domain/time-limits';
import { emptyViewMessage } from '../../../services/listener-health';
import { must } from '../../../core/check';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

const ROW_ESTIMATE_PX = 160;

type HistoryRows = Virtualizer<HTMLDivElement, HTMLTableRowElement>;

function placeWhileHidden(): Pick<HistoryRows['options'], 'observeElementRect' | 'observeElementOffset'> {
    let tell = (_top: number, _moving: boolean) => {};
    return {
        observeElementRect: (rows, report) => {
            let hidden = false;
            return observeElementRect(rows, (rect) => {
                if (!(rect.height > 0)) { hidden = true; return; }
                if (hidden) { hidden = false; tell(must(rows.scrollElement, 'scrollElement').scrollTop, false); }
                report(rect);
            });
        },
        observeElementOffset: (rows, report) => {
            let top = 0;
            tell = (now, moving) => {
                if (must(rows.scrollElement, 'scrollElement').clientHeight > 0) top = now;
                report(top, moving);
            };
            return observeElementOffset(rows, (now, moving) => tell(now, moving));
        }
    };
}

const HISTORY_VIEW_FIELDS = ['historyView', 'historyRenderSeq', 'historyRenderLimit', 'historyViewKey'] as const;

export function HistoryTableBody() {
    useStore(dataState, firebaseState);
    const history = useStoreFields(uiState, HISTORY_VIEW_FIELDS);
    const view = history.historyView;
    const windowed = historyRowsWindowed();
    const shown = Math.min(view?.length ?? 0, historyRenderCap());
    const [headerHeight, setHeaderHeight] = useState(0);
    const keySource = useMemo(() => ({ view, seq: history.historyRenderSeq }), [view, history.historyRenderSeq]);
    const getItemKey = useCallback((index: number) => {
        const list = keySource.view;
        return list?.[list.length - index - 1]?.id ?? index;
    }, [keySource]);
    const [place] = useState(placeWhileHidden);
    const virtualizer = useVirtualizer<HTMLDivElement, HTMLTableRowElement>({
        ...place,
        enabled: windowed && shown > 0,
        count: shown,
        getScrollElement: () => elementOf('tableResponsive'),
        getItemKey,
        anchorTo: windowed && (elementOf('tableResponsive')?.scrollTop ?? 0) > 0 ? 'end' : 'start',
        scrollEndThreshold: -1,
        estimateSize: () => ROW_ESTIMATE_PX,
        measureElement: (row, entry, list) => measureElement(row, entry, list) || (list.itemSizeCache.get(getItemKey(list.indexFromElement(row))) ?? ROW_ESTIMATE_PX),
        overscan: 10,
        scrollMargin: headerHeight,
        useAnimationFrameWithResizeObserver: true,
        scrollToFn: (offset, { adjustments }, instance) => setElementScrollTop(instance.scrollElement, offset + (adjustments ?? 0))
    });
    useLayoutEffect(() => {
        if (!windowed) return;
        const header = elementOf('tableResponsive')?.querySelector('thead');
        if (!header) return;
        const measure = () => setHeaderHeight(header.getBoundingClientRect().height);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(header);
        return () => observer.disconnect();
    }, [windowed]);
    useLayoutEffect(() => {
        if (!windowed) return;
        queueMicrotask(() => {
            const fresh = virtualizer.getVirtualItems().filter((row) => !virtualizer.itemSizeCache.has(row.key));
            const heights = fresh.map((row) => virtualizer.elementsCache.get(row.key)?.offsetHeight ?? 0);
            fresh.forEach((row, at) => {
                const height = heights[at] ?? 0;
                if (height > 0) virtualizer.resizeItem(row.index, height);
            });
        });
    }, [windowed, keySource, virtualizer]);
    useLayoutEffect(() => {
        if (windowed) virtualizer.scrollToOffset(0);
        else setElementScrollTop(elementOf('tableResponsive'), 0);
    }, [windowed, history.historyViewKey, virtualizer]);
    if (view === null || view === undefined) return null;

    if (view.length === 0) {
        return (
            <tr>
                <td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '16px' }}>
                    {emptyViewMessage([DB_LISTENER_KEY_HISTORY], '📦 គ្មានទិន្នន័យបង្ហាញទេ')}
                </td>
            </tr>
        );
    }

    const now = getServerNow();
    const rows = [];
    const stop = Math.max(0, view.length - historyRenderCap());
    const virtualRows = windowed ? virtualizer.getVirtualItems() : [];
    const firstRow = virtualRows[0], lastRow = virtualRows[virtualRows.length - 1];
    const first = windowed ? firstRow?.index ?? 0 : 0;
    const end = windowed ? (lastRow?.index ?? -1) + 1 : shown;
    if (windowed && firstRow) rows.push(<HistorySpacer key="history-before" height={firstRow.start - headerHeight} />);
    for (let index = first; index < end; index++) {
        const i = view.length - index - 1;
        const item = view[i];
        if (!item) continue;
        const itemAgeTime = item.createdAt || parseTimestampFromId(item.id) || now;
        const isOld = (now - itemAgeTime) > TWENTY_FOUR_HOURS_MS;
        const needsRecall = (item.callMark === 'no-answer' || item.callMark === 'no-connect') &&
            item.callMarkTime && (now - item.callMarkTime) >= FOUR_HOURS_MS;
        const model = buildHistoryRowModel(item, i + 1, isOld, !!needsRecall);
        rows.push(
            <tr key={item.id} data-id={item.id} data-index={windowed ? index : undefined} ref={windowed ? virtualizer.measureElement : undefined} className={model.isClosedRow ? 'closed-row' : ''}>
                <HistoryRow row={model} />
            </tr>
        );
    }
    if (windowed && lastRow) rows.push(<HistorySpacer key="history-after" height={virtualizer.getTotalSize() - (lastRow.end - headerHeight)} />);
    if (stop > 0) rows.push(<HistoryMoreRow key="history-more" more={stop} shown={view.length - stop} />);
    return <>{rows}{!windowed && !browserKeepsReadingPlace && <ReadingPlace />}</>;
}

function HistorySpacer({ height }: { height: number }) {
    if (!(height > 0)) return null;
    return <tr aria-hidden="true"><td colSpan={4} style={{ height, padding: 0, border: 0 }} /></tr>;
}

function HistoryMoreRow({ more, shown }: { more: number; shown: number }) {
    useStore(firebaseState);
    const sessionBlocked = sessionVerificationRequired();
    const ref = useRef<HTMLTableRowElement | null>(null);
    useEffect(() => {
        const el = ref.current;
        if (!el || sessionBlocked || typeof IntersectionObserver !== 'function') return;
        let fired = false;
        const io = new IntersectionObserver((entries) => {
            if (fired || !entries.some((e) => e.isIntersecting) || !sessionUserActionAllowed('showMoreHistoryRows')) return;
            fired = true;
            act('showMoreHistoryRows');
        }, { root: el.closest('.table-responsive'), rootMargin: '0px 0px 600px 0px' });
        io.observe(el);
        return () => { fired = true; io.disconnect(); };
    }, [shown, sessionBlocked]);
    return (
        <tr className="history-more-row" ref={ref} style={{ overflowAnchor: 'none' }}>
            <td colSpan={4} style={{ textAlign: 'center', padding: '10px' }}>
                <button type="button" className="btn-sm history-more-btn" onClick={onAct('showMoreHistoryRows')}>⬇️ បង្ហាញ {Math.min(more, HISTORY_PAGE_ROWS)} ជួរទៀត (នៅសល់ {more})</button>
            </td>
        </tr>
    );
}

export const MemoHistoryTableBody = memo(HistoryTableBody);
