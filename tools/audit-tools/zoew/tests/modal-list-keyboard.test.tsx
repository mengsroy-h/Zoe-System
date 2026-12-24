/**
 * ⛔ A854 (browser ពិត · PC និង tablet) ៖ បញ្ជីរមូរក្នុងផ្ទាំងដែលគ្មានប៊ូតុងខាងក្នុង («📅 កញ្ចប់ប្រចាំថ្ងៃ» ៨៥៦០ px ក្នុងប្រអប់ ២៦០ px ·
 *    «💵 ចំណូលប្រចាំថ្ងៃ» · «🩺 ពិនិត្យសុខភាព») ➜ Tab រំលងវា ទៅតែប៊ូតុង «បិទ» ➜ អ្នកប្រើក្តារចុចរមូរមើលថ្ងៃចាស់ៗមិនបាន។
 * ⛔ ច្បាប់ ៖ បញ្ជីរមូរបែបនេះជាចំណុច Tab (`tabIndex={0}` + ឈ្មោះ ដូច `TermsGate`) ➜ សញ្ញាព្រួញរមូរវា · ផ្ទាំងបើក ➜ focus មិនលោតទៅវាដោយខ្លួនឯង។
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DailyStatsModal } from '../../../../ZoeW/src/app/components/modals/DailyStatsModal';
import { CollectedStatsModal } from '../../../../ZoeW/src/app/components/modals/CollectedStatsModal';
import { HealthCheckModal } from '../../../../ZoeW/src/app/components/modals/HealthCheckModal';
import { closeModal, openModalHelper } from '../../../../ZoeW/src/ui/modal';
import { byId, mount, step, unmount } from './native/react-harness';

const LISTS = [['dailyStatsModal', 'dailyStatsContainer'], ['collectedStatsModal', 'collectedStatsContainer'], ['healthCheckModal', 'healthCheckList']] as const;

describe('បញ្ជីរមូរក្នុងផ្ទាំង ៖ ក្តារចុចទៅដល់ និងរមូរបាន (A854)', () => {
    beforeAll(() => { mount(<><DailyStatsModal /><CollectedStatsModal /><HealthCheckModal /></>); });
    afterAll(() => unmount());

    for (const [modal, list] of LISTS) {
        it(`⛔ ${list} ៖ ជាចំណុច Tab មានឈ្មោះ · បើកផ្ទាំង ➜ focus មិនលោតទៅវា`, () => {
            step(() => openModalHelper(modal));
            const el = byId(list);
            expect(el.tabIndex).toBe(0);
            expect((el.getAttribute('aria-label') || '').trim()).not.toBe('');
            expect(document.activeElement).not.toBe(el);
            step(() => el.focus());
            expect(document.activeElement).toBe(el);
            step(() => closeModal(modal));
        });
    }
});
