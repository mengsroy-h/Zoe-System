/**
 * ⛔ សំណើម្ចាស់គម្រោង (ការចុះឈ្មោះ និងដាក់ API Lookup ងាយ សូម្បីអ្នកមិនសូវយល់បច្ចេកវិទ្យា) ៖ ZoeKeyGen ➜ «🎟️ កូដអញ្ជើញ»
 *    ➜ «➕ ភ្ជាប់ ZTO ក្នុង Link ដដែល» ៖ Link តែមួយ = ហាង Supabase + កូដអញ្ជើញ + ZTO (សោភ្ជាប់ ZoeW រុំដោយកូដ ១៦ តួ)។
 * ១. កូដពិតរបស់ ZoeKeyGen (ស្រង់ពី app.js) ➜ Link ដែល ZoeW ពិត decode · normalize · ស្រាយបានដោយកូដ ១៦ តួ
 * ២. Palm ➜ `enabled: false` (រង់ចាំ Login ZTO) · Cookie ➜ `enabled: true` · ចងហាង (`shop` = URL Supabase + # + id ហាង)
 * ៣. ⛔ សោមិននៅក្នុង Link/QR ជាអក្សរធម្មតា · ប្រអប់សោទទេភ្លាម · កូដខុស ➜ ស្រាយមិនបាន
 * ៤. ⛔ Session Admin ប្តូរ ឬកូដអញ្ជើញថ្មីខណៈអ៊ិនគ្រីប ➜ មិនសរសេរ Link · គ្មានសោ ឬ Base URL ➜ alert មិនបង្កើត
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import { parse } from 'acorn';
import { describe, expect, it, vi } from 'vitest';
import { decryptSetupLookup, normalizeSetupLookup } from '../../../../ZoeW/src/services/setup-lookup';
import { decodeSetupPayload } from '../../../../ZoeW/src/features/config';

const source = readFileSync(resolve(__dirname, '../../../..', 'ZoeKeyGen/app.js'), 'utf8');
const ast: any = parse(source, { ecmaVersion: 'latest' });
const names = new Set(['sbInviteAddZto', 'renderSbInviteResult', 'sbInputValue']);
const functions = ast.body.filter((n: any) => n.type === 'FunctionDeclaration' && (names.has(n.id.name) || /^(lookupSetup|encryptSetupLookup)/.test(n.id.name)));
const consts = ast.body.filter((n: any) => n.type === 'VariableDeclaration' && n.declarations.some((d: any) => d.id.name === 'SB_INVITE_ZTO_PATH'));
const extracted = [...consts, ...functions].map((n: any) => source.slice(n.start, n.end)).join('\n') + '\nthis.SB_INVITE_ZTO_PATH = SB_INVITE_ZTO_PATH;';
const PROXY_KEY = 'zoe-shop-proxy-key-7Qm2';
const TENANT = '3f2a8c1e-4b5d-4e6f-8a9b-0c1d2e3f4a5b';
const BASE = 'https://zoew.example/';

function harness() {
    const elements = new Map<string, any>();
    const element = (id: string): any => {
        if (!elements.has(id)) {
            const node: any = document.createElement(/Input$|Select$/.test(id) ? 'input' : 'div');
            node.value = '';
            elements.set(id, node);
        }
        return elements.get(id);
    };
    const session = { url: 'https://shop-project.supabase.co', key: 'sb_publishable_synthetic' };
    const ctx: any = {
        URL, btoa, atob, TextEncoder, Uint8Array, crypto: webcrypto, unescape, escape, encodeURIComponent,
        document: { getElementById: element },
        sbAdminSession: session,
        sbAdminIsCurrent: (s: any) => s === ctx.sbAdminSession,
        renderQrInto: (node: any, link: string) => { node.innerHTML = '<svg></svg>'; node.dataset.link = link; return true; },
        alert: vi.fn(), showToast: vi.fn()
    };
    runInNewContext(extracted, ctx);
    ctx.sbLastInvite = { code: 'INVITE-CODE-1', link: BASE + '#setup=old', role: 'owner', tenantId: TENANT, tenantName: 'ហាងសាកល្បង', session, ztoCode: '', ztoMode: '', untilText: '-' };
    return { ctx, element, session };
}

const payloadOf = (link: string) => decodeSetupPayload(decodeURIComponent(new URL(link).hash.slice('#setup='.length)));

describe('ZoeKeyGen ➜ Link រួម (ហាង + កូដអញ្ជើញ + ZTO)', () => {
    it.each([['palm', false, 'palm=1&'], ['cookie', true, '']])('%s ➜ ZoeW ពិតស្រាយបានដោយកូដ ១៦ តួ · ចងហាង · enabled=%s', async (mode, enabled, query) => {
        const h = harness();
        h.element('sbInviteZtoModeSelect').value = mode;
        h.element('sbInviteZtoKeyInput').value = '  ' + PROXY_KEY + '  ';
        await h.ctx.sbInviteAddZto();
        expect(h.element('sbInviteZtoKeyInput').value).toBe('');
        const invite = h.ctx.sbLastInvite;
        expect(invite.link.startsWith(BASE + '#setup=')).toBe(true);
        expect(invite.link).not.toContain(PROXY_KEY);
        expect(atob(decodeURIComponent(new URL(invite.link).hash.slice(7)))).not.toContain(PROXY_KEY);
        const payload = payloadOf(invite.link);
        expect(payload.supabaseUrl).toBe(h.session.url);
        expect(payload.supabaseKey).toBe(h.session.key);
        expect(payload.invite).toBe('INVITE-CODE-1');
        const lookup = normalizeSetupLookup(payload.lookup);
        expect(lookup.url).toBe('https://zoew.example' + h.ctx.SB_INVITE_ZTO_PATH + '?' + query + 'barcode={barcode}');
        expect(lookup.enabled).toBe(enabled);
        expect(lookup.fastMode).toBe(true);
        expect(lookup.headerName).toBe('X-Zoe-Proxy-Key');
        expect(lookup.shop).toBe(h.session.url + '#' + TENANT);
        expect(await decryptSetupLookup(lookup, invite.ztoCode.toLowerCase().replace(/-/g, ' '))).toBe(PROXY_KEY);
        await expect(decryptSetupLookup(lookup, '0000-0000-0000-0000')).rejects.toBeTruthy();
        expect(h.element('sbInviteZtoCodeText').textContent).toContain(invite.ztoCode);
        expect(h.element('sbInviteLinkText').textContent).toBe(invite.link);
        expect(h.element('sbInviteQrContainer').dataset.link).toBe(invite.link);
    });

    it('⛔ គ្មានសោ ➜ alert · Link ដើមមិនប្តូរ', async () => {
        const h = harness();
        await h.ctx.sbInviteAddZto();
        expect(h.ctx.alert).toHaveBeenCalledOnce();
        expect(h.ctx.sbLastInvite.link).toBe(BASE + '#setup=old');
    });

    it('⛔ សោមានដកឃ្លា/តួមើលមិនឃើញខាងក្នុង ➜ alert · គ្មាន Link', async () => {
        const h = harness();
        h.element('sbInviteZtoKeyInput').value = 'zoe-shop​key';
        await h.ctx.sbInviteAddZto();
        expect(String(h.ctx.alert.mock.calls[0]?.[0])).toContain('មើលមិនឃើញ');
        expect(h.ctx.sbLastInvite.ztoCode).toBe('');
    });

    it('⛔ គ្មាន Base URL (កូដអញ្ជើញគ្មាន Link) ➜ alert · មិនបង្កើត', async () => {
        const h = harness();
        h.ctx.sbLastInvite.link = '';
        h.element('sbInviteZtoKeyInput').value = PROXY_KEY;
        await h.ctx.sbInviteAddZto();
        expect(String(h.ctx.alert.mock.calls[0]?.[0])).toContain('Base URL');
        expect(h.element('sbInviteZtoKeyInput').value).toBe('');
    });

    it('⛔ Admin ចេញ/ប្តូរ session ឬចេញកូដអញ្ជើញថ្មីខណៈអ៊ិនគ្រីប ➜ Link ចាស់/ថ្មីមិនត្រូវសរសេរជាន់', async () => {
        for (const swap of ['session', 'invite'] as const) {
            const h = harness();
            const first = h.ctx.sbLastInvite;
            h.element('sbInviteZtoKeyInput').value = PROXY_KEY;
            const run = h.ctx.sbInviteAddZto();
            if (swap === 'session') h.ctx.sbAdminSession = { url: h.session.url, key: h.session.key };
            else h.ctx.sbLastInvite = { ...first, code: 'INVITE-CODE-2', link: BASE + '#setup=new' };
            await run;
            expect(first.ztoCode).toBe('');
            expect(first.link).toBe(BASE + '#setup=old');
            expect(h.element('sbInviteZtoCodeText').textContent).toBe('');
            expect(h.ctx.alert).not.toHaveBeenCalled();
        }
    });
});
