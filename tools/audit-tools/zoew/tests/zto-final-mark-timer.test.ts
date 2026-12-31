/**
 * តេស្តដែលហៅ `syncZtoFinalMarks()` ផ្ទាល់ ត្រូវកាន់ timer ដែល App កំណត់ពេល (`ZTO_FINAL_SCHEDULE_MS`) ៖ ម៉ាស៊ីនយឺត ឬ timer នៃករណីមុន
 * សរសេរត្រាមុន ➜ ការហៅផ្ទាល់ឃើញ «0 ត្រូវសរសេរ» ហើយតេស្តក្រហមដោយចៃដន្យ (A1104)។
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ztoState } from '../../../../ZoeW/src/core/state';
import { resetZtoFinalMarks, scheduleZtoFinalMarks, ZTO_FINAL_SCHEDULE_MS } from '../../../../ZoeW/src/features/zto-final-marks';
import { holdZtoFinalMarkTimer } from './helpers/zto-final-mark-timer';

beforeEach(() => { vi.useFakeTimers(); resetZtoFinalMarks(); });
afterEach(() => { resetZtoFinalMarks(); vi.useRealTimers(); });

it('App កំណត់ timer ពិតពេលមិនកាន់ ហើយមិនកំណត់ពេលកាន់', async () => {
    scheduleZtoFinalMarks();
    expect(ztoState.ztoFinalTimer).not.toBeNull();
    await vi.advanceTimersByTimeAsync(ZTO_FINAL_SCHEDULE_MS);
    expect(ztoState.ztoFinalTimer).toBeNull();
    holdZtoFinalMarkTimer();
    const held = ztoState.ztoFinalTimer;
    scheduleZtoFinalMarks();
    await vi.advanceTimersByTimeAsync(ZTO_FINAL_SCHEDULE_MS * 10);
    expect(ztoState.ztoFinalTimer).toBe(held);
});

it('រាល់តេស្តដែលហៅ syncZtoFinalMarks() ផ្ទាល់ ត្រូវ reset ឬកាន់ timer', () => {
    const dir = import.meta.dirname, loose: string[] = [];
    let seen = 0;
    for (const name of readdirSync(dir).filter((file) => /\.test\.tsx?$/.test(file))) {
        const source = readFileSync(path.join(dir, name), 'utf8');
        if (!/await syncZtoFinalMarks\(\)/.test(source) || name === path.basename(import.meta.filename)) continue;
        seen++;
        if (!/\b(?:resetZtoFinalMarks|holdZtoFinalMarkTimer)\(\)/.test(source)) loose.push(name);
    }
    expect(seen).toBeGreaterThanOrEqual(10);
    expect(loose).toEqual([]);
});
