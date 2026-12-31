import { createStore, registerStore } from './store';

export type PalmSignResult = { code: string; state: 'dispatched' | 'signed' | 'queued' | 'failed' | 'unknown'; message: string; saved?: boolean; proof?: string; parcelIdentity?: string; signedAt?: string };
export type PalmProblemScan = { action: string; time: string; message: string };
export type PalmSignConfirmation = { code: string; message: string; token: string; codes: string[]; current: () => boolean; stage?: 'dispatch' | 'receipt'; background?: boolean };
type PalmSignView = {
    mode: boolean; checking: boolean; checked: Record<string, boolean>; signMan: string; generation: number; itemId: string;
    itemOf: Record<string, string>; dayOf: Record<string, string>; requestId: string; dispatching: Record<string, boolean>; signWaiting: string[];
    codes: string[]; selectedCodes: string[]; photos: Record<string, string>; busy: boolean; problemScans: Record<string, PalmProblemScan>;
    confirmation: PalmSignConfirmation | null; warnings: Record<string, string>; message: string; dispatchResults: PalmSignResult[]; results: PalmSignResult[];
};
export const palmSignState = createStore<PalmSignView>('palmSign', {
    mode: false, checking: false, checked: {}, signMan: '', generation: 0, itemId: '', itemOf: {}, dayOf: {}, requestId: '', dispatching: {}, signWaiting: [],
    codes: [], selectedCodes: [], photos: {}, busy: false, problemScans: {}, confirmation: null, warnings: {},
    message: '', dispatchResults: [], results: []
});
registerStore(palmSignState);
