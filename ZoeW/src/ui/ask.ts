import { focusField, focusReturn } from '../app/refs';
import { modalIsMounted } from '../core/modals';
import { firebaseState, uiState } from '../core/state';
import { isDesktopUaTouchDevice, isMobileDevice } from '../core/timezone';
import { closeModal, openModalHelper } from './modal';
import { showToast } from './toast';

export const ASK_CHANGED_TEXT = '⚠️ ទិន្នន័យបានប្តូរពេលផ្ទាំងសួរបើក — មិនបានធ្វើអ្វីទេ។ សូមពិនិត្យ រួចសាកម្ដងទៀត។';

let settleAsk: ((yes: boolean) => void) | null = null;

export function dropAsk(): void {
    const settle = settleAsk;
    settleAsk = null;
    if (settle) settle(false);
}

export function acceptAsk(): void {
    const settle = settleAsk;
    settleAsk = null;
    closeModal('askModal');
    if (settle) settle(true);
}

export async function askInApp(text: string, yes: string, stillHolds: () => boolean): Promise<boolean> {
    const askedDatabase = firebaseState.db;
    const askedSession = firebaseState.authGeneration;
    if (!modalIsMounted('askModal')) {
        if (!confirm(text)) return false;
    } else {
        if (settleAsk) return false;
        const back = focusReturn(!isMobileDevice() && !isDesktopUaTouchDevice());
        const answer = new Promise<boolean>((resolve) => { settleAsk = resolve; });
        uiState.askQuestion = { text, yes };
        openModalHelper('askModal');
        focusField('askCancelBtn');
        if (!await answer) {
            back();
            return false;
        }
    }
    if (firebaseState.db === askedDatabase && firebaseState.authGeneration === askedSession && stillHolds()) return true;
    showToast(ASK_CHANGED_TEXT);
    return false;
}
