import { setFieldValue } from '../app/refs';
import { appLocalStore, safeStoreGet } from '../core/storage';
import { viewState } from '../core/view-state';
import { isSupabaseConfig } from '../services/supabase-config';
import { openModalHelper } from '../ui/modal';
import type { BackendConfig } from '../services/backend-types';

export function savedConfigObject(): BackendConfig | null {
    const savedConfig = safeStoreGet(appLocalStore, 'zoew_firebase_config');
    if (!savedConfig) return null;
    try {
        const parsed = JSON.parse(savedConfig);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch (e) {
        return null;
    }
}

export function fillConfigFields(config: BackendConfig) {
    if (isSupabaseConfig(config)) {
        viewState.configBackend = 'supabase';
        setFieldValue('sbUrlInput', String(config.supabaseUrl || ''));
        setFieldValue('sbKeyInput', String(config.supabaseKey || ''));
        setFieldValue('sbDomainInput', typeof config.loginDomain === 'string' ? config.loginDomain : '');
        return;
    }
    viewState.configBackend = 'firebase';
    setFieldValue('firebaseConfigInput', JSON.stringify(config, null, 2));
}

export function openConfigModal() {
    const savedConfig = safeStoreGet(appLocalStore, 'zoew_firebase_config');
    const saved = savedConfigObject();
    if (saved && isSupabaseConfig(saved)) {
        fillConfigFields(saved);
    } else {
        viewState.configBackend = 'firebase';
        if (savedConfig) {
            setFieldValue('firebaseConfigInput', savedConfig);
        }
    }
    viewState.configManual = false;
    viewState.configPendingLink = null;
    setFieldValue('setupLinkInput', '');
    openModalHelper('configModal');
}
