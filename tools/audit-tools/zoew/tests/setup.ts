import { afterAll } from 'vitest';
import { trackTimers } from './helpers/leftover-timers';

/** បរិស្ថានតេស្តរបស់ React ៖ បើក `act()` ➜ ការព្រមាន «not configured» បាត់។ */
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** ចុះឈ្មោះមុនគេ ➜ រត់ក្រោយគេ ៖ ការសម្អាតរបស់ឯកសារតេស្តចប់មុន រួចទើបបិទនាឡិកាដែលនៅសល់។ */
afterAll(trackTimers(globalThis));
