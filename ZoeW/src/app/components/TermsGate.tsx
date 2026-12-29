import { useEffect, useRef, useState, type UIEvent } from 'react';
import { uiState } from '../../core/state';
import { TERMS_EFFECTIVE_DATE, TERMS_SECTIONS, TERMS_VERSION, TERMS_VERSION_LABEL, recordTermsAccepted } from '../../core/terms';
import { isNativeAndroid } from '../../platform/native';
import { AppIconMark } from './shell/AppIconMark';
import { SellerTelegramLink } from './shell/SellerTelegramLink';
import { quietly } from '../../core/quiet';

export const TERMS_END_SLACK_PX = 24;

type Stage = 'read' | 'confirm' | 'left';

function reachedEnd(el: HTMLElement | null): boolean {
    return !!el && el.scrollTop + el.clientHeight >= el.scrollHeight - TERMS_END_SLACK_PX;
}

function minimizeNativeApp(): void {
    if (!isNativeAndroid()) return;
    import('@capacitor/app').then(({ App }) => App.minimizeApp()).catch(quietly('TermsGate'));
}

function holdNativeBack(close: () => boolean): () => void {
    if (!isNativeAndroid()) return () => {};
    let gone = false;
    let release = () => {};
    import('@capacitor/app').then(async ({ App }) => {
        if (gone) return;
        const handle = await App.addListener('backButton', () => { if (!gone && !close()) App.minimizeApp().catch(quietly('TermsGate')); });
        release = () => { handle.remove().catch(quietly('TermsGate')); };
        if (gone) release();
    }).catch(quietly('TermsGate'));
    return () => {
        gone = true;
        release();
    };
}

function matchNativeBars(): void {
    if (!isNativeAndroid()) return;
    import('@capacitor/core').then(({ SystemBars, SystemBarsStyle }) =>
        SystemBars.setStyle({ style: uiState.themeDark ? SystemBarsStyle.Dark : SystemBarsStyle.Light })).catch(quietly('TermsGate'));
}

export function TermsGate({ onAccept }: { onAccept: () => void }) {
    const [stage, setStage] = useState<Stage>('read');
    const [atEnd, setAtEnd] = useState(false);
    const body = useRef<HTMLDivElement>(null);
    const stageNow = useRef<Stage>(stage);
    useEffect(() => { stageNow.current = stage; }, [stage]);
    useEffect(matchNativeBars, []);
    useEffect(() => holdNativeBack(() => {
        if (stageNow.current !== 'confirm') return false;
        setStage('read');
        return true;
    }), []);
    useEffect(() => {
        if (stage !== 'read') return undefined;
        const check = () => { if (reachedEnd(body.current)) setAtEnd(true); };
        check();
        window.addEventListener('resize', check);
        return () => window.removeEventListener('resize', check);
    }, [stage]);
    const onScroll = (event: UIEvent<HTMLDivElement>) => {
        if (!atEnd && reachedEnd(event.currentTarget)) setAtEnd(true);
    };
    const agree = () => {
        if (!atEnd) return;
        recordTermsAccepted();
        onAccept();
    };
    const leave = () => {
        setStage('left');
        minimizeNativeApp();
    };
    if (stage === 'left') {
        return (
            <div className="terms-gate terms-gate-left" id="termsGate" data-terms-stage="left">
                <div className="terms-gate-mark"><AppIconMark idPrefix="termsLeftLogo" /></div>
                <h2 className="terms-gate-title">មិនអាចប្រើ ZoeW បានទេ</h2>
                <p className="terms-gate-note">App មិនចូលប្រព័ន្ធ និងមិនផ្ទុកទិន្នន័យហាង រហូតដល់អ្នកយល់ព្រមលក្ខខណ្ឌ។ គ្មានទិន្នន័យណាត្រូវបានលុបទេ។</p>
                <button type="button" className="terms-gate-agree" id="termsReopenBtn" onClick={() => { setAtEnd(false); setStage('read'); }}>អានលក្ខខណ្ឌម្តងទៀត</button>
            </div>
        );
    }
    return (
        <div className="terms-gate" id="termsGate" data-terms-stage={stage} data-terms-version={TERMS_VERSION}>
            <div className="terms-gate-head">
                <div className="terms-gate-mark"><AppIconMark idPrefix="termsLogo" /></div>
                <div>
                    <h1 className="terms-gate-title">លក្ខខណ្ឌប្រើប្រាស់ ZoeW</h1>
                    <div className="terms-gate-meta">កំណែ {TERMS_VERSION_LABEL} · ចូលជាធរមានថ្ងៃទី {TERMS_EFFECTIVE_DATE}</div>
                </div>
            </div>
            <div className="terms-gate-body" id="termsGateBody" ref={body} onScroll={onScroll} tabIndex={0} aria-label="អត្ថបទលក្ខខណ្ឌ">
                <p className="terms-gate-lead">ពេលអ្នកចុច «យល់ព្រម» មានន័យថាអ្នកបានអាន យល់ និងព្រមតាមលក្ខខណ្ឌទាំងនេះ។ បើមិនយល់ព្រម អ្នកមិនអាចប្រើ ZoeW បានទេ។</p>
                {TERMS_SECTIONS.map((section) => (
                    <section className="terms-gate-section" key={section.title}>
                        <h2>{section.title}</h2>
                        <p>{section.body}</p>
                    </section>
                ))}
                <section className="terms-gate-section">
                    <h2>៩. ទំនាក់ទំនង</h2>
                    <p>Telegram ៖ <SellerTelegramLink /></p>
                </section>
            </div>
            <div className="terms-gate-foot">
                {!atEnd && <div className="terms-gate-hint">សូមរំកិលអានដល់ចប់ ដើម្បីចុច «យល់ព្រម»</div>}
                <button type="button" className="terms-gate-agree" id="termsAgreeBtn" disabled={!atEnd} onClick={agree}>យល់ព្រម</button>
                <button type="button" className="terms-gate-decline" id="termsDeclineBtn" onClick={() => setStage('confirm')}>មិនយល់ព្រម</button>
            </div>
            {stage === 'confirm' && (
                <div className="terms-gate-confirm">
                    <div className="terms-gate-dialog" role="dialog" aria-modal="true" aria-labelledby="termsConfirmTitle">
                        <h3 id="termsConfirmTitle">មិនយល់ព្រមលក្ខខណ្ឌមែនទេ?</h3>
                        <p>បើមិនយល់ព្រម អ្នកមិនអាចប្រើ ZoeW បានទេ។ គ្មានទិន្នន័យណាត្រូវបានលុបឡើយ ហើយអ្នកអាចត្រឡប់មកអាន និងយល់ព្រមនៅពេលក្រោយ។</p>
                        <button type="button" className="terms-gate-agree" id="termsBackBtn" onClick={() => setStage('read')}>អានម្តងទៀត</button>
                        <button type="button" className="terms-gate-leave" id="termsLeaveBtn" onClick={leave}>ចាកចេញ</button>
                    </div>
                </div>
            )}
        </div>
    );
}
