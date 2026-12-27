import { useEffect, useRef, useState } from 'react';
import { firebaseState, securityState } from '../../core/state';
import { sessionVerificationRequired } from '../../core/session-verification';
import { viewState } from '../../core/view-state';
import { focusAppLockPin } from '../../features/app-lock';
import { onAct } from '../actions';
import { useStoreValue } from '../hooks/useStore';
import { refTo } from '../refs';
import { BiometricLabel } from './shell/BiometricLabel';

export const SESSION_VERIFICATION_QUIET_MS = 4000;

function SessionVerificationCard({ expired }: { expired: boolean }) {
    const [settled, setSettled] = useState(() => (navigator.onLine as boolean) === false);
    useEffect(() => {
        if (settled) return undefined;
        const settle = () => setSettled(true);
        const timer = setTimeout(settle, SESSION_VERIFICATION_QUIET_MS);
        window.addEventListener('offline', settle);
        return () => { clearTimeout(timer); window.removeEventListener('offline', settle); };
    }, [settled]);
    const quiet = !expired && !settled;
    return (
        <div className="app-lock-card" data-session-verification>
            <div className="app-lock-icon">🔒</div>
            <h2 className="app-lock-title">{expired ? 'វគ្គបានផុតកំណត់' : quiet ? 'កំពុងផ្ទៀងផ្ទាត់វគ្គ…' : 'ត្រូវផ្ទៀងផ្ទាត់វគ្គ'}</h2>
            <p className="app-lock-note">{expired ? 'កំពុងចាកចេញពីប្រព័ន្ធ។ សូមចូលប្រព័ន្ធម្ដងទៀត។' : quiet ? 'សូមរង់ចាំបន្តិច។ ទិន្នន័យ និងការងាររង់ចាំនៅរក្សាទុក។' : 'សូមភ្ជាប់អ៊ីនធឺណិត ដើម្បីផ្ទៀងផ្ទាត់ម៉ោង Server និងសុពលភាពវគ្គ។ ទិន្នន័យ និងការងាររង់ចាំនៅរក្សាទុក។'}</p>
            {!quiet && <button type="button" className="app-lock-submit" disabled={expired} onClick={onAct('retrySessionVerification')}>ផ្ទៀងផ្ទាត់ម្ដងទៀត</button>}
            <button type="button" className="app-lock-forgot" onClick={onAct('logoutApp')}>ចាកចេញពីប្រព័ន្ធ</button>
        </div>
    );
}

function ForgotPinCard({ message }: { message: string }) {
    return (
        <div className="app-lock-card" data-forgot-pin>
            <div className="app-lock-icon">🔑</div>
            <h2 className="app-lock-title">លុប PIN ហើយចាកចេញ?</h2>
            <p className="app-lock-note" style={{ whiteSpace: 'pre-line', textAlign: 'left' }}>{'· ទិន្នន័យអាជីវកម្មមិនរងផលទេ\n· ត្រូវចូលប្រព័ន្ធម្តងទៀតដោយគណនី និងពាក្យសម្ងាត់\n· Login ZTO និង API ដែលរក្សាទុកដោយ PIN នេះ ត្រូវកំណត់ម្តងទៀត\n· ការងារ Sign ដែលមិនទាន់ផ្ញើ អានបានតែដោយ PIN ចាស់'}</p>
            <button type="button" className="app-lock-submit" id="appLockForgetBackBtn" ref={refTo('appLockForgetBackBtn')} onClick={onAct('askForgetAppLockPin', { args: [false] })}>ត្រឡប់ក្រោយ</button>
            <div className="app-lock-msg">{message}</div>
            <button type="button" className="app-lock-forgot" id="appLockForgetYesBtn" style={{ minHeight: 44 }} onClick={onAct("forgetAppLockPin")}>លុប PIN ហើយចាកចេញ</button>
        </div>
    );
}

export function AppLockScreen() {
    const pinOpen = useStoreValue(viewState, (s) => s.appLockOpen);
    const verifying = useStoreValue(firebaseState, sessionVerificationRequired);
    const expired = useStoreValue(firebaseState, (s) => s.sessionExpiryCheck === 'expired');
    const open = pinOpen || verifying;
    const message = useStoreValue(viewState, (s) => s.appLockMessage);
    const biometricVisible = useStoreValue(viewState, (s) => s.appLockBiometricVisible);
    const busy = useStoreValue(securityState, (s) => s.appLockBusy);
    const forgetAsked = useStoreValue(viewState, (s) => s.appLockForgetAsked) && !verifying;
    const wasVerifying = useRef(false);
    useEffect(() => {
        const cardEnded = wasVerifying.current && !verifying;
        wasVerifying.current = verifying;
        if (!cardEnded) return undefined;
        const timer = setTimeout(focusAppLockPin, 0);
        return () => clearTimeout(timer);
    }, [verifying]);
    return (
        <div className={open ? 'app-lock is-open' : 'app-lock'} id="appLockScreen" aria-hidden={open ? 'false' : 'true'}>
            {verifying && <SessionVerificationCard expired={expired} />}
            {forgetAsked && <ForgotPinCard message={message} />}
            <div className={verifying || forgetAsked ? 'app-lock-card hidden' : 'app-lock-card'}>
                <div className="app-lock-icon">🔒</div>
                <h2 className="app-lock-title">ZoeW ត្រូវបានចាក់សោ</h2>
                <p className="app-lock-note">សូមវាយលេខកូដ PIN ឬស្កេនក្រយៅដៃ/មុខ ដើម្បីបន្តប្រើប្រាស់។ ការចងចាំការចូលប្រព័ន្ធ ៤ ម៉ោង នៅដដែល។</p>
                <form onSubmit={onAct("submitAppLockForm", { evt: true })}>
                    <input
                        type="password"
                        id="appLockPinInput"
                        ref={refTo('appLockPinInput')}
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="លេខកូដ PIN"
                        aria-label="លេខកូដ PIN"
                    />
                    <button type="submit" className="app-lock-submit" id="appLockSubmitBtn" disabled={busy}>ដោះសោ</button>
                </form>
                <button
                    type="button"
                    className={biometricVisible ? 'btn-biometric app-lock-biometric' : 'btn-biometric app-lock-biometric hidden'}
                    id="appLockBiometricBtn"
                    disabled={busy}
                    onClick={onAct("runAppLockBiometric")}
                >
                    <BiometricLabel busy={busy} />
                </button>
                <div className="app-lock-msg" id="appLockMsg">{message}</div>
                <button type="button" className="app-lock-forgot" onClick={onAct("askForgetAppLockPin")}>ភ្លេច PIN? — ចាកចេញ រួចចូលប្រព័ន្ធសាជាថ្មី</button>
            </div>
        </div>
    );
}
