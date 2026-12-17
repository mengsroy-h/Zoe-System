// សាង bundle ZTO Palm សម្រាប់ Supabase Edge Function `zto-order-detail` (Singapore) ពីកូដ Netlify ដដែល
// (`ZoeW/netlify/functions/_shared/zto-palm-edge.cjs` + core + zto-palm*) ➜ `supabase/functions/zto-order-detail/zto-palm-edge.js`
// និង Function ឃ្លាំងតូច `zto-palm-store` (`_shared/zto-palm-store-fn.cjs` តែឯង) ➜ `supabase/functions/zto-palm-store/zto-palm-store-fn.js`។
//   npm --prefix ZoeW run zto:edge          ➜ សរសេរ bundle ថ្មី
//   node …/zto-edge-bundle.mjs --check      ➜ exit 1 បើ bundle ក្នុង repo ចាស់ (អ្នកយាម freshness ប្រើ buildZtoEdgeBundle)
// ⛔ កុំកែ bundle ដោយដៃ ៖ កែកូដ Netlify ហើយសាងម្តងទៀត។
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../../..');
export const ZTO_EDGE_SOURCE = path.join(REPO, 'ZoeW/netlify/functions/_shared/zto-palm-edge.cjs');
export const ZTO_EDGE_PROCESS = path.join(REPO, 'ZoeW/netlify/functions/_shared/zto-palm-edge-process.mjs');
export const ZTO_EDGE_BUNDLE = path.join(REPO, 'supabase/functions/zto-order-detail/zto-palm-edge.js');
export const ZTO_STORE_FN_SOURCE = path.join(REPO, 'ZoeW/netlify/functions/_shared/zto-palm-store-fn.cjs');
export const ZTO_STORE_FN_BUNDLE = path.join(REPO, 'supabase/functions/zto-palm-store/zto-palm-store-fn.js');

export async function buildZtoEdgeBundle() {
    return bundle(ZTO_EDGE_SOURCE, 'createEdgeHandler', true);
}

export async function buildZtoStoreFnBundle() {
    return bundle(ZTO_STORE_FN_SOURCE, 'createStoreFunctionHandler', false);
}

async function bundle(source, name, withProcess) {
    const result = await build({
        stdin: {
            contents: "import entry from " + JSON.stringify(source) + ";\nexport const " + name + " = entry." + name + ";\n",
            resolveDir: REPO,
            sourcefile: 'zto-palm-edge-entry.mjs',
            loader: 'js'
        },
        absWorkingDir: REPO,
        bundle: true,
        write: false,
        format: 'esm',
        platform: 'node',
        target: 'es2022',
        external: ['@netlify/blobs', 'undici'],
        inject: withProcess ? [ZTO_EDGE_PROCESS] : [],
        banner: withProcess ? { js: "import { createRequire as __zoeCreateRequire } from 'node:module';\nconst require = __zoeCreateRequire(import.meta.url);" } : {},
        legalComments: 'none',
        minifyWhitespace: true,
        minifySyntax: false,
        minifyIdentifiers: false,
        keepNames: true,
        charset: 'utf8',
        logLevel: 'silent'
    });
    if (result.errors.length) throw new Error('zto-edge-bundle: ' + result.errors.map((e) => e.text).join('; '));
    return result.outputFiles[0].text;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const outputs = [[ZTO_EDGE_BUNDLE, await buildZtoEdgeBundle()], [ZTO_STORE_FN_BUNDLE, await buildZtoStoreFnBundle()]];
    if (process.argv.includes('--check')) {
        let stale = false;
        for (const [file, text] of outputs) {
            let current = '';
            try { current = readFileSync(file, 'utf8'); } catch (_) {}
            if (current !== text) {
                stale = true;
                console.error('✗ ' + path.relative(REPO, file) + ' ចាស់ ➜ npm --prefix ZoeW run zto:edge');
            }
        }
        if (stale) process.exit(1);
        console.log('✓ zto-palm-edge.js និង zto-palm-store-fn.js ស្មើកូដ Netlify');
    } else {
        for (const [file, text] of outputs) {
            writeFileSync(file, text);
            console.log('✓ សរសេរ ' + path.relative(REPO, file) + ' (' + text.length + ' bytes)');
        }
    }
}
