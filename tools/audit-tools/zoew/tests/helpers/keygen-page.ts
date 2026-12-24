import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { parse } from 'acorn';
import { vi } from 'vitest';

const ROOT = resolve(__dirname, '../../../../..');
const page = readFileSync(resolve(ROOT, 'ZoeKeyGen/index.html'), 'utf8');
const source = readFileSync(resolve(ROOT, 'ZoeKeyGen/app.js'), 'utf8');
// The whole shipped runtime (every declaration, no name list); only the start-up statements are left out.
const program = (parse(source, { ecmaVersion: 'latest' }) as any).body;
const text = (kinds: string[]) => program.filter((n: any) => kinds.includes(n.type)).map((n: any) => source.slice(n.start, n.end));
const runtime = text(['FunctionDeclaration', 'VariableDeclaration']).join('\n');
const startup = text(['ExpressionStatement']);

export function mountKeygenPage(extra: Record<string, unknown> = {}) {
    document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(page)![1].replace(/<script\b[\s\S]*?<\/script>/g, '');
    localStorage.clear(); sessionStorage.clear();
    const copied: string[] = [];
    const ctx = createContext({ window, document, localStorage, sessionStorage, console, URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, Uint8Array, btoa, atob,
        crypto: globalThis.crypto, performance, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
        navigator: { onLine: true, clipboard: { writeText: async (text: string) => { copied.push(text); } } }, location: { href: 'https://keygen.example/' },
        history, alert: vi.fn(), confirm: () => true, fetch: vi.fn(async () => { throw new Error('offline'); }), matchMedia: () => ({ matches: false, addEventListener() {} }), ...extra });
    // Scripts of the real page read these window globals by bare name.
    for (const name of ['ZoeLicense', 'ZoeErrors']) if (!(name in ctx)) Object.defineProperty(ctx, name, { configurable: true, get: () => (window as any)[name] });
    const run = (code: string) => runInContext(code, ctx);
    run(runtime);
    // The start-up statements, then the browser events that open the page. Listeners on document/window outlive a test ➜ `stop()` removes them.
    const start = () => {
        const undo: Array<() => void> = [];
        for (const target of [document, window] as any[]) {
            const add = target.addEventListener;
            target.addEventListener = (type: string, listener: any, options?: any) => {
                undo.push(() => target.removeEventListener(type, listener, options));
                add.call(target, type, listener, options);
            };
            undo.push(() => { target.addEventListener = add; });
        }
        // A classic script puts its functions on `window`; the page's own click delegation looks them up there.
        for (const name of run('ACTION_ALLOWLIST') as string[]) {
            (window as any)[name] = (...args: unknown[]) => (ctx as any)[name](...args);
            undo.push(() => { delete (window as any)[name]; });
        }
        startup.forEach(run);
        document.dispatchEvent(new Event('DOMContentLoaded'));
        window.dispatchEvent(new Event('load'));
        return () => undo.splice(0).reverse().forEach((step) => step());
    };
    return { ctx: ctx as any, run, copied, start };
}
