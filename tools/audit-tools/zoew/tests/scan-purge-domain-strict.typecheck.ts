import { registryPurgeBindingPreimage, registryPurgeIntent, registryPurgeReceiptMatches, registryPurgeRowOps, slotRegistryPurgeIntent,
    boundedRegistryPurgeIntent, type RegistryPurgeIntent, type RegistryPurgeReceipt } from '../../../../ZoeW/src/domain/registry-purge-proof';
import { scanOperationSame, scanPendingMatches, scanPendingSlot, scanRegistryOwned, type ScanOperation } from '../../../../ZoeW/src/domain/scan-protocol';
import { scanTransportIntent, scanTransportReceipt } from '../../../../ZoeW/src/domain/scan-transport-proof';
import { trashConsumptionOf, trashConsumptionSame, trashConsumptionValid, trashGenerationOf, trashSourceUnconsumed,
    type TrashConsumption } from '../../../../ZoeW/src/domain/trash-generation';

type Assert<T extends true> = T;
type IsAny<T> = 0 extends (1 & T) ? true : false;
type IsUnknown<T> = IsAny<T> extends true ? false : unknown extends T ? true : false;
type Accepts<T, Value> = IsAny<T> extends true ? false : Value extends T ? true : false;
type RowOp = NonNullable<ReturnType<typeof registryPurgeRowOps>>[number];
type ScanIntent = NonNullable<ReturnType<typeof scanTransportIntent>>;

export type PurgeOpsAreUnknown = Assert<IsUnknown<Parameters<typeof registryPurgeIntent>[0]>>;
export type BoundedPurgeOpsAreUnknown = Assert<IsUnknown<Parameters<typeof boundedRegistryPurgeIntent>[0]>>;
export type SlotPurgeOpsAreUnknown = Assert<IsUnknown<Parameters<typeof slotRegistryPurgeIntent>[0]>>;
export type PurgeRowOpsAreUnknown = Assert<IsUnknown<Parameters<typeof registryPurgeRowOps>[0]>>;
export type PurgeBindingOpsAreUnknown = Assert<IsUnknown<Parameters<typeof registryPurgeBindingPreimage>[0]>>;
export type ExpectedReceiptIsUnknown = Assert<IsUnknown<Parameters<typeof registryPurgeReceiptMatches>[0]>>;
export type ActualReceiptIsUnknown = Assert<IsUnknown<Parameters<typeof registryPurgeReceiptMatches>[1]>>;
export type ScanOpsAreUnknown = Assert<IsUnknown<Parameters<typeof scanTransportIntent>[0]>>;
export type ScanReceiptIsUnknown = Assert<IsUnknown<Parameters<typeof scanTransportReceipt>[1]>>;
export type SavedOperationIsUnknown = Assert<IsUnknown<Parameters<typeof scanOperationSame>[0]>>;
export type RegistryValueIsUnknown = Assert<IsUnknown<Parameters<typeof scanRegistryOwned>[0]>>;
export type ConsumptionInputIsUnknown = Assert<IsUnknown<Parameters<typeof trashConsumptionValid>[0]>>;
export type ConsumptionExpectedIsUnknown = Assert<IsUnknown<Parameters<typeof trashConsumptionSame>[0]>>;
export type ConsumptionReceiptIsUnknown = Assert<IsUnknown<Parameters<typeof trashSourceUnconsumed>[1]>>;

export type MissingRowIsAllowed = Assert<Accepts<Parameters<typeof scanPendingSlot>[0], null | undefined>>;
export type RowIsNotText = Assert<Accepts<Parameters<typeof scanPendingMatches>[0], string> extends false ? true : false>;
export type MissingTrashIsAllowed = Assert<Accepts<Parameters<typeof trashGenerationOf>[0], null | undefined>>;
export type TrashIsNotAny = Assert<IsAny<Parameters<typeof trashConsumptionOf>[0]> extends false ? true : false>;
export type GenerationCanBeUnproven = Assert<null extends ReturnType<typeof trashGenerationOf> ? true : false>;
export type PurgeIntentCanBeRefused = Assert<null extends ReturnType<typeof registryPurgeIntent> ? true : false>;
export type PurgeConsumptionCanBeAbsent = Assert<undefined extends RegistryPurgeIntent['consumption'] ? true : false>;
export type PurgeConsumptionIsNotAny = Assert<IsAny<RegistryPurgeIntent['consumption']> extends false ? true : false>;
export type PurgeReceiptIsNotAny = Assert<IsAny<RegistryPurgeIntent['receipts'][number]> extends false ? true : false>;
export type RowOpIsNotAny = Assert<IsAny<RowOp> extends false ? true : false>;
export type RowOpValueIsUnknown = Assert<IsUnknown<RowOp['v']>>;
export type PreparedTargetCanBeAbsent = Assert<undefined extends ScanOperation['targetId'] ? true : false>;
export type ScanMoneyRejectsText = Assert<Accepts<ScanOperation['cod'], string> extends false ? true : false>;
export type ReceiptRejectsUnknownVersion = Assert<Accepts<RegistryPurgeReceipt, Omit<RegistryPurgeReceipt, 'v'> & { v: 3 }> extends false ? true : false>;
export type ScanIntentKindIsClosed = Assert<Accepts<ScanIntent['kind'], string> extends false ? true : false>;

export function consumptionContract(value: unknown) {
    if (!trashConsumptionValid(value)) return null;
    const proven: TrashConsumption = value;
    const generation: number = proven.generation;
    const token: string | undefined = proven.token;
    return { generation, token };
}

export function purgeContract(ops: unknown) {
    const intent = slotRegistryPurgeIntent(ops);
    if (!intent) return null;
    const generation: number | undefined = intent.consumption?.generation;
    const codes: string[] = intent.receipts.map(receipt => receipt.code);
    return { generation, codes };
}
