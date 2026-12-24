// Temporary QA lab: serve the app's real web fonts (Kantumruy Pro, Inter) from this folder, because the lab has no internet. Never merged.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fonts');
const HEAD = { 'Access-Control-Allow-Origin': '*' };
export const served = { css: 0, font: 0, missing: [] };
export async function serveFont(route, url) {
    if (process.env.LAB_NO_FONTS === '1') return false;
    if (url.startsWith('https://fonts.googleapis.com/')) { served.css++; await route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', headers: HEAD, body: fs.readFileSync(path.join(DIR, 'fonts.css')) }); return true; }
    if (!url.startsWith('https://fonts.gstatic.com/')) return false;
    const file = path.join(DIR, url.replace('https://fonts.gstatic.com/', '').replace(/\//g, '_'));
    if (!fs.existsSync(file)) { served.missing.push(url); return false; }
    served.font++; await route.fulfill({ status: 200, contentType: 'font/woff2', headers: HEAD, body: fs.readFileSync(file) }); return true;
}
