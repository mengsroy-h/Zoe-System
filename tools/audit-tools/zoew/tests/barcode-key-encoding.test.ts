import { describe, it, expect } from 'vitest';
import { barcodeRegistryKey, claimBarcodeInRegistry, isBarcodeAlreadyUsed } from '../../../../ZoeW/src/domain/registry';
import { collectPickupMarks, applyPickupMarksToSet, buildPickupRecordFromSet } from '../../../../ZoeW/src/domain/pickup';
import { dataState } from '../../../../ZoeW/src/core/state';
import { R, closeBench, createBench } from './helpers/scan-operation-bench';

describe('Registry/pickup barcode identity, using actual domain functions', () => {
  it('control: ordinary different barcodes have different keys and remain two pickups', () => {
    const marks = collectPickupMarks({ phone: '012345678', barcodes: [{ code: 'ZT123', isClosed: true }, { code: 'ZT124', isClosed: true }] });
    expect(barcodeRegistryKey('ZT123')).not.toBe(barcodeRegistryKey('ZT124'));
    expect(buildPickupRecordFromSet(applyPickupMarksToSet({}, marks)).packagesPickedUp).toBe(2);
  });
  it('all barcodes without percent retain their existing stored keys', () => {
    const legacy = (code: string) => Array.from(code.trim().toUpperCase(), c => '.#$[]/'.includes(c) || c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0') : c).join('');
    for (let ch = 0; ch < 128; ch++) {
      if (ch === 37) continue;
      const code = 'ZT' + String.fromCharCode(ch) + '123';
      expect(barcodeRegistryKey(code)).toBe(legacy(code));
    }
  });
  it('percent-encoded text must not share registry identity with literal punctuation', () => {
    const pairs = [['AB.C', 'AB%2EC'], ['AB/C', 'AB%2FC'], ['AB#C', 'AB%23C'], ['AB[C', 'AB%5BC']];
    for (const [a, b] of pairs) expect(barcodeRegistryKey(a)).not.toBe(barcodeRegistryKey(b));
  });
  it('two distinct barcodes that the duplicate checker accepts must both be claimable', async () => {
    const bench = createBench();
    try {
      dataState.scanHistory = [{ barcode: 'AB.C' }] as any; dataState.deletedItems = [];
      expect(isBarcodeAlreadyUsed('AB%2EC')).toBe(false);
      const [plain, encoded] = [bench.start({ code: 'AB.C' }), bench.start({ code: 'AB%2EC' })];
      expect([await claimBarcodeInRegistry('AB.C', plain), await claimBarcodeInRegistry('AB%2EC', encoded)]).toEqual(['claimed', 'claimed']);
      expect(Object.values(bench.memory.get(R)).map((owner: any) => owner.intent).sort()).toEqual([plain.record.id, encoded.record.id].sort());
    } finally { closeBench(); }
  });
  it('a barcode is taken while it sits in history or in trash (any letter case), and free when it sits in neither', () => {
    const oldHistory = dataState.scanHistory, oldTrash = dataState.deletedItems;
    try {
      dataState.scanHistory = [{ barcodes: [{ code: 'ZT777001' }] }] as any;
      dataState.deletedItems = [{ trashReason: 'remove', barcodes: [{ code: 'ZT777002' }] }] as any;
      expect(isBarcodeAlreadyUsed('zt777001 ')).toBe(true);
      expect(isBarcodeAlreadyUsed('ZT777002')).toBe(true);
      expect(isBarcodeAlreadyUsed('zt777002')).toBe(true);
      expect(isBarcodeAlreadyUsed('ZT777003')).toBe(false);
    } finally { dataState.scanHistory=oldHistory; dataState.deletedItems=oldTrash; }
  });
  it('two closed identities must count as two; reopening one must keep the other picked up', () => {
    const parcel = { phone: '012345678', barcodes: [{ code: 'AB.C', isClosed: true }, { code: 'AB%2EC', isClosed: true }] };
    const set = applyPickupMarksToSet({}, collectPickupMarks(parcel));
    expect(buildPickupRecordFromSet(set).packagesPickedUp).toBe(2);
    applyPickupMarksToSet(set, collectPickupMarks({ phone: parcel.phone, barcodes: [parcel.barcodes[0]] }, false));
    expect(buildPickupRecordFromSet(set).packagesPickedUp).toBe(1);
  });
});
