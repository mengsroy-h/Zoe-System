import { palmSignLocation, palmSignPhotoFromFile, startPalmSignCamera, startPalmSignLocation, subscribePalmSignLocation } from '../../../services/palm-sign-camera';
import { Fragment, useEffect, useState } from 'react';
import { palmSignState, type PalmSignResult } from '../../../core/palm-sign-state';
import { dataState, securityState, uiState } from '../../../core/state';
import { acceptPalmSignBarcode, cancelPalmSignConfirmation, confirmPalmSignWarning, checkZtoPalmSignStages, palmSignBlocked, palmSignCodeOf, palmSignProvenInZto, palmSignReady, palmSignScannedMoney, palmSignWantsFrame, recheckZtoPalmSign, removePalmSignScan, resumeSignAfterLock, setPalmSignName, submitZtoPalmSign } from '../../../features/zto-palm-sign';
import { closeModal } from '../../../ui/modal';
import { useStoreFields, useStoreValue } from '../../hooks/useStore';
import { Modal } from './Modal';
import { openFilePicker, refTo, refWithNative, setFieldValue } from '../../refs';
import { readCameraCapture, releaseCameraCaptures } from '../../../platform/capture-cleanup';
import { BLANK_VIDEO_POSTER } from '../../../services/camera';
import { noteAppLockExcuse } from '../../../services/app-lock-state';

type CodeView = { tone: string; text: string };
type SignCodesView = Pick<typeof palmSignState, 'results' | 'dispatchResults' | 'photos' | 'selectedCodes' | 'checking' | 'checked' | 'busy' | 'warnings' | 'dispatching'>;

function codeView(code: string, v: SignCodesView, confirming: boolean): CodeView {
    const result: PalmSignResult | undefined = v.results.find((row) => row.code === code);
    const dispatch: PalmSignResult | undefined = v.dispatchResults.find((row) => row.code === code);
    const photo = !!v.photos[code];
    const blocked = palmSignBlocked(code);
    if (blocked) return { tone: 'is-warn', text: blocked };
    if (result) {
        if (result.state === 'queued') return palmSignProvenInZto(code) ? { tone: 'is-ok', text: '✅ ZTO Sign រួច' } : { tone: 'is-warn', text: result.message };
        if (result.state === 'signed') return { tone: result.saved === false ? 'is-warn' : 'is-ok', text: result.message };
        return { tone: result.state === 'unknown' || confirming ? 'is-warn' : 'is-error', text: result.message };
    }
    if (v.dispatching[code]) return { tone: 'is-ready', text: '⏳ កំពុងចែកចាយក្នុង ZTO…' };
    if (dispatch && dispatch.state !== 'dispatched') return { tone: dispatch.state === 'unknown' ? 'is-warn' : 'is-error', text: dispatch.message };
    if (!photo) return { tone: 'is-wait', text: dispatch ? '🚚 ចែកចាយរួច · ⏳ រង់ចាំស្កេន' : '⏳ រង់ចាំស្កេន' };
    if (dispatch) return { tone: 'is-ok', text: '✅ រួចរាល់ Sign' };
    if (!v.checked[code] && !v.checking) return { tone: 'is-warn', text: '⚠️ មិនទាន់ពិនិត្យ ZTO — ចុច «🔄 ពិនិត្យស្ថានភាព ZTO»' };
    return { tone: 'is-ready', text: v.checked[code] ? '✅ បានស្កេន' : '⏳ កំពុងពិនិត្យ ZTO…' };
}

const photoInputRef = refWithNative('palmSignPhotoInput', 'cancel', () => { void releaseCameraCaptures(); });

function CodeNote({ title, text }: { title: string; text: string }) {
    return <details className="palm-sign-note"><summary>{title}</summary><p>{text}</p></details>;
}

export function nextPalmSignViewport(prev: { w: number; h: number } | null, w: number, h: number) {
    if (!(w > 0 && h > 0)) return prev;
    if (!prev || w !== prev.w || h > prev.h) return { w, h };
    return prev;
}

function usePalmSignViewport() {
    const [view, setView] = useState(() => nextPalmSignViewport(null, window.innerWidth, window.innerHeight));
    useEffect(() => {
        const onResize = () => setView((prev) => nextPalmSignViewport(prev, window.innerWidth, window.innerHeight));
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);
    return view;
}

function SignForm() {
    const v = useStoreFields(palmSignState, ['codes', 'selectedCodes', 'busy', 'message', 'results', 'dispatchResults', 'dispatching', 'photos', 'checking', 'checked', 'signMan', 'confirmation', 'warnings', 'problemScans', 'itemId', 'itemOf', 'dayOf']);
    useStoreFields(dataState, ['scanHistory', 'exchangeRateRiel']);
    const [barcode, setBarcode] = useState('');
    const [message, setMessage] = useState('');
    const [preparing, setPreparing] = useState(false);
    const [cameraEpoch, setCameraEpoch] = useState(0);
    const [locationStatus, setLocationStatus] = useState(palmSignLocation.status);
    const viewport = usePalmSignViewport();
    const locked = useStoreValue(securityState, (s) => s.appIsLocked);
    const signedOf = (code: string) => v.results.some((r) => r.code === code && r.state === 'signed');
    const allReceived = v.codes.length > 0 && v.codes.every(signedOf);
    const disabled = v.busy || preparing || !!v.confirmation;
    const canScan = !disabled && !allReceived;
    const ready = v.selectedCodes.filter(palmSignReady);
    const scanned = v.codes.filter((code) => v.photos[code] || signedOf(code)).length;
    const needsName = !allReceived && !v.signMan.trim();
    const idle = v.busy ? 'កំពុង Sign ក្នុង ZTO…' : preparing ? 'កំពុងអានរូបភាព…' : v.confirmation ? 'រង់ចាំការបញ្ជាក់កញ្ចប់'
        : allReceived ? '✅ ZTO បញ្ជាក់ការទទួលរួចហើយ' : 'កាមេរ៉ាផ្អាក';
    useEffect(() => subscribePalmSignLocation(() => setLocationStatus(palmSignLocation.status)), []);
    useEffect(() => startPalmSignLocation(), [cameraEpoch]);
    useEffect(() => { if (!locked) resumeSignAfterLock(); }, [locked]);
    useEffect(() => {
        if (!canScan) return;
        return startPalmSignCamera((code, photo) => acceptPalmSignBarcode(code, photo),
            (lost) => setMessage(lost ? '⚠️ កាមេរ៉ាត្រូវបានផ្តាច់ — សូមចុច «🔄 កាមេរ៉ា» ដើម្បីបើកម្តងទៀត។'
                : 'បើកកាមេរ៉ាមិនបាន។ សូមអនុញ្ញាតកាមេរ៉ា ឬជ្រើសរូបពី Gallery។'), palmSignWantsFrame, palmSignCodeOf);
    }, [cameraEpoch, canScan]);
    const addBarcode = (raw: string) => {
        if (disabled) return;
        acceptPalmSignBarcode(raw);
        setBarcode('');
    };
    const applyPhoto = async (file: File, source: 'camera' | 'gallery') => {
        const generation = palmSignState.generation;
        const manualCode = barcode.trim();
        setPreparing(true);
        setMessage('');
        try {
            const prepared = await palmSignPhotoFromFile(file, palmSignCodeOf, source);
            if (generation !== palmSignState.generation) return;
            const code = prepared.barcode || manualCode;
            if (!code) { setMessage('រូបនេះមិនអាន Barcode ឬ QR បាន។ សូមថតឲ្យជិត ច្បាស់ ឬវាយ Barcode រួចជ្រើសរូបម្ដងទៀត។'); return; }
            acceptPalmSignBarcode(code, prepared.data, true);
            if (prepared.stampSource === 'selected') setMessage('ℹ️ រូបនេះគ្មានពេល និង GPS ដើមគ្រប់គ្រាន់៖ ស្លាកប្រើពេល និងទីតាំងពេលបញ្ចូល។');
            setBarcode('');
        } catch { setMessage('បើករូបភាពមិនបាន។ សូមថតរូបម្ដងទៀត។'); }
        finally { setPreparing(false); }
    };
    const takePhoto = (file: File, source: 'camera' | 'gallery') => source === 'camera' ? readCameraCapture(file, () => applyPhoto(file, source)) : applyPhoto(file, source);
    const multiDay = new Set(v.codes.map((code) => v.itemOf[code])).size > 1;
    const money = palmSignScannedMoney();
    const checksNeeded = (v.codes.some((code) => !v.checked[code] && !signedOf(code)) && !v.checking)
        || v.results.some((row) => row.state === 'unknown' || row.state === 'signed' && !row.saved);
    const signLabel = allReceived ? '✅ Sign រួច' : needsName && ready.length ? '👤 សូមវាយឈ្មោះអ្នកទទួល' : '✍️ Sign' + (ready.length ? ' (' + ready.length + ')' : '');
    return (
        <div className="modal-content palm-sign-content" style={viewport ? { '--palm-sign-vh': viewport.h + 'px' } : undefined}>
            <h3>✍️ Sign · ZTO</h3>
            <p className="palm-sign-hint">ស្កេន Barcode ឬ QR លើបុង ➜ វាយឈ្មោះអ្នកទទួល ➜ ចុច «✍️ Sign»។</p>
            {multiDay ? <p className="palm-sign-hint">📅 លេខនេះមានកញ្ចប់បើកពីថ្ងៃផ្សេងផង។ ស្កេនតែកញ្ចប់ដែលប្រគល់ឲ្យអតិថិជន ➜ Sign ជាមួយគ្នា។</p> : null}
            <div className="palm-sign-camera">
                <video id="palmSignVideo" ref={refTo('palmSignVideo')} poster={BLANK_VIDEO_POSTER} autoPlay playsInline muted className="palm-sign-video" />
                {canScan ? <span className="palm-sign-frame" aria-hidden="true" /> : <span className="palm-sign-camera-idle">{idle}</span>}
                {canScan ? <button type="button" className="palm-sign-camera-retry" onClick={() => { setMessage(''); setCameraEpoch((value) => value + 1); }}>🔄 កាមេរ៉ា</button> : null}
            </div>
            {!allReceived && locationStatus !== 'ready' && locationStatus !== 'idle' ? <p className="palm-sign-hint" role="status" aria-live="polite">
                {locationStatus === 'waiting' ? '📍 កំពុងរកទីតាំង GPS សម្រាប់ដាក់លើរូបភាព…'
                    : locationStatus === 'denied' ? '⚠️ សូមអនុញ្ញាតទីតាំងសម្រាប់ App រួចចុច «🔄 កាមេរ៉ា»។'
                        : '⚠️ មិនទាន់ទទួល GPS របស់ឧបករណ៍។ សូមបើក Location រួចចុច «🔄 កាមេរ៉ា»។ រូបគ្មាន GPS ដើមនឹងមានតែម៉ោង។'}
            </p> : null}
            {!allReceived ? <div className="palm-sign-name">
                <label htmlFor="palmSignName">👤 ឈ្មោះអ្នកទទួល</label>
                <input id="palmSignName" value={v.signMan} onChange={(event) => setPalmSignName(event.target.value)} maxLength={120} required placeholder="វាយឈ្មោះអ្នកទទួល"
                    disabled={disabled} autoComplete="off" />
            </div> : null}
            {preparing || message || v.message ? <div className="palm-sign-status">
                {preparing || message ? <p role="status" aria-live="polite">{preparing ? 'កំពុងអានរូបភាព…' : message}</p> : null}
                {v.message ? <p role="status" aria-live="polite">{v.message}</p> : null}
            </div> : null}
            {v.confirmation ? <section className="palm-sign-confirmation" role="alertdialog" aria-labelledby="palmSignWarningTitle" aria-describedby="palmSignWarningMessage">
                <h4 id="palmSignWarningTitle">⚠️ បញ្ជាក់កញ្ចប់ · {v.confirmation.code}</h4>
                <p id="palmSignWarningMessage">{v.confirmation.message}</p>
                <div className="modal-btns">
                    <button type="button" className="btn-cancel" autoFocus disabled={v.busy} onClick={cancelPalmSignConfirmation}>បោះបង់</button>
                    <button type="button" className="btn-confirm" disabled={v.busy} onClick={() => void confirmPalmSignWarning()}>បញ្ជាក់ និងបន្ត</button>
                </div>
            </section> : null}
            <div className="palm-sign-list-head"><span>📦 កញ្ចប់ {v.codes.length} <i className={'palm-sign-spin' + (v.checking ? ' is-on' : '')} role="status"
                aria-label={v.checking ? 'កំពុងពិនិត្យស្ថានភាព ZTO' : undefined} /></span><span>📷 បានស្កេន {scanned}/{v.codes.length}</span></div>
            <div className="palm-sign-codes">
                {v.codes.map((code, index) => {
                    const view = codeView(code, v, v.confirmation?.code === code);
                    const photo = v.photos[code];
                    const rowId = v.itemOf[code];
                    const groupSize = v.codes.filter((value) => v.itemOf[value] === rowId).length;
                    const above = v.codes[index - 1];
                    const day = multiDay && (above === undefined || v.itemOf[above] !== rowId)
                        ? <div className="palm-sign-day"><span>📅 {v.dayOf[code] || '—'}{rowId === v.itemId ? ' · ជួរដែលបានចុច' : ''}</span><span>{groupSize} កញ្ចប់</span></div> : null;
                    return <Fragment key={code}>{day}<div className={'palm-sign-code' + (photo ? ' is-selected' : '')}>
                        {photo ? <img className="palm-sign-thumbnail" src={'data:image/jpeg;base64,' + photo} alt={'រូបកញ្ចប់ ' + code} />
                            : <span className="palm-sign-thumb-empty" aria-hidden="true">📷</span>}
                        <span className="palm-sign-code-body">
                            <span className="palm-sign-code-no">{code}</span>
                            <small role="status" className={'palm-sign-state ' + view.tone}>{view.text}</small>
                            {v.problemScans[code] ? <CodeNote title={'⚠️ ស្កេនបញ្ហា · ' + v.problemScans[code].time} text={v.problemScans[code].message} /> : null}
                            {v.warnings[code] ? <CodeNote title="⚠️ សារព្រមានពី ZTO" text={v.warnings[code]} /> : null}
                        </span>
                        {photo && !v.results.some((r) => r.code === code && r.state !== 'failed') ? <button type="button" className="palm-sign-remove" disabled={disabled} aria-label={'ដករូប ' + code}
                            onClick={() => removePalmSignScan(code)}>✕</button> : null}
                    </div></Fragment>;
                })}
            </div>
            <div className="palm-sign-tools">
                <input id="palmSignPhotoInput" ref={photoInputRef} type="file" accept="image/*" capture="environment" hidden disabled={!canScan}
                    onChange={(event) => { const file = event.target.files?.[0]; setFieldValue('palmSignPhotoInput', ''); if (file) void takePhoto(file, 'camera'); }} />
                <button type="button" className="palm-sign-soft palm-sign-icon" disabled={!canScan} aria-label="ថតរូបកញ្ចប់" title="ថតរូបកញ្ចប់"
                    onClick={() => { noteAppLockExcuse(); openFilePicker('palmSignPhotoInput'); }}>📷</button>
                <input id="palmSignGalleryInput" ref={refTo('palmSignGalleryInput')} type="file" accept="image/*" hidden disabled={!canScan}
                    onChange={(event) => { const file = event.target.files?.[0]; setFieldValue('palmSignGalleryInput', ''); if (file) void takePhoto(file, 'gallery'); }} />
                <button type="button" className="palm-sign-soft palm-sign-icon" disabled={!canScan} aria-label="ជ្រើសរូបពី Gallery" title="ជ្រើសរូបពី Gallery"
                    onClick={() => { noteAppLockExcuse(); openFilePicker('palmSignGalleryInput'); }}>🖼</button>
            </div>
            <form className="palm-sign-manual" onSubmit={(event) => { event.preventDefault(); if (!disabled) addBarcode(barcode); }}>
                <label htmlFor="palmSignBarcode">⌨️ ម៉ាស៊ីនស្កេន ឬវាយ Barcode</label>
                <div className="palm-sign-scan">
                    <input id="palmSignBarcode" value={barcode} onChange={(event) => setBarcode(event.target.value)} disabled={!canScan}
                        autoComplete="off" spellCheck={false} placeholder="Barcode"
                        onKeyDown={(event) => { if ((event.key === 'Enter' || event.key === 'Tab') && barcode.trim()) { event.preventDefault(); addBarcode(barcode); } }} />
                    <button type="submit" className="palm-sign-soft" disabled={!canScan}>＋ បន្ថែម</button>
                </div>
            </form>
            {checksNeeded ? <div className="modal-btns palm-sign-checks">
                {v.codes.some((code) => !v.checked[code] && !signedOf(code)) && !v.checking
                    ? <button type="button" className="palm-sign-soft" disabled={disabled} onClick={() => void checkZtoPalmSignStages()}>🔄 ពិនិត្យស្ថានភាព ZTO</button> : null}
                {v.results.some((row) => row.state === 'unknown' || row.state === 'signed' && !row.saved)
                    ? <button type="button" className="palm-sign-soft" disabled={disabled} onClick={() => void recheckZtoPalmSign()}>🔄 ពិនិត្យ ZTO</button> : null}
            </div> : null}
            <div className="palm-sign-foot">
                <div className="palm-sign-total" role="status"><b>💵 សរុប {money.count} កញ្ចប់</b>
                    <span className="palm-sign-usd">${money.usd.toFixed(2)}</span><span className="palm-sign-khr">{money.riel.toLocaleString()} ៛</span></div>
                <div className="modal-btns palm-sign-actions">
                    <button type="button" className="btn-cancel" disabled={v.busy} onClick={() => closeModal('ztoPalmSignModal')}>បិទ</button>
                    <button type="button" className="btn-confirm palm-sign-submit" disabled={disabled || needsName || !ready.length}
                        onClick={() => void submitZtoPalmSign()}>{signLabel}</button>
                </div>
            </div>
        </div>
    );
}

export function ZtoPalmSignModal() {
    const open = useStoreValue(uiState, (state) => state.modalDisplay.ztoPalmSignModal === 'flex');
    const v = useStoreFields(palmSignState, ['generation', 'busy']);
    return <Modal id="ztoPalmSignModal" noDismiss={v.busy}>{open ? <SignForm key={v.generation} /> : null}</Modal>;
}
