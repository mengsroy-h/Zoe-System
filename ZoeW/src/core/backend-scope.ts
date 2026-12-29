import { firebaseState } from './state';
import type { BackendConfig } from '../services/backend-types';

export function loginBackendScope(cfg?: Partial<BackendConfig> | null) {
    const config = cfg === undefined ? firebaseState.firebaseConfig : cfg;
    if (!config || typeof config !== 'object') return '';
    if (typeof config.supabaseUrl === 'string' && config.supabaseUrl) return 'sb:' + config.supabaseUrl.trim().replace(/\/+$/, '').toLowerCase();
    const where = typeof config.databaseURL === 'string' && config.databaseURL ? config.databaseURL : (typeof config.projectId === 'string' ? config.projectId : '');
    return where ? 'fb:' + where.trim().replace(/\/+$/, '').toLowerCase() : '';
}
