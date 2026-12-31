import { rowOperationActive } from '../services/row-operation-lock';
import { domText, viewState } from '../core/view-state';
import { dataState, uiState } from '../core/state';
import { formatScanStamp } from '../core/timezone';
import { ensureBarcodeArrayForItem } from '../domain/barcode';
import { viewListModalShowing } from '../services/network';
import { openModalHelper } from '../ui/modal';
import { itemOriginOf, originLabel } from './barcode-origin';
import { barcodeSignedInZto } from './zto-final-marks';
import { parseParcelNumber } from '../domain/parcel-number';
import { must } from '../core/check';
import { roundMoney } from '../core/money';

export function openViewListModal(id?: string) {
    const showing = viewListModalShowing(id);
    uiState.activeParentItemId = id as string;
    const item = dataState.scanHistory.find(i => i.id === id);
    if (!item) return;

    viewState.listModalPhoneText = domText(item.phone);

    ensureBarcodeArrayForItem(item);

    uiState.viewListView = must(item.barcodes, 'barcodes').map((b, idx) => {
        const itemCod = parseParcelNumber(b.cod) || 0;
        const itemDod = parseParcelNumber(b.dod) || 0;
        const isBcClosed = b.isClosed || false;
        const bcMoneyClass = isBcClosed ? 'money-collected' : 'money-pending';
        const bcCodRiel = Math.round(itemCod * dataState.exchangeRateRiel);
        const bcDodRiel = Math.round(itemDod * dataState.exchangeRateRiel);
        const hasCod = itemCod > 0;
        const hasDod = itemDod > 0;
        const money = [];
        let sum = null;
        if (hasCod && hasDod) {
            money.push({ cls: bcMoneyClass, kindDod: false, label: 'COD', dollars: itemCod.toFixed(2), riel: bcCodRiel.toLocaleString() });
            money.push({ cls: bcMoneyClass, kindDod: true, label: 'DOD', dollars: itemDod.toFixed(2), riel: bcDodRiel.toLocaleString() });
            const sumDollars = roundMoney(itemCod + itemDod);
            sum = { cls: bcMoneyClass, dollars: sumDollars.toFixed(2), riel: Math.round(sumDollars * dataState.exchangeRateRiel).toLocaleString() };
        } else if (hasDod) {
            money.push({ cls: bcMoneyClass, kindDod: true, label: 'DOD', dollars: itemDod.toFixed(2), riel: bcDodRiel.toLocaleString() });
        } else {
            money.push({ cls: bcMoneyClass, kindDod: false, label: 'COD', dollars: itemCod.toFixed(2), riel: bcCodRiel.toLocaleString() });
        }
        return {
            itemId: item.id as string,
            operationBusy: rowOperationActive(item),
            code: b.code as string,
            index: idx + 1,
            locker: b.locker || 'N/A',
            time: b.time ? formatScanStamp(b.time) : null,
            origin: originLabel(itemOriginOf(item, b.code)).full,
            moneyClass: bcMoneyClass,
            money: money,
            sum: sum,
            closed: isBcClosed,
            signed: isBcClosed && barcodeSignedInZto(b, item)
        };
    });
    uiState.touch();

    if (!showing) openModalHelper('viewListModal');
}
