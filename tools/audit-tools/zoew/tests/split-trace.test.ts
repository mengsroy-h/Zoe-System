/** ឧបករណ៍ធៀបឥរិយាបថ function ដែលបំបែកខាងក្នុង ៖ ការបំបែកស្មើ = បៃតង · ការហៅ លំដាប់ ពេល កំហុស ឬ state ខុស = ក្រហម។ */
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkoutTree } from '../scripts/split-equivalence.mjs';
import { compareCase } from '../scripts/split-trace.mjs';
import lostReply from '../scripts/split-trace-cases/supabase-tx-lost-reply.mjs';

const tree = (files: Record<string, string>) => new Map(Object.entries(files).map(([name, text]) => ['ZoeW/src/' + name, text]));
const IMPORTS = "import { bank } from './bank';\n";
const BANK = "export const bank = { saved: 0 };\nexport async function send(n: number) { return n; }\nexport function tell(text: string) { return text; }\n";
const WHOLE = `import { bank, send, tell } from './bank';
export async function save(cod: number, locked: boolean) {
    if (locked) { tell('ចាក់សោ'); return false; }
    try {
        await send(cod);
        bank.saved += cod;
        tell('រួច');
        return true;
    } catch (e) {
        tell('បរាជ័យ');
        throw e;
    }
}
`;
const SPLIT = `import { bank, send, tell } from './bank';
async function deliver(cod: number) {
    await send(cod);
    bank.saved += cod;
    tell('រួច');
}
export async function save(cod: number, locked: boolean) {
    if (locked) { tell('ចាក់សោ'); return false; }
    try {
        await deliver(cod);
        return true;
    } catch (e) {
        tell('បរាជ័យ');
        throw e;
    }
}
`;
const CASE = {
    entry: 'save',
    world(w: any) {
        return {
            bank: { saved: 0 },
            tell() {},
            send: async () => { await w.wait(w.pick('ms', 5, 900)); if (w.chance('send fails', 0.4)) throw new Error('net'); }
        };
    },
    run: (entry: (cod: number, locked: boolean) => unknown, w: any) => entry(w.pick('cod', 1, 2.5), w.chance('locked', 0.3)),
    final: (g: any) => g.bank
};
const compare = (now: string, options = {}) => compareCase(tree({ 'bank.ts': BANK, 'save.ts': WHOLE }), tree({ 'bank.ts': BANK, 'save.ts': now }), CASE, { seeds: 60, ...options });

describe('ការធៀបឥរិយាបថមុន/ក្រោយការបំបែកខាងក្នុង', () => {
    it('ការបំបែកស្មើ ➜ ដានដូចគ្នាគ្រប់ seed ហើយសេណារីយ៉ូមានច្រើនបែប', async () => {
        const result = await compare(SPLIT);
        expect(result.differ).toEqual([]);
        // ចាក់សោ ១ ផ្លូវ · ជោគជ័យ ឬបរាជ័យ × ចំនួនប្រាក់ ២
        expect(result.distinct).toBe(5);
    });
    it.each([
        ['បាត់ការហៅមួយ', SPLIT.replace("    tell('រួច');\n", '')],
        ['លំដាប់ផ្ទុយ', SPLIT.replace("    bank.saved += cod;\n    tell('រួច');", "    tell('រួច');").replace('    await send(cod);\n', '    tell(\'រួច\');\n    await send(cod);\n    bank.saved += cod;\n')],
        ['argument ខុស', SPLIT.replace('send(cod)', 'send(cod + 1)')],
        ['state ចុងក្រោយខុស', SPLIT.replace('bank.saved += cod;', 'bank.saved = 0;')],
        ['មិនរង់ចាំចម្លើយ', SPLIT.replace('await deliver(cod);', 'void deliver(cod).catch(() => {});')],
        ['លេបកំហុស', SPLIT.replace('        throw e;\n', '        return false;\n')],
        ['លក្ខខណ្ឌផ្ទុយ', SPLIT.replace('if (locked)', 'if (!locked)')]
    ])('⛔ %s ➜ ក្រហម', async (_title, now) => {
        expect(now).not.toBe(SPLIT);
        expect((await compare(now)).differ.length).toBeGreaterThan(0);
    });
    it('`--mutants` ចាប់ការបំប្លែងទាំងអស់ពេលសេណារីយ៉ូគ្រប់ ហើយរាយអ្វីដែលមិនចាប់ពេលខ្វះ', async () => {
        const full = await compare(WHOLE, { mutants: true });
        expect(full.mutants).toBeGreaterThanOrEqual(6);
        expect(full.survivors).toEqual([]);
        const calm = await compareCase(tree({ 'bank.ts': BANK, 'save.ts': WHOLE }), tree({ 'bank.ts': BANK, 'save.ts': WHOLE }), { ...CASE, run: (entry: any) => entry(1, false) }, { seeds: 20, mutants: true });
        expect(calm.survivors.map((one: { was: string }) => one.was)).toContain("tell('ចាក់សោ');");
    });
    it('រង្វិលជុំដែលមិនចប់ក្រោយការបំប្លែង មិនព្យួរឧបករណ៍', async () => {
        const loop = "import { tell } from './bank';\nexport async function save(cod: number, locked: boolean) {\n    let left = 3;\n    while (left > 0) { left--; tell('នៅ ' + left); }\n    return locked ? cod : 0;\n}\n";
        const files = tree({ 'bank.ts': BANK, 'save.ts': loop });
        const result = await compareCase(files, files, CASE, { seeds: 5, mutants: true });
        expect(result.survivors).toEqual([]);
    });
    it('ឈ្មោះដូចគ្នាពីរប្រភព ឬ `entry` បាត់ ➜ បោះកំហុស មិនបៃតងទទេ', async () => {
        await expect(compare(SPLIT.replace('function save(', 'function saved('))).rejects.toThrow(/save ត្រូវមានប្រកាសតែមួយ/);
        const twice = tree({ 'bank.ts': BANK, 'a.ts': 'export function rate() { return 1; }\n', 'b.ts': "import { rate } from './a';\nexport function twice() { return rate(); }\n",
            'save.ts': IMPORTS + "import { twice } from './b';\nfunction rate() { return bank.saved; }\nexport async function save() { return twice() + rate(); }\n" });
        await expect(compareCase(twice, twice, CASE, { seeds: 1 })).rejects.toThrow(/មានពីរក្នុងកូដពិត/);
    });
});

describe('class ក្នុងពិភពក្លែង', () => {
    const NET = "export class NetError extends Error {}\nexport class Receipt { cod: number; constructor(cod: number) { this.cod = cod; } }\nexport async function post(cod: number) { return cod; }\n";
    const PAY = `import { NetError, Receipt, post } from './net';
export async function pay(cod: number) {
    try {
        await post(cod);
        return new Receipt(cod);
    } catch (e) {
        if (e instanceof NetError) return 'រង់ចាំ';
        throw e;
    }
}
`;
    const world = (w: any) => {
        class NetError extends Error {}
        class Receipt { cod: number; constructor(cod: number) { this.cod = cod; } }
        return { NetError, Receipt, post: async () => { await w.wait(5); if (w.chance('net lost', 0.5)) throw new NetError('net'); } };
    };
    const PAY_CASE = { entry: 'pay', world, run: (entry: (cod: number) => unknown) => entry(3) };
    const pay = (now: string, one: any = PAY_CASE) => compareCase(tree({ 'net.ts': NET, 'pay.ts': PAY }), tree({ 'net.ts': NET, 'pay.ts': now }), one, { seeds: 40 });

    it('`new` និង `instanceof` ដំណើរការ ➜ ទាំងជោគជ័យ និងចម្លើយបាត់ត្រូវបានធៀប', async () => {
        const result = await pay(PAY);
        expect(result.ends).toEqual(['ចប់ "រង់ចាំ"', 'ចប់ {cod:3}']);
        expect(result.broken).toEqual([]);
    });
    it.each([
        ['តម្លៃក្នុង class ខុស', PAY.replace('new Receipt(cod)', 'new Receipt(cod + 1)')],
        ['ផ្លូវចម្លើយបាត់ខុស', PAY.replace("return 'រង់ចាំ'", "return 'បោះបង់'")]
    ])('⛔ %s ➜ ក្រហម', async (_title, now) => {
        expect(now).not.toBe(PAY);
        expect((await pay(now)).differ.length).toBeGreaterThan(0);
    });
    it('⛔ ពិភពក្លែងខូច (ហៅអ្វីដែលមិនមែន function) ➜ ប្រាប់ មិនបៃតងទទេ ទោះដានពីរដូចគ្នា', async () => {
        const result = await pay(PAY, { ...PAY_CASE, world: (w: any) => ({ ...world(w), post: null }) });
        expect(result.differ).toEqual([]);
        expect(result.broken.length).toBeGreaterThan(0);
    });
    it('⛔ សេណារីយ៉ូដែលរង់ចាំមិនចេះចប់ ➜ ប្រាប់ ព្រោះ `--mutants` រាប់វាថាចាប់បានគ្រប់កន្លែង', async () => {
        const waits = "import { post } from './net';\nexport async function pay(cod: number) {\n    for (;;) { if (await post(cod) === 0) return cod; }\n}\n";
        const files = tree({ 'net.ts': NET, 'pay.ts': waits });
        const result = await compareCase(files, files, { ...PAY_CASE, world: (w: any) => ({ post: () => w.wait(5, 1) }) }, { seeds: 1 });
        expect(result.broken).toEqual([expect.stringMatching(/^\d+ មិនចប់$/)]);
    });
});

describe('ករណីធៀបដែលមាន (`split-trace-cases`) នៅរត់បានលើកូដបច្ចុប្បន្ន', () => {
    const names = readdirSync(path.join(__dirname, '../scripts/split-trace-cases')).sort();
    const src = checkoutTree();
    it.each(names)('%s', async (name) => {
        const { default: one } = await import(/* @vite-ignore */ path.join(__dirname, '../scripts/split-trace-cases', name));
        const result = await compareCase(src, src, one, { seeds: 40 });
        expect(result.distinct).toBeGreaterThanOrEqual(25);
        expect(result.real).toContain(one.entry);
        expect(result.broken).toEqual([]);
    });
});

describe('ចម្លើយបាត់របស់ transaction Supabase (`supabase-tx-lost-reply`)', () => {
    const FILE = 'ZoeW/src/services/supabase-transaction.ts';
    const src = checkoutTree();

    it('សេណារីយ៉ូទៅដល់គ្រប់លទ្ធផល ៖ ចូលធម្មតា · ចូលក្រោយបាត់ · មិនចូល · មិនដឹង', async () => {
        const { ends } = await compareCase(src, src, lostReply, { seeds: 300 });
        for (const end of [/^ចប់ \{committed:true,(?!.*txOutcome)/, /^ចប់ \{committed:true,.*txOutcome:"applied",txProven:true/, /^ចប់ \{committed:true,.*txOutcome:"applied"\}$/,
            /^បោះ Error\(disconnect .*txOutcome="not-applied"/, /^បោះ Error\(disconnect .*txOutcome="unknown"/]) expect(ends.some((one: string) => end.test(one)), String(end)).toBe(true);
    });
    it.each(['lost = disconnectError();', "lost.txOutcome = 'not-applied';", "committed.txOutcome = 'applied';", 'committed.txProven = true;', "failure.txOutcome = 'unknown';", 'replayExpired = true;', 'await syncFresh();'])(
        '⛔ បាត់ `%s` ➜ ក្រហម', async (line) => {
            const text = src.get(FILE) as string;
            expect(text.split(line).length).toBe(2);
            const { differ } = await compareCase(src, new Map(src).set(FILE, text.replace(line, '')), lostReply, { seeds: 300 });
            expect(differ.length).toBeGreaterThan(0);
        });
});
