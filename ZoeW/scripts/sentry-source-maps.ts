import type { Plugin, PluginOption } from 'vite';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

type BuildEnv = Record<string, string | undefined>;

export interface SentryUpload {
    authToken: string;
    org: string;
    project: string;
    release: string;
}

const SENTRY_ORG = 'zoew';
const SENTRY_PROJECT = 'javascript-react';

export function sentryUploadForBuild(env: BuildEnv, version: string): SentryUpload | null {
    const authToken = (env.SENTRY_AUTH_TOKEN || '').trim();
    if (!authToken || env.VITE_EXPOSE_GLOBALS === '1') return null;
    return {
        authToken,
        org: (env.SENTRY_ORG || '').trim() || SENTRY_ORG,
        project: (env.SENTRY_PROJECT || '').trim() || SENTRY_PROJECT,
        release: 'zoew@' + version
    };
}

export function removeSourceMaps(dir: string): string[] {
    if (!existsSync(dir)) return [];
    const maps = readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith('.map'))
        .map((entry) => path.join(entry.parentPath, entry.name));
    for (const file of maps) rmSync(file, { force: true });
    return maps;
}

function sourceMapSweepPlugin(): Plugin {
    let outDir = '';
    return {
        name: 'zoew-source-map-sweep',
        apply: 'build',
        enforce: 'post',
        configResolved(config) {
            outDir = path.resolve(config.root, config.build.outDir);
        },
        closeBundle: {
            order: 'pre',
            sequential: true,
            handler() {
                const left = removeSourceMaps(outDir);
                if (left.length) this.warn('លុប source map ' + left.length + ' ដែលនៅសល់ក្នុង ' + outDir);
            }
        }
    };
}

function warnUploadSkipped(error: unknown) {
    console.warn('Sentry ៖ ផ្ញើ source map មិនបាន (build បន្ត) ៖ ' + (error instanceof Error ? error.message : String(error)));
}

async function sentryUploadPlugin(upload: SentryUpload): Promise<Plugin[]> {
    try {
        process.env.SENTRY_CLI_NO_TELEMETRY = '1';
        const { sentryVitePlugin } = await import('@sentry/vite-plugin');
        return sentryVitePlugin({
            authToken: upload.authToken,
            org: upload.org,
            project: upload.project,
            telemetry: false,
            release: { name: upload.release, inject: false, create: false, finalize: false, setCommits: false },
            sourcemaps: { delete: true },
            errorHandler: warnUploadSkipped
        });
    } catch (error) {
        warnUploadSkipped(error);
        return [];
    }
}

export function sentrySourceMapPlugins(upload: SentryUpload | null): PluginOption[] {
    return upload ? [sentryUploadPlugin(upload), sourceMapSweepPlugin()] : [];
}
