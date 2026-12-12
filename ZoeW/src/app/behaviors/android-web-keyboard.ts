import type { UiState } from '../../core/state';
import { isAndroidDevice, isNativeAndroid } from '../../platform/native';

export const ANDROID_WEB_KEYBOARD_WIDE_MIN_PX = 992;

type AndroidWebKeyboardState = Pick<UiState, 'keyboardCover' | 'dataPanelSearchFocus' | 'historyExpanded' | 'isModalOpen' | 'drawerOpen' | 'notifyDrawerOpen'>;

export function androidWebKeyboardCover(s: AndroidWebKeyboardState): number {
    if (!(s.keyboardCover > 0) || !(s.dataPanelSearchFocus || s.historyExpanded)) return 0;
    if (s.isModalOpen || s.drawerOpen || s.notifyDrawerOpen) return 0;
    if (!(window.innerWidth < ANDROID_WEB_KEYBOARD_WIDE_MIN_PX) || isNativeAndroid() || !isAndroidDevice()) return 0;
    return s.keyboardCover;
}
