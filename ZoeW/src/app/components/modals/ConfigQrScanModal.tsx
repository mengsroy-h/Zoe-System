import { Modal } from './Modal';
import { onAct } from '../../actions';
import { refTo } from '../../refs';
import { BLANK_VIDEO_POSTER } from '../../../services/camera';

const qrVideoRef = refTo('configQrVideo');

function bindQrVideo(el: HTMLElement | null) {
    if (el) { (el as HTMLVideoElement).muted = true; el.setAttribute('muted', ''); }
    qrVideoRef(el);
}

export function ConfigQrScanModal() {
    return (
        <Modal id="configQrScanModal" close="closeConfigQrScanner">
            <div className="modal-content">
                <h3>📷 ស្កេន QR (Setup Link)</h3>
                <p>ដាក់ QR Code ចូលក្នុងស៊ុមកាមេរ៉ា ➜ App រក្សាទុក Config ហើយភ្ជាប់ Server ភ្លាម។</p>
                <video
                    id="configQrVideo"
                    poster={BLANK_VIDEO_POSTER}
                    style={{ width: "100%", maxHeight: "max(120px, calc(85vh - 190px))", objectFit: "cover", borderRadius: "8px", background: "#000" }}
                    playsInline
                    muted
                    autoPlay
                    ref={bindQrVideo}
                ></video>
                <div className="modal-btns">
                    <button className="btn-cancel" onClick={onAct("closeConfigQrScanner")}>បោះបង់</button>
                </div>
            </div>
        </Modal>
    );
}
