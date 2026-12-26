import type { DragEvent } from 'react';
import { viewState } from '../../core/view-state';
import { act } from '../actions';

const bringsFile = (evt: DragEvent) => Array.from(evt.dataTransfer?.types ?? []).includes('Files');
const takesFile = () => !!viewState.siParts.siFileCard;

let sheetDropAt: EventTarget | null = null;

export function sheetDropEnter(evt: DragEvent) {
    if (!bringsFile(evt)) return;
    evt.preventDefault();
    sheetDropAt = evt.nativeEvent.target;
    viewState.siDropHot = takesFile();
    if (!viewState.siDropHot) evt.dataTransfer.dropEffect = 'none';
}

export function sheetDropLeave(evt: DragEvent) {
    evt.preventDefault();
    if (evt.nativeEvent.target !== sheetDropAt) return;
    sheetDropAt = null;
    viewState.siDropHot = false;
}

export function sheetDropFile(evt: DragEvent) {
    if (!bringsFile(evt)) return;
    evt.preventDefault();
    sheetDropAt = null;
    viewState.siDropHot = false;
    if (takesFile()) act('handleSheetImportFileInput', evt.dataTransfer);
}
