import { createRequire } from 'node:module';
const require = createRequire('/tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW/package.json');
const ts = require('typescript-eslint');
export default [{
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    languageOptions: { parser: ts.parser, parserOptions: { project: ['/tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW/tsconfig.app.json'], tsconfigRootDir: '/tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW' } },
    plugins: { ts: ts.plugin },
    linterOptions: { reportUnusedDisableDirectives: false },
    rules: { 'ts/no-floating-promises': ['error', { ignoreVoid: false, checkThenables: true }], 'ts/no-misused-promises': ['error', { checksConditionals: true, checksVoidReturn: true }] }
}];
