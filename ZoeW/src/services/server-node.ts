import type { BackendDatabase, BackendKnownPath, BackendPathValue, BackendSdk } from './backend-types';
import { dbOp } from './network';
import { txReadServerValue, txRestUrl } from './tx-outcome';

type RestoreServerNode<T, Path extends string> = [T] extends [never] ? Path extends BackendKnownPath ? BackendPathValue<Path> : unknown : T;

export async function readRestoreServerNode<T = never, Path extends string = string>(api: BackendSdk, readDb: BackendDatabase, path: Path, budgetMs?: number): Promise<RestoreServerNode<T, Path> | null> {
    const nodeRef = api.ref(readDb, path);
    const url = txRestUrl(nodeRef);
    if (url) return txReadServerValue(url, budgetMs) as Promise<RestoreServerNode<T, Path> | null>;
    return (await dbOp(api.get(nodeRef))).val() as RestoreServerNode<T, Path> | null;
}
