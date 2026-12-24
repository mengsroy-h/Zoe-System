// ⛔ ឧបករណ៍វាស់គែមអេក្រង់របស់ APK ៖ `native-shell.ts` អានកម្ពស់របារប្រព័ន្ធពីធាតុលាក់នេះ ➜ បើវាមិនគូរ ក្បាល App នៅក្រោមរបារស្ថានភាព។
//    Web និង iPhone ប្រើ CSS `env()` ផ្ទាល់ ➜ មិនគូរ។
import { afterEach, expect, it, vi } from 'vitest';
import { SafeAreaProbe } from '../../../../../ZoeW/src/app/components/shell/SafeAreaProbe';
import { elementOf } from '../../../../../ZoeW/src/app/refs';
import { mount, unmount } from './react-harness';

afterEach(() => { unmount(); vi.unstubAllGlobals(); });

it('APK ➜ ធាតុវាស់គែមលើ/ក្រោមមាន មើលមិនឃើញ និងប៉ះមិនត្រូវ · Web ➜ គ្មាន', () => {
    mount(<SafeAreaProbe />);
    expect(elementOf('safeAreaProbe')).toBeFalsy();
    unmount();
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' });
    mount(<SafeAreaProbe />);
    const probe = elementOf('safeAreaProbe')!;
    expect(probe.isConnected).toBe(true);
    expect([probe.style.visibility, probe.style.pointerEvents, probe.getAttribute('aria-hidden')]).toEqual(['hidden', 'none', 'true']);
});
