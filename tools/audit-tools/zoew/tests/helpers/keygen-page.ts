import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { parse } from 'acorn';
import { vi } from 'vitest';

const ROOT = resolve(__dirname, '../../../../..');
const page = readFileSync(resolve(ROOT, 'ZoeKeyGen/index.html'), 'utf8');
const source = readFileSync(resolve(ROOT, 'ZoeKeyGen/app.js'), 'utf8');
// The whole shipped runtime (every declaration, no name list); only the start-up statements are left out.
const runtime = (parse(source, { ecmaVersion: 'latest' }) as any).body
    .filter((n: any) => n.type === 'FunctionDeclaration' || n.type === 'VariableDeclaration')
    .map((n: any) => source.slice(n.start, n.end)).join('\n');

export function mountKeygenPage(extra: Record<string, unknown> = {}) {
    document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(page)![1].replace(/<script\b[\s\S]*?<\/script>/g, '');
    localStorage.clear(); sessionStorage.clear();
    const copied: string[] = [];
    const ctx = createContext({ window, document, localStorage, sessionStorage, console, URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, Uint8Array, btoa, atob,
        crypto: globalThis.crypto, performance, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
        navigator: { onLine: true, clipboard: { writeText: async (text: string) => { copied.push(text); } } }, location: { href: 'https://keygen.example/' },
        history, alert: vi.fn(), confirm: () => true, fetch: vi.fn(async () => { throw new Error('offline'); }), matchMedia: () => ({ matches: false, addEventListener() {} }), ...extra });
    const run = (code: string) => runInContext(code, ctx);
    run(runtime);
    return { ctx: ctx as any, run, copied };
}
