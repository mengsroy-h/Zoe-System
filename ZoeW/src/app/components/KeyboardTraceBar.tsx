import { keyboardTraceState } from '../behaviors/keyboard-trace';
import { onAct } from '../actions';
import { useStoreFields } from '../hooks/useStore';

export function KeyboardTraceBar() {
    const v = useStoreFields(keyboardTraceState, ['on', 'live', 'lines', 'text', 'variant']);
    if (!v.on) return null;
    return (
        <div className="kb-trace" id="keyboardTraceBar">
            <div className="kb-trace-row">
                <span className="kb-trace-live">{'🔬 ' + v.lines + ' · ' + v.live}</span>
                <button type="button" className="kb-trace-btn" aria-label="ប្តូររបៀបសាក" onClick={onAct('cycleKeyboardTraceVariant')}>{'v' + v.variant}</button>
                <button type="button" className="kb-trace-btn" aria-label="ចម្លងការវាស់" onClick={onAct('copyKeyboardTrace')}>📋</button>
                <button type="button" className="kb-trace-btn" aria-label="សម្អាតការវាស់" onClick={onAct('clearKeyboardTrace')}>🧹</button>
                <button type="button" className="kb-trace-btn" aria-label="បិទការវាស់" onClick={onAct('toggleKeyboardTrace')}>✕</button>
            </div>
            {v.text ? <textarea className="kb-trace-text" readOnly value={v.text} /> : null}
        </div>
    );
}
