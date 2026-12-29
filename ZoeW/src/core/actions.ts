import { viewState } from './view-state';
import { appLocalStore, safeStoreGet, safeStoreSet } from './storage';
import { DRAWER_GROUP_KEY } from './storage-keys';
import { APP_VERSION } from './version';

export function openDrawerGroupKeys() {
    const raw = safeStoreGet(appLocalStore, DRAWER_GROUP_KEY);
    if (!raw) return [];
    return String(raw).split(',').map((k) => k.trim()).filter(Boolean);
}

export function rememberDrawerGroups(keys: string[]) {
    safeStoreSet(appLocalStore, DRAWER_GROUP_KEY, keys.join(','));
}

export const DRAWER_GROUP_TOGGLES: Record<string, ReadonlyArray<'ztoAutoCloseVisible' | 'ztoListSyncDrawerVisible'>> = {
    drawerGroupZto: ['ztoAutoCloseVisible', 'ztoListSyncDrawerVisible']
};

export function drawerGroupIsEmpty(group: string) {
    const keys = DRAWER_GROUP_TOGGLES[group];
    if (!keys) return false;
    for (let i = 0; i < keys.length; i++) {
        if (viewState[keys[i]]) return false;
    }
    return true;
}

export function applyDrawerGroupState(group: string, open: boolean) {
    const at = viewState.drawerGroupsOpen.indexOf(group);
    if (open && at === -1) viewState.drawerGroupsOpen = viewState.drawerGroupsOpen.concat([group]);
    else if (!open && at !== -1) viewState.drawerGroupsOpen = viewState.drawerGroupsOpen.filter((g) => g !== group);
}

export function refreshDrawerGroups() {
    viewState.drawerGroupsHidden = Object.keys(DRAWER_GROUP_TOGGLES).filter((key) => drawerGroupIsEmpty(key));
    viewState.drawerGroupsOpen = openDrawerGroupKeys().filter((key) => !drawerGroupIsEmpty(key));
}

export function toggleDrawerGroup(group?: string) {
    if (!group) return;
    const open = openDrawerGroupKeys();
    const at = open.indexOf(group);
    if (at === -1) open.push(group);
    else open.splice(at, 1);
    rememberDrawerGroups(open);
    applyDrawerGroupState(group, at === -1);
}

export function renderAppVersionLabels() {
    viewState.appVersionLabel = 'កំណែប្រព័ន្ធ: ' + APP_VERSION;
}
