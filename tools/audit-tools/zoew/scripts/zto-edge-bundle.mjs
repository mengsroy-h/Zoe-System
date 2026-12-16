// សាង bundle ZTO Palm សម្រាប់ Supabase Edge Function `zto-order-detail` (Singapore) ពីកូដ Netlify ដដែល
// (`ZoeW/netlify/functions/_shared/zto-palm-edge.cjs` + core + zto-palm*) ➜ `supabase/functions/zto-order-detail/zto-palm-edge.js`។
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

export async function buildZtoEdgeBundle() {
    const result = await build({
        stdin: {
            contents: "import edge from " + JSON.stringify(ZTO_EDGE_SOURCE) + ";\nexport const createEdgeHandler = edge.createEdgeHandler;\n",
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
        inject: [ZTO_EDGE_PROCESS],
        banner: { js: "import { createRequire as __zoeCreateRequire } from 'node:module';\nconst require = __zoeCreateRequire(import.meta.url);" },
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
    const text = await buildZtoEdgeBundle();
    if (process.argv.includes('--check')) {
        let current = '';
        try { current = readFileSync(ZTO_EDGE_BUNDLE, 'utf8'); } catch (_) {}
        if (current !== text) {
            console.error('✗ supabase/functions/zto-order-detail/zto-palm-edge.js ចាស់ ➜ npm --prefix ZoeW run zto:edge');
            process.exit(1);
        }
        console.log('✓ zto-palm-edge.js ស្មើកូដ Netlify');
    } else {
        writeFileSync(ZTO_EDGE_BUNDLE, text);
        console.log('✓ សរសេរ ' + path.relative(REPO, ZTO_EDGE_BUNDLE) + ' (' + text.length + ' bytes)');
    }
}
