import type { UiState } from '../../core/state';
import { isAndroidDevice, isNativeAndroid } from '../../platform/native';

export const ANDROID_WEB_KEYBOARD_WIDE_MIN_PX = 992;

export function androidWebKeyboardCover(s: Pick<UiState, 'keyboardCover' | 'dataPanelSearchFocus' | 'historyExpanded'>): number {
    if (!(s.keyboardCover > 0) || !(s.dataPanelSearchFocus || s.historyExpanded)) return 0;
    if (!(window.innerWidth < ANDROID_WEB_KEYBOARD_WIDE_MIN_PX) || isNativeAndroid() || !isAndroidDevice()) return 0;
    return s.keyboardCover;
}
