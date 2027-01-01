import js from '@eslint/js';
import { fileURLToPath } from 'node:url';

import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

const REPO = fileURLToPath(new URL('../', import.meta.url));

const LOCKED_WITH_EMPTY_CATCH = [
    'ZoeW/src/app/behaviors/pull-to-refresh.ts', 'ZoeW/src/app/behaviors/panel-motion.ts',
    'ZoeW/src/features/zto-palm-pull.ts', 'ZoeW/src/features/zto-palm-session.ts',
    'ZoeW/src/services/zto-shop-sweep.ts', 'ZoeW/src/services/zto-sweep-lane.ts'
];
const LOCKED_WITH_DEAD_STORE = [
    'ZoeW/src/features/zto-import-rows.ts', 'ZoeW/src/features/zto-list-fetch.ts', 'ZoeW/src/features/zto-list-sync.ts',
    'ZoeW/src/features/zto-palm-pull.ts', 'ZoeW/src/features/zto-palm-session.ts', 'ZoeW/src/features/zto-signed-sweep.ts',
    'ZoeW/src/services/lookup-request.ts'
];
const WEB_TWIN = ['ZoeW/src/features/sheet-import-write.ts'];
const EMPTY_HANDLER = ':matches(ArrowFunctionExpression, FunctionExpression)[body.type="BlockStatement"][body.body.length=0]';
const QUIET_ONLY = 'use quietly(zone) from src/core/quiet.ts: an empty rejection handler hides the failure';

export default tseslint.config(
    { ignores: ['**/dist/**', '**/dist-audit/**', '**/node_modules/**', '**/public/**', '**/android/**'] },

    {
        basePath: REPO,
        files: ['ZoeW/src/app/**/*.{ts,tsx}', 'ZoeW/src/platform/**/*.ts', 'ZoeW/src/main.tsx', 'ZoeW/src/core/store.ts', 'ZoeW/src/core/dom.ts', 'ZoeW/src/core/lifecycle.ts', 'tools/audit-tools/zoew/tests/**/*.{ts,tsx}'],
        extends: [js.configs.recommended, ...tseslint.configs.recommended],
        languageOptions: { ecmaVersion: 2023, globals: { ...globals.browser, ZoeErrors: 'readonly', XLSX: 'readonly' } },
        plugins: { 'react-hooks': reactHooks },
        rules: {
            ...reactHooks.configs.recommended.rules,
            '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
            'no-empty': ['error', { allowEmptyCatch: true }]
        }
    },

    {
        basePath: REPO,
        files: ['tools/audit-tools/zoew/tests/**/*.{ts,tsx}'],
        rules: { '@typescript-eslint/no-explicit-any': 'off' }
    },

    {
        basePath: REPO,
        files: ['ZoeW/src/core/**/*.ts', 'ZoeW/src/domain/**/*.ts', 'ZoeW/src/features/**/*.ts', 'ZoeW/src/services/**/*.ts', 'ZoeW/src/ui/**/*.ts'],
        extends: [js.configs.recommended, ...tseslint.configs.recommended],
        languageOptions: { ecmaVersion: 2023, globals: { ...globals.browser, ZoeErrors: 'readonly', ZoeLicense: 'readonly', XLSX: 'readonly', ZXingWASM: 'readonly', Sentry: 'readonly', BarcodeDetector: 'readonly' } },
        rules: {
            '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }],
            'prefer-const': ['error', { ignoreReadBeforeAssign: true }],
            'no-empty': 'off',
            'no-control-regex': 'off',
            'preserve-caught-error': 'off',
            'no-redeclare': 'error',
            'no-dupe-keys': 'error',
            'no-fallthrough': 'error',
            'no-debugger': 'error',
            'no-unreachable': 'error'
        }
    },

    {
        basePath: REPO,
        files: ['ZoeW/src/app/components/history/HistoryTableBody.tsx'],
        rules: { 'react-hooks/incompatible-library': 'off' }
    },

    {
        basePath: REPO,
        files: ['ZoeW/src/app/behaviors/**/*.ts'],
        languageOptions: { globals: { ZoeLicense: 'readonly' } }
    },

    {
        basePath: REPO,
        files: ['ZoeW/src/sw/**/*.ts'],
        extends: [js.configs.recommended, ...tseslint.configs.recommended],
        languageOptions: { ecmaVersion: 2023, globals: globals.serviceworker },
        rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }] }
    },

    {
        basePath: REPO,
        files: ['ZoeW/src/**/*.{ts,tsx}'],
        ignores: ['**/*.d.ts', ...LOCKED_WITH_EMPTY_CATCH],
        rules: {
            'no-empty': ['error', { allowEmptyCatch: false }],
            'no-restricted-syntax': ['error',
                { selector: `CallExpression[callee.property.name="catch"] > ${EMPTY_HANDLER}.arguments:nth-child(1)`, message: QUIET_ONLY },
                { selector: `CallExpression[callee.property.name="then"] > ${EMPTY_HANDLER}.arguments:nth-child(2)`, message: QUIET_ONLY }
            ]
        }
    },

    {
        basePath: REPO,
        files: LOCKED_WITH_EMPTY_CATCH,
        rules: { 'no-empty': 'off' }
    },

    {
        basePath: REPO,
        files: LOCKED_WITH_DEAD_STORE,
        rules: { 'no-useless-assignment': 'off' }
    },

    {
        basePath: REPO,
        files: WEB_TWIN,
        rules: { 'no-var': 'off', 'prefer-const': 'off' }
    },

    {
        basePath: REPO,
        files: ['ZoeW/scripts/**/*.mjs', 'tools/audit-tools/zoew/scripts/**/*.mjs', 'tools/audit-tools/zoew/prepare-dependencies.mjs'],
        extends: [js.configs.recommended],
        languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.node, ...globals.browser } },
        rules: { 'no-empty': 'off', 'no-useless-escape': 'off', 'no-unused-vars': ['warn', { argsIgnorePattern: '^_', caughtErrors: 'none' }] }
    },

    {
        basePath: REPO,
        files: ['ZoeW/tools/**/*.cjs'],
        extends: [js.configs.recommended],
        languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } },
        linterOptions: { reportUnusedDisableDirectives: false },
        rules: { 'no-empty': 'off', 'no-unused-vars': ['warn', { argsIgnorePattern: '^_', caughtErrors: 'none' }] }
    },

    {
        basePath: REPO,
        files: ['ZoeW/vite.config.mts', 'tools/audit-tools/zoew/vitest.config.mts', 'ZoeW/capacitor.config.ts'],
        extends: [js.configs.recommended, ...tseslint.configs.recommended],
        languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.node } },
        rules: { '@typescript-eslint/no-explicit-any': 'off' }
    }
);
