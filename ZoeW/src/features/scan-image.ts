import { createScratchCanvas, loadScratchImage } from '../platform/document-io';
import { scanState } from '../core/state';
import { pickScanCode, scanQrReader } from '../services/scan-formats';
import { readCanvasSymbols } from '../services/scan-engine';
import { showToast } from '../ui/toast';
import { triggerScanAction } from '../core/app-calls';
import { quietFailure } from '../core/quiet';

export function readImageFileBarcode(file: Blob) {
    const reader = new FileReader();
    reader.onload = function(evt) {
        decodeBarcodeFromImageDataUrl(String(evt.target?.result));
    };
    reader.onerror = function() {
        showToast("❌ មិនអាចអានរូបភាពនេះបានទេ។ សូមសាកល្បងរូបភាពផ្សេង។");
    };
    reader.readAsDataURL(file);
}

export function decodeBarcodeFromImageDataUrl(originalDataUrl: string) {
    if (!scanState.codeReader) return;
    loadScratchImage(originalDataUrl, async function (img) {
        const maxDim = 1600;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
        const baseW = Math.round(img.naturalWidth * scale);
        const baseH = Math.round(img.naturalHeight * scale);
        const canvas = createScratchCanvas();
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        for (const deg of [0, 90, 270, 180]) {
            try {
                const swap = deg === 90 || deg === 270;
                canvas.width = swap ? baseH : baseW;
                canvas.height = swap ? baseW : baseH;
                if (!ctx) throw new TypeError('CANVAS_CONTEXT_MISSING');
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                ctx.translate(canvas.width / 2, canvas.height / 2);
                ctx.rotate(deg * Math.PI / 180);
                ctx.drawImage(img, -baseW / 2, -baseH / 2, baseW, baseH);
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                const text = pickScanCode(await readCanvasSymbols(scanQrReader(true), canvas));
                if (text) {
                    triggerScanAction(text);
                    return;
                }
            } catch (err) { quietFailure('scan-image', err); }
        }
        showToast("⚠️ រកមិនឃើញ Barcode ក្នុងរូបភាពនេះទេ។ សូមសាកល្បងថតរូបឲ្យច្បាស់ ត្រង់ៗ និងជិត Barcode ជាងនេះ ឬប្រើកាមេរ៉ាស្កេនផ្ទាល់។");
    }, function () {
        showToast("⚠️ រកមិនឃើញ Barcode ក្នុងរូបភាពនេះទេ។");
    });
}
