import { expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

vi.setConfig({ testTimeout: 20000 });
const root = path.resolve(__dirname, '../../../..');
const require = createRequire(import.meta.url);
const { restoreAttestationRulesProjection, restoreCloserRulesProjection, restoreRowClaimRulesProjection, restorePublicationRulesProjection, restoreTerminalDecisionRulesProjection, restorePurgeAllowRulesProjection, restoreSourceLockRulesProjection } = require(root + '/tools/audit-tools/restore-attestation-rules-scope.cjs');
const load = (version: string) => JSON.parse(fs.readFileSync(root + '/supabase/migrations/' + version + '_zoe_rules.sql', 'utf8').split('$zoe_rules_json$')[1]);
const before = load('20261114010845'), after = load('20261114161533');
const publication = load('20261114181432');
const terminal = load('20261114192006');
const purgeAllow = load('20261120075734');
it('projects only the reviewed ten attestation deltas and preserves both input trees', () => {
    const saved = JSON.stringify(after);
    expect(restoreAttestationRulesProjection(after, before)).toEqual(before);
    expect(JSON.stringify(after)).toBe(saved);
});
for (const [name, mutate] of [
    ['unrelated revenue rule', (r: any) => { r.c.zoew_daily_revenue_cod_dod.x.r.v = { t: 'l', v: true }; }],
    ['approved proof gate removed', (r: any) => { r.c.zoew_recently_deleted_cod_dod.x.r.w = { t: 'l', v: true }; }],
    ['private namespace made writable', (r: any) => { r.c.zoew_restore_attestations.w = { t: 'l', v: true }; }],
    ['optimization hint poisoned', (r: any) => { r.c.zoew_scan_history_cod_dod.x.r.w.f = { b: 'r', l: ['foreign'] }; }]
] as const) it('rejects a controlled mutation: ' + name, () => {
    const changed = structuredClone(after); mutate(changed);
    expect(() => restoreAttestationRulesProjection(changed, before)).toThrow();
});
it('projects only the exact publication fence and preserves the committed attestation tree', () => {
    const saved = JSON.stringify(publication);
    expect(restorePublicationRulesProjection(publication)).toEqual(after);
    expect(restoreAttestationRulesProjection(publication, before)).toEqual(before);
    expect(JSON.stringify(publication)).toBe(saved);
});
for (const [name, mutate] of [
    ['publication preservation removed', (r: any) => { r.c.zoew_recently_deleted_cod_dod.x.r.v = r.c.zoew_recently_deleted_cod_dod.x.r.v.l; }],
    ['publication field made writable', (r: any) => { r.c.zoew_recently_deleted_cod_dod.x.r.c.restorePublication.w = { t: 'l', v: true }; }],
    ['publication numeric guard removed', (r: any) => { r.c.zoew_recently_deleted_cod_dod.x.r.c.restorePublication.v = { t: 'l', v: true }; }],
    ['unrelated financial validator changed', (r: any) => { r.c.zoew_daily_revenue_cod_dod.x.r.v = { t: 'l', v: true }; }],
    ['publication optimization hint poisoned', (r: any) => { r.c.zoew_recently_deleted_cod_dod.x.r.v.r.l.o.f = { b: 'r', l: ['foreign'] }; }]
] as const) it('rejects a controlled publication mutation: ' + name, () => {
    const changed = structuredClone(publication); mutate(changed);
    expect(() => restorePublicationRulesProjection(changed)).toThrow();
    expect(() => restoreAttestationRulesProjection(changed, before)).toThrow();
});
it('projects only the terminal enum, preservation and four local-path vetoes, preserving both full historical projections', () => {
    const saved = JSON.stringify(terminal);
    expect(restoreTerminalDecisionRulesProjection(terminal)).toEqual(publication);
    expect(restoreAttestationRulesProjection(terminal, before)).toEqual(before);
    expect(JSON.stringify(terminal)).toBe(saved);
});
for (const [name, mutate] of [
    ['terminal enum made client-writable', (r: any) => { r.c.zoew_recently_deleted_cod_dod.x.r.c.ztoTerminalDecision.w = { t: 'l', v: true }; }],
    ['terminal preservation removed', (r: any) => { r.c.zoew_recently_deleted_cod_dod.x.r.v = r.c.zoew_recently_deleted_cod_dod.x.r.v.l; }],
    ['terminal final-delete veto removed', (r: any) => { r.c.zoew_recently_deleted_cod_dod.x.r.w = r.c.zoew_recently_deleted_cod_dod.x.r.w.l; }],
    ['local claim veto removed', (r: any) => { r.c.zoew_recently_deleted_cod_dod.x.r.c.restoreClaim.v = r.c.zoew_recently_deleted_cod_dod.x.r.c.restoreClaim.v.l; }],
    ['unrelated money permission changed', (r: any) => { r.c.zoew_daily_revenue_cod_dod.x.r.w = { t: 'l', v: true }; }]
] as const) it('rejects a controlled terminal decision mutation: ' + name, () => {
    const changed = structuredClone(terminal); mutate(changed);
    expect(() => restoreTerminalDecisionRulesProjection(changed)).toThrow();
    expect(() => restoreAttestationRulesProjection(changed, before)).toThrow();
});
it('projects only the exact whole-row purge write allowance on restorePublication and ztoTerminalDecision', () => {
    const saved = JSON.stringify(purgeAllow);
    expect(restorePurgeAllowRulesProjection(purgeAllow)).toEqual(terminal);
    expect(restoreAttestationRulesProjection(purgeAllow, before)).toEqual(before);
    expect(JSON.stringify(purgeAllow)).toBe(saved);
});
for (const [name, mutate] of [
    ['restorePublication made freely writable', (r: any) => { r.c.zoew_recently_deleted_cod_dod.x.r.c.restorePublication.w = { t: 'l', v: true }; }],
    ['ztoTerminalDecision made freely writable', (r: any) => { r.c.zoew_recently_deleted_cod_dod.x.r.c.ztoTerminalDecision.w = { t: 'l', v: true }; }],
    ['restoreAttestationId made purge-writable', (r: any) => { r.c.zoew_recently_deleted_cod_dod.x.r.c.restoreAttestationId.w = r.c.zoew_recently_deleted_cod_dod.x.r.c.restorePublication.w; }]
] as const) it('rejects a controlled purge-allow mutation: ' + name, () => {
    const changed = structuredClone(purgeAllow); mutate(changed);
    expect(() => restorePurgeAllowRulesProjection(changed)).toThrow();
    expect(() => restoreAttestationRulesProjection(changed, before)).toThrow();
});
const keepKeys = load('20261213130346');
const sourceLock = load('20261218160001');
it('projects only the exact barcode source lock (COD · DOD · src by code) and the two src field guards', () => {
    const saved = JSON.stringify(sourceLock);
    expect(restoreSourceLockRulesProjection(sourceLock)).toEqual(keepKeys);
    expect(restoreAttestationRulesProjection(sourceLock, before)).toEqual(before);
    expect(JSON.stringify(sourceLock)).toBe(saved);
});
for (const [name, mutate] of [
    ['money lock dropped for zto rows', (r: any) => { r.c.zoew_scan_history_cod_dod.x.r.c.barcodes.x.r.v.r = { t: 'l', v: true }; }],
    ['src accepts any value', (r: any) => { r.c.zoew_scan_history_cod_dod.x.r.c.barcodes.x.r.c.src.v = { t: 'l', v: true }; }],
    ['trash src accepts any value', (r: any) => { r.c.zoew_recently_deleted_cod_dod.x.r.c.barcodes.x.r.c.src.v = { t: 'l', v: true }; }],
    ['unrelated revenue rule', (r: any) => { r.c.zoew_daily_revenue_cod_dod.x.r.v = { t: 'l', v: true }; }]
] as const) it('rejects a controlled source lock mutation: ' + name, () => {
    const changed = structuredClone(sourceLock); mutate(changed);
    expect(() => restoreSourceLockRulesProjection(changed)).toThrow();
    expect(() => restoreAttestationRulesProjection(changed, before)).toThrow();
});
const rowClaim = load('20261219135724');
it('A756 ៖ projects only the new scan row claim root onto the source lock tree', () => {
    const saved = JSON.stringify(rowClaim);
    expect(restoreRowClaimRulesProjection(rowClaim)).toEqual(sourceLock);
    expect(restoreAttestationRulesProjection(rowClaim, before)).toEqual(before);
    expect(JSON.stringify(rowClaim)).toBe(saved);
});
for (const [name, mutate] of [
    ['row claim validate removed', (r: any) => { r.c.zoew_scan_row_claims.x.r.v = { t: 'l', v: true }; }],
    ['row claim object values accepted', (r: any) => { r.c.zoew_scan_row_claims.x.r.v = r.c.zoew_scan_row_claims.x.r.v.l.l; }],
    ['row claim root made writable', (r: any) => { r.c.zoew_scan_row_claims.w = { t: 'l', v: true }; }],
    ['row claim key unbounded', (r: any) => { r.c.zoew_scan_row_claims.x.r.v = r.c.zoew_scan_row_claims.x.r.v.l.r; }],
    ['unrelated revenue rule', (r: any) => { r.c.zoew_daily_revenue_cod_dod.x.r.v = { t: 'l', v: true }; }],
    ['optimization hint poisoned', (r: any) => { r.c.zoew_scan_history_cod_dod.x.r.w.f = { b: 'r', l: ['foreign'] }; }]
] as const) it('A756 ៖ rejects a controlled row claim mutation: ' + name, () => {
    const changed = structuredClone(rowClaim); mutate(changed);
    expect(() => restoreRowClaimRulesProjection(changed)).toThrow();
    expect(() => restoreAttestationRulesProjection(changed, before)).toThrow();
});
const closer = load('20261220031953');
it('A761 ៖ projects only the barcode closedBy field onto the row claim tree', () => {
    const saved = JSON.stringify(closer);
    expect(restoreCloserRulesProjection(closer)).toEqual(rowClaim);
    expect(restoreAttestationRulesProjection(closer, before)).toEqual(before);
    expect(JSON.stringify(closer)).toBe(saved);
});
for (const [name, mutate] of [
    ['history closedBy accepts any value', (r: any) => { r.c.zoew_scan_history_cod_dod.x.r.c.barcodes.x.r.c.closedBy.v = { t: 'l', v: true }; }],
    ['trash closedBy accepts any value', (r: any) => { r.c.zoew_recently_deleted_cod_dod.x.r.c.barcodes.x.r.c.closedBy.v = { t: 'l', v: true }; }],
    ['history closedBy made writable', (r: any) => { r.c.zoew_scan_history_cod_dod.x.r.c.barcodes.x.r.c.closedBy.w = { t: 'l', v: true }; }],
    ['unrelated revenue rule', (r: any) => { r.c.zoew_daily_revenue_cod_dod.x.r.v = { t: 'l', v: true }; }],
    ['optimization hint poisoned', (r: any) => { r.c.zoew_scan_history_cod_dod.x.r.w.f = { b: 'r', l: ['foreign'] }; }]
] as const) it('A761 ៖ rejects a controlled closedBy mutation: ' + name, () => {
    const changed = structuredClone(closer); mutate(changed);
    expect(() => restoreCloserRulesProjection(changed)).toThrow();
    expect(() => restoreAttestationRulesProjection(changed, before)).toThrow();
});
