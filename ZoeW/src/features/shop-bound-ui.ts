import { refreshPalmSignMode } from '../core/app-calls';
import { getZtoTrashMode } from '../services/lookup-mode';
import { markZtoTrashMode, pruneZtoTrashMode, withdrawLeftZtoTrashModes } from '../services/zto-trash-mode';
import { restoreScanQueue } from './scan-queue';
import { refreshZtoAutoCloseUi, refreshZtoListSyncUi } from './zto-switches';

export function refreshShopBoundUi() {
    refreshZtoTrashModeMark();
    refreshPalmSignMode();
    refreshZtoAutoCloseUi();
    refreshZtoListSyncUi();
    restoreScanQueue();
}

export function refreshZtoTrashModeMark() {
    const mode = getZtoTrashMode();
    pruneZtoTrashMode();
    withdrawLeftZtoTrashModes(mode);
    return markZtoTrashMode(mode);
}
