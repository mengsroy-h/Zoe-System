import { createStore, registerStore } from '../../core/store';

export const keyboardTraceVariantState = createStore<{ variant: number }>('keyboardTraceVariantState', { variant: 0 });
registerStore(keyboardTraceVariantState);

export function keyboardTraceVariant(): number {
    return keyboardTraceVariantState.variant;
}

export function setKeyboardTraceVariant(variant: number): void {
    if (keyboardTraceVariantState.variant !== variant) keyboardTraceVariantState.variant = variant;
}
