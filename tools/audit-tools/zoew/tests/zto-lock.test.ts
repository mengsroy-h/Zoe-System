/**
 * ⛔ សោ ZTO (សំណើម្ចាស់គម្រោង ៖ «ZTO សំខាន់ · បើវាលែងមានបញ្ហា ចាក់សោវា ដើម្បីកុំឲ្យ session ក្រោយកែវាទៀត»)។
 *
 * ឯកសារខាងក្រោមឆ្លងការផ្ទៀងផ្ទាត់ ២ ជុំ (race · ចន្លោះ · ស្ទួន) ហើយមានអ្នកយាមឥរិយាបថរួច ៖ `zto-list-sync-test` ·
 * `zto-sync-banner-test` · `tests/zto-signed-sync.test.tsx`។ តេស្តនេះចាក់សោ **អត្ថបទពិត** របស់វា ៖
 * ការកែមួយតួអក្សរ ➜ ធ្លាក់ ➜ session ដែលកែដោយមិនដឹង (refactor · «កែលម្អ» តាមការសង្ស័យ) ត្រូវឈប់ ហើយសួរម្ចាស់គម្រោងជាមុន។
 *
 * ⛔ ផ្លូវកែត្រឹមត្រូវ (CLAUDE.md «Locked zone — ZTO») ៖
 *   ១. មានសំណើ **ផ្ទាល់** ពីម្ចាស់គម្រោងឲ្យកែ ZTO (ឬរបាយការណ៍កំហុសពិតពីគាត់) — ⛔ មិនមែនការសង្ស័យ ឬការអានកូដ
 *   ២. សរសេរអ្នកយាមដែលធ្លាក់លើកូដមុនកែ ➜ កែ ➜ អ្នកយាម ZTO ទាំងអស់ខាងលើត្រូវបៃតង
 *   ៣. ធ្វើបច្ចុប្បន្នភាព `LOCK` ខាងក្រោម (sha256 ដែលតេស្តបង្ហាញពេលធ្លាក់) + `docs/HISTORY.md` ៖ សំណើរបស់ម្ចាស់គម្រោង · ហេតុផល
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const APP = path.resolve(__dirname, '../../../../ZoeW');

const LOCK: Record<string, string> = {
    'src/features/zto-palm-login.ts': 'fa578d8085614cc57b31c5aca88832c245a957583ae86fb0dc0b931f15292250',
    'netlify/functions/_shared/zto-palm.js': '1cad745d87549963e22a1b6ba4cf7025c52d4da1a38e070dfc70a4d63a2cd323',
    'netlify/functions/_shared/zto-order-detail-core.cjs': '66aad0900df862fa96b93e848f9bc0086b17b5d32901a8ffc2c4a6c145d49985',
    'netlify/functions/zto-order-detail.mjs': '4d04fb7f59cecf411b3c2d697e0d8f568a3f666191271ff9996b60f175a99bca',
    'src/features/zto-list-sync.ts': '4e759e94c24c6656b147d1fd5cb65c7f5c4ad7479f943b458e100026f1f0b01b',
    'src/features/zto-status.ts': 'f5a4731cf55421524e467d070c3fda16c8a752962c936e0dd53a00e3e1e2195c',
    'src/features/zto-palm-session.ts': 'c072d3df322fecfa31fa649b23f7f17d6bdba0e106616e7665e388c8b4ace13c',
    'src/features/zto-list-model.ts': '816f90f48a812201b07c05a337249a26f6f8765e35895d973822475657eb537d',
    'src/features/zto-list-fetch.ts': '04c07569e0b26e07a0024655777bd16fbe213c5b506fba3e45c4e8132f3c41c3',
    'src/features/zto-list-import.ts': '4732833d0d749e75b83dc4746013b519bd46b3086eca738d63c17d20d7e62868',
    'src/features/zto-import-rows.ts': 'a0b71755d905d07d5d80c74f9037bc53e212bcc7f813cf915f2090cb7eef2826',
    'src/features/zto-import-preview.ts': 'f032a3d6ff5828f279e4b7adfaf01b1a11b7127a485a1b4609a594426e9953c9',
    'src/features/zto-import-text.ts': '588acbcb86106e7bae6d45d56ce427d494333e89fe01315b38379e627d901182',
    'src/features/zto-palm-pull.ts': 'a83b156829ce22270e10436747f8d35e25dc215a1082642ceb5137e8ac891d01',
    'src/features/zto-palm-lap.ts': '3a12ff1d497c86366bf5eb2a4c91c475af966da0a30afafbfd7947887471be1a',
    'src/features/zto-palm-waits.ts': '2800e9192dee79c7ad71cc8f33ff2030b9069dddf053e7114c30b888e34b6bf9',
    'src/features/zto-signed-hold.ts': '604ba73b178c4dacc42ab640ea80522c2ecd64fa279f86e9331c7b3ea506b84e',
    'src/features/zto-status-queue.ts': '0448e46db5f6371dff4da28ad4900f156c45eaba42539e15fcb4c45df45b4570',
    'src/features/zto-signed-sweep.ts': 'a7a3c59bf4cb0d80e48b81ea55d9550bcd40b1177ee1ea1d9e408848cb986066',
    'src/features/zto-status-work.ts': '0c2c9b50a106be7860b40240e64a78830ea997ec236eaa00040f68234dd6db05',
    'src/features/zto-returned-standing.ts': 'b9ba44909d87c1d74845374aaeec9d620e7d19f6385a719aee4d18d35aa5723c',
    'src/features/zto-status-reset.ts': 'c0ce56c0d3ea2a6d7c531bbcbb386a06103f802de21dd5c70fa6bad03cec5d70',
    'src/features/zto-sync-bar.ts': 'e00425cbe380c4215185c3b4cc2011a04948dec0a020e26e946c019c672f26f2',
    'src/features/zto-switches.ts': '014aeb4c37355ef0f262bdd8ef42419ac25157482e04d1ce0ca3c40a1ecf7028',
    'src/features/code128.ts': '3f952243ecb42cd009d6022adbef1c4f59a8a9e0d84bdece70b3e9990d9259a9',
    'src/features/auto-lookup-state.ts': '64e4bc1b325f3e25e13a9b17e82869cb3a95e4e1203548c35f05a9db042bc9d3',
    'src/features/lookup-answer-text.ts': 'c2eca6fa9a4179b19938ac03029baf91c37cf34c5994ae8e7186f9f390d45eb2',
    'src/features/customer-table-timing.ts': 'dbb578c7b01c63d46a9d6ad507180b0da604e64855b9a83ed8d42f57784bb42e',
    'src/services/zto-verdicts.ts': 'd42cf84914ee83745133ef888b8d647288bf1965d0b73dc5fb0ce15983af6234',
    'src/services/lookup-request.ts': '0188b6176c1d4bca3b71b7503917b3195369e4e5247fd714dab0876cfe816ef8',
    'src/services/zto-shop-sweep.ts': 'aa1a5573dad6589a56a83c2b32927a7406df11a3ca2136c8cef513167bf29730',
    'src/services/zto-sweep-lane.ts': 'dc0163b036a24dd2b3ec895d483f61c92f2bd7e8bec007cae133cdbca1c8c084',
    'src/features/auto-lookup.ts': 'ef52121d300da239946a7adbbc79d7b2bc8cc71e4f043aac7e4804c4e2f8800b',
    'src/features/lookup-api.ts': 'ca917e6872d1acb2e02ca7e66e333dae4e59906ca1f3164a91912c907385bff6',
    'src/app/components/zto/model.ts': 'a04293e2b2f8c787dbe76460de6f7c614c4e113f9bd6261790be0c09c097b353',
    'src/app/components/zto/ZtoListSyncBody.tsx': '536788294eb906579ae4a37b0f2956cba6f577690556c2de91e63704c847050e',
    'src/app/components/modals/ZtoListSyncModal.tsx': 'c9d3c9bc49ac2d133ffefed161039040563994d4c0190a634e7bdb44cb2eb08e'
};

function lockedFingerprint(rel: string): string {
    const text = readFileSync(path.join(APP, rel), 'utf8').replace(/\r\n?/g, '\n');
    return createHash('sha256').update(text).digest('hex');
}

describe('⛔ សោ ZTO ៖ ឯកសារដែលផ្ទៀងផ្ទាត់រួច មិនត្រូវប្រែដោយគ្មានសំណើម្ចាស់គម្រោង', () => {
    it('ជាន់អប្បបរមា ៖ បញ្ជីសោមានឯកសារ ZTO ពិត (Function · ទាញបញ្ជី · ស្ថានភាព/បិទតាម ZTO · ប្រអប់)', () => {
        const files = Object.keys(LOCK);
        expect(files.length).toBeGreaterThanOrEqual(6);
        expect(files).toContain('netlify/functions/_shared/zto-order-detail-core.cjs');
        expect(files).toContain('netlify/functions/zto-order-detail.mjs');
        expect(files.filter((rel) => !existsSync(path.join(APP, rel)))).toEqual([]);
        expect(files.every((rel) => /^[0-9a-f]{64}$/.test(LOCK[rel]))).toBe(true);
    });

    for (const rel of Object.keys(LOCK)) {
        it('⛔ ' + rel + ' ដូចកំណែដែលចាក់សោ', () => {
            const actual = existsSync(path.join(APP, rel)) ? lockedFingerprint(rel) : 'missing';
            expect(actual, '⛔ តំបន់ ZTO ចាក់សោ (CLAUDE.md «Locked zone — ZTO») ៖ កែតែពេលម្ចាស់គម្រោងស្នើផ្ទាល់ ➜ អ្នកយាម ZTO បៃតង ➜ '
                + 'ដាក់ sha256 ថ្មីនេះក្នុង LOCK + កត់សំណើ/ហេតុផលក្នុង docs/HISTORY.md').toBe(LOCK[rel]);
        });
    }

    it('ទិសផ្ទុយ ៖ ការកែមួយតួអក្សរប្តូរស្នាមម្រាមដៃ (សោវាស់ការប្រែពិត)', () => {
        const rel = 'src/features/zto-signed-sweep.ts';
        const text = readFileSync(path.join(APP, rel), 'utf8').replace(/\r\n?/g, '\n');
        const mutated = createHash('sha256').update(text.replace('ZTO_STATUS_SWEEP_BATCH = 10', 'ZTO_STATUS_SWEEP_BATCH = 11')).digest('hex');
        expect(text).toContain('ZTO_STATUS_SWEEP_BATCH = 10');
        expect(mutated).not.toBe(LOCK[rel]);
    });

    it('ទិសផ្ទុយ ៖ CRLF (checkout លើ Windows) មិនបំបែកសោ', () => {
        const rel = 'src/app/components/zto/model.ts';
        const text = readFileSync(path.join(APP, rel), 'utf8').replace(/\r\n?/g, '\n');
        const crlf = text.replace(/\n/g, '\r\n').replace(/\r\n?/g, '\n');
        expect(createHash('sha256').update(crlf).digest('hex')).toBe(LOCK[rel]);
    });
});
