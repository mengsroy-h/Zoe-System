import { Component } from 'react';
import { elementOf, setElementScrollTop } from '../../refs';

const LIST_STILL_MS = 150;
const PLACE_ROWS = 12;

interface SeenRow {
    row: HTMLElement;
    top: number;
}

export const browserKeepsReadingPlace = typeof CSS === 'undefined' || typeof CSS.supports !== 'function' || CSS.supports('overflow-anchor', 'auto');

export class ReadingPlace extends Component<object, object, SeenRow[] | null> {
    private fingers = 0;
    private movedAt = -LIST_STILL_MS;
    private ownTop = -1;

    private readonly noteTouch = (event: TouchEvent) => { this.fingers = event.touches.length; };

    private readonly noteScroll = (event: Event) => {
        const list = elementOf('tableResponsive');
        if (list && event.target === list && list.scrollTop !== this.ownTop) this.movedAt = performance.now();
    };

    override componentDidMount() {
        const options = { capture: true, passive: true };
        document.addEventListener('scroll', this.noteScroll, options);
        document.addEventListener('touchstart', this.noteTouch, options);
        document.addEventListener('touchend', this.noteTouch, options);
        document.addEventListener('touchcancel', this.noteTouch, options);
    }

    override componentWillUnmount() {
        const options = { capture: true };
        document.removeEventListener('scroll', this.noteScroll, options);
        document.removeEventListener('touchstart', this.noteTouch, options);
        document.removeEventListener('touchend', this.noteTouch, options);
        document.removeEventListener('touchcancel', this.noteTouch, options);
    }

    override getSnapshotBeforeUpdate(): SeenRow[] | null {
        const list = elementOf('tableResponsive');
        if (!list || list.scrollTop <= 0 || this.fingers > 0 || performance.now() - this.movedAt < LIST_STILL_MS) return null;
        const listTop = list.getBoundingClientRect().top;
        const edge = list.querySelector('thead th')?.getBoundingClientRect().bottom ?? listTop;
        const rows = [...list.querySelectorAll<HTMLElement>('tr[data-id]')];
        const first = rows.findIndex((row) => row.getBoundingClientRect().bottom > edge);
        return first < 0 ? null : rows.slice(first, first + PLACE_ROWS).map((row) => ({ row, top: row.getBoundingClientRect().top - listTop }));
    }

    override componentDidUpdate(_props: object, _state: object, seen: SeenRow[] | null) {
        const list = elementOf('tableResponsive');
        const kept = seen?.find(({ row }) => row.isConnected);
        if (!list || !kept) return;
        const moved = Math.round(kept.row.getBoundingClientRect().top - list.getBoundingClientRect().top - kept.top);
        if (!moved) return;
        setElementScrollTop(list, list.scrollTop + moved);
        this.ownTop = list.scrollTop;
    }

    override render() {
        return null;
    }
}
