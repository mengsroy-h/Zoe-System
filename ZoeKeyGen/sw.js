const CACHE_VERSION = 'zoekeygen-v177';

const CORE_SHELL = [
    './',
    './index.html',
    './style.css',
    './app.js',
    './boot-flags.js',
    './firebase-loader.js',
    './license-verify.js',
    './license-seat-config.js',
    './license-seat-client.js',
    './error-reporting.js',
    './qrcode.js',
    './icon-192.png'
];

const OPTIONAL_SHELL = [
    './manifest.json',
    './icon-512.png'
];

const FRESH = 'no-cache';

const SHELL_PATHS = new Set(
    CORE_SHELL.concat(OPTIONAL_SHELL).map((url) => new URL(url, self.location.href).pathname)
);

const OPTIONAL_INSTALL_TIMEOUT_MS = 20000;

function addOptionalShell(cache, url) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const request = new Request(url, controller ? { cache: FRESH, signal: controller.signal } : { cache: FRESH });
    return new Promise((resolve) => {
        const timer = setTimeout(() => {
            if (controller) { try { controller.abort(); } catch (e) {} }
            resolve();
        }, OPTIONAL_INSTALL_TIMEOUT_MS);
        cache.add(request).then(() => cache.match(url)).then((response) => {
            if (response && !responseFitsKey(url, response)) return cache.delete(url).then(() => undefined);
        }).catch(() => {}).then(() => {
            clearTimeout(timer);
            resolve();
        });
    });
}

function shellEntriesFit(cache, urls) {
    return Promise.all(urls.map((url) => cache.match(url).then((response) => {
        if (response && !responseFitsKey(url, response)) throw new TypeError('Shell deploy changed during install: ' + url);
    }))).then(() => undefined);
}

const INSTALL_DEPLOY_CHECK_TIMEOUT_MS = 10000;

function deployUnchangedDuringInstall() {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const versionPattern = new RegExp('["\']' + CACHE_VERSION.replace(/\d+$/, '') + '\\d+["\']', 'g');
    return new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            if (controller) { try { controller.abort(); } catch (e) {} }
            resolve();
        }, INSTALL_DEPLOY_CHECK_TIMEOUT_MS);
        Promise.resolve().then(() => fetch(self.location.href, controller ? { cache: 'no-cache', signal: controller.signal } : { cache: 'no-cache' }))
            .then((response) => (response && response.ok && !response.redirected ? response.text() : ''))
            .then((text) => {
                const versions = (text.match(versionPattern) || []).map((literal) => literal.slice(1, -1));
                return versions.length > 0 && versions.indexOf(CACHE_VERSION) === -1;
            }, () => false)
            .then((changed) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                if (changed) reject(new TypeError('Deploy changed during install: ' + CACHE_VERSION));
                else resolve();
            });
    });
}

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_VERSION)
            .then((cache) => cache.addAll(CORE_SHELL.map((url) => new Request(url, { cache: FRESH })))
                .then(() => shellEntriesFit(cache, CORE_SHELL))
                .then(() => Promise.all(OPTIONAL_SHELL.map((url) => addOptionalShell(cache, url)))))
            .then(() => deployUnchangedDuringInstall())
            .then(() => self.skipWaiting())
            .catch((err) => (typeof caches.delete === 'function' ? caches.delete(CACHE_VERSION).catch(() => {}) : Promise.resolve()).then(() => Promise.reject(err)))
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((key) => key.startsWith('zoekeygen-') && key !== CACHE_VERSION).map((key) => caches.delete(key)))
        ).catch(() => {}).then(() => self.clients.claim())
    );
});

function responseFitsKey(cacheKey, response) {
    if (typeof cacheKey !== 'string' || /\.html$/i.test(cacheKey) || /\/$/.test(cacheKey)) return true;
    let type;
    try {
        type = String(response.headers.get('content-type') || '');
    } catch (e) {
        return true;
    }
    return !/^\s*text\/html\b/i.test(type);
}

function cacheKeyFor(request) {
    if (request.mode === 'navigate') return './index.html';
    const url = new URL(request.url);
    return SHELL_PATHS.has(url.pathname) ? url.pathname : request;
}

function linkIsFrugal() {
    const link = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!link) return false;
    if (link.saveData === true) return true;
    const type = String(link.effectiveType || '');
    return type === 'slow-2g' || type === '2g';
}

const REVALIDATE_TIMEOUT_MS = 6000;
const REVALIDATE_MAX_IN_FLIGHT = 3;
const revalidateInFlight = new Set();

const DEPLOY_CHECK_TTL_MS = 60000;
let shellArrivals = 0;
let deployCheck = null;

function noteShellArrival() {
    shellArrivals += 1;
    return shellArrivals;
}

function shellDeployIsCurrent(arrival) {
    const now = Date.now();
    if (deployCheck && deployCheck.after >= arrival && now >= deployCheck.at && now - deployCheck.at < DEPLOY_CHECK_TTL_MS)
        return deployCheck.current;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const markers = ["'" + CACHE_VERSION + "'", '"' + CACHE_VERSION + '"'];
    const current = new Promise((resolve) => {
        let settled = false;
        const finish = (same) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            resolve(same);
        };
        const timer = setTimeout(() => {
            finish(false);
            if (controller) {
                try {
                    controller.abort();
                }
                catch (e) { }
            }
        }, REVALIDATE_TIMEOUT_MS);
        Promise.resolve().then(() => fetch(self.location.href, controller ? { signal: controller.signal, cache: 'no-cache' } : { cache: 'no-cache' }))
            .then((response) => (!settled && response && response.ok ? response.text() : ''))
            .then((text) => finish(markers.some((marker) => text.indexOf(marker) !== -1)), () => finish(false));
    });
    deployCheck = { at: now, after: shellArrivals, current };
    return current;
}

function revalidateShell(cache, request, cacheKey) {
    if (navigator.onLine === false)
        return Promise.resolve();
    if (linkIsFrugal())
        return Promise.resolve();
    const key = typeof cacheKey === 'string' ? cacheKey : request.url;
    if (/\.(?:html|js|css|wasm)$/i.test(key) || /\/$/.test(key))
        return Promise.resolve();
    if (revalidateInFlight.has(key))
        return Promise.resolve();
    if (revalidateInFlight.size >= REVALIDATE_MAX_IN_FLIGHT)
        return Promise.resolve();
    revalidateInFlight.add(key);
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    return new Promise((resolve) => {
        let released = false;
        const release = () => {
            if (released) return;
            released = true;
            clearTimeout(timer);
            revalidateInFlight.delete(key);
            resolve();
        };
        const timer = setTimeout(() => {
            release();
            if (controller) {
                try {
                    controller.abort();
                }
                catch (e) { }
            }
        }, REVALIDATE_TIMEOUT_MS);
        const target = typeof cacheKey === 'string' ? cacheKey : request;
        fetch(target, controller ? { signal: controller.signal, cache: 'no-cache' } : { cache: 'no-cache' }).then((response) => {
            if (released || !response || !response.ok || response.redirected || !responseFitsKey(cacheKey, response))
                return;
            return shellDeployIsCurrent(noteShellArrival()).then((current) => {
                if (!current || released)
                    return;
                return cache.put(cacheKey, response.clone());
            });
        }).then(release, release);
    });
}

const NETWORK_TIMEOUT_MS = 20000;

function timedFetch(request, options) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const sourceSignal = (options && options.signal) || (request && request.signal) || null;
    const opts = controller ? Object.assign({}, options || {}, { signal: controller.signal }) : options;
    return new Promise((resolve, reject) => {
        let settled = false;
        let timer = null;
        const stop = () => {
            if (timer !== null) {
                clearTimeout(timer);
                timer = null;
            }
            if (sourceSignal && typeof sourceSignal.removeEventListener === 'function') {
                sourceSignal.removeEventListener('abort', abortFromSource);
            }
        };
        const abortFromSource = () => {
            if (settled) return;
            settled = true;
            if (controller) { try { controller.abort(); } catch (e) {} }
            stop();
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
        };
        if (sourceSignal && typeof sourceSignal.addEventListener === 'function') {
            if (sourceSignal.aborted) {
                abortFromSource();
                return;
            }
            sourceSignal.addEventListener('abort', abortFromSource, { once: true });
        }
        timer = setTimeout(() => {
            timer = null;
            if (settled) return;
            settled = true;
            if (controller) { try { controller.abort(); } catch (e) {} }
            stop();
            const err = new Error('Network timed out');
            err.name = 'AbortError';
            reject(err);
        }, NETWORK_TIMEOUT_MS);
        fetch(request, opts).then((response) => {
            if (settled) return;
            settled = true;
            stop();
            resolve(response);
        }, (err) => {
            if (settled) return;
            settled = true;
            stop();
            reject(err);
        });
    });
}

function networkOnly(request, options) {
    return timedFetch(request, options).then((response) => response || Response.error(), () => Response.error());
}

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    const cacheKey = cacheKeyFor(request);
    const isShell = typeof cacheKey === 'string';
    const networkTarget = request.mode === 'navigate' ? cacheKey : request;
    const networkOptions = request.mode === 'navigate'
        ? { signal: request.signal, cache: FRESH }
        : (isShell ? { cache: FRESH } : undefined);

    event.respondWith(
        caches.open(CACHE_VERSION).then((cache) =>
            cache.match(cacheKey).then((cached) => {
                if (cached && isShell) {
                    try { event.waitUntil(revalidateShell(cache, request, cacheKey)); }
                    catch (e) { revalidateShell(cache, request, cacheKey); }
                    return cached;
                }

                const networkFetch = timedFetch(networkTarget, networkOptions)
                    .then((response) => {
                        if (isShell && response && response.ok && !response.redirected && responseFitsKey(cacheKey, response)) {
                            const copy = response.clone();
                            const store = shellDeployIsCurrent(noteShellArrival()).then((current) => (current ? cache.put(cacheKey, copy) : undefined)).catch(() => {});
                            try { event.waitUntil(store); } catch (e) {}
                        }
                        return response;
                    })
                    .catch(() => null);

                if (!cached) {
                    return networkFetch.then((response) => {
                        if (response) return response;
                        if (request.mode !== 'navigate') return Response.error();
                        return cache.match('./index.html').then((fallback) => fallback || Response.error(), () => Response.error());
                    });
                }

                return Promise.race([
                    networkFetch.then((response) => response || cached),
                    new Promise((resolve) => setTimeout(() => resolve(cached), 3000))
                ]);
            }, () => networkOnly(networkTarget, networkOptions))
        ).catch(() => networkOnly(networkTarget, networkOptions))
    );
});
