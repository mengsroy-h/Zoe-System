import { ztoState } from '../../../../../ZoeW/src/core/state';
import { resetZtoFinalMarks } from '../../../../../ZoeW/src/features/zto-final-marks';

const FOREVER_MS = 0x7fffffff;

/**
 * តេស្តហៅ `syncZtoFinalMarks()` ដោយខ្លួនឯង ➜ កន្លែង timer របស់ App ត្រូវបានកាន់ ដើម្បីកុំឲ្យម៉ាស៊ីនយឺត ឬ timer នៃករណីមុន សរសេរត្រាមុនវា។
 * ហៅមុន `vi.useFakeTimers()`; `resetZtoFinalMarks()` ដោះវា។
 */
export function holdZtoFinalMarkTimer() {
    resetZtoFinalMarks();
    ztoState.ztoFinalTimer = setTimeout(() => {}, FOREVER_MS);
}
