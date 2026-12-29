import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SlowestFirstSequencer } from './shard-sequencer.mjs';
import { filesOfKind } from './test-kinds.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(ROOT, '../../../ZoeW');
// `ZOEW_TEST_KIND` = code · browser · postgres ➜ រត់តែក្រុមនោះ (`test-kinds.mjs`); ទទេ ➜ តេស្តទាំងអស់
const KIND_FILES = filesOfKind(path.join(ROOT, 'tests'), process.env.ZOEW_TEST_KIND || '');
const include = KIND_FILES ? KIND_FILES.map((file) => path.relative(APP, file).split(path.sep).join('/'))
    : ['../tools/audit-tools/zoew/tests/**/*.test.ts', '../tools/audit-tools/zoew/tests/**/*.test.tsx'];

export default defineConfig({
    root: APP,
    plugins: [react()],
    resolve: { alias: { '@': path.resolve(ROOT, '../../../ZoeW/src') } },
    define: {
        __APP_VERSION__: JSON.stringify('test'),
        __CACHE_VERSION__: JSON.stringify('test'),
        __FCM_CONFIGURED__: JSON.stringify(true),
        __ZTO_PALM_EDGE_ORIGIN__: JSON.stringify('https://zoe-edge-test.supabase.co')
    },
    test: {
        environment: 'happy-dom',
        include,
        globals: true,
        fsModuleCache: false,
        setupFiles: ['../tools/audit-tools/zoew/tests/setup.ts'],
        sequence: { sequencer: SlowestFirstSequencer },
        restoreMocks: true
    }
});
