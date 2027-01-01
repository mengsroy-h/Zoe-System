import { quietFailure } from '../../core/quiet';
import { uiState } from '../../core/state';
import { isAndroidDevice } from '../../platform/native';
import { modalElement } from '../components/modals/Modal';
import { topmostModal } from '../lifecycle/layers';
import { animateElement } from '../refs';
import { glideCurveAt, glideCurveFrom } from './glide-curve';
import { modalContentOf } from './keyboard-view';
import type { GlideCurve } from './glide-curve';

export const MODAL_GLIDE_MS = 250;
export const MODAL_GLIDE_CURVE: GlideCurve = [0.33, 1, 0.68, 1];
export const MODAL_GLIDE_ANDROID_MS = 285;
export const MODAL_GLIDE_ANDROID_CURVE: GlideCurve = [0.2, 0, 0, 1];

interface ModalGlide {
    el: HTMLElement;
    to: number;
    from: number;
    duration: number;
    curve: GlideCurve;
    anim: Animation;
}

let modalRest: { card: HTMLElement; top: number; width: number } | null = null;
let modalGlide: ModalGlide | null = null;
let keyboardLayer: { modal: HTMLElement; height: number } | null = null;
let layerGlide: ModalGlide | null = null;
let modalWatched: HTMLElement | null = null;
let modalResizeObserver: ResizeObserver | null = null;

export function topmostModalCard(): { id: string; card: HTMLElement } | null {
    const id = topmostModal();
    const modal = id ? modalElement(id) : null;
    const card = modal ? modalContentOf(modal) : null;
    return id && card ? { id, card } : null;
}

function cardLayoutTop(card: HTMLElement): number {
    const modal = card.parentElement;
    return modal && card.offsetParent === modal && card.offsetHeight > 0 ? modal.getBoundingClientRect().top + card.offsetTop : NaN;
}

function glideMotion(glide: ModalGlide): { offset: number; velocity: number } {
    const time = Number(glide.anim.currentTime);
    const t = Number.isFinite(time) ? Math.max(0, time) : 0;
    if (t >= glide.duration) return { offset: 0, velocity: 0 };
    const at = glideCurveAt(glide.curve, t / glide.duration);
    return { offset: glide.from * (1 - at.progress), velocity: -glide.from * at.slope / glide.duration };
}

function glideTiming(from: number, velocity: number | null): { duration: number; curve: GlideCurve } {
    const android = isAndroidDevice();
    const duration = android ? MODAL_GLIDE_ANDROID_MS : MODAL_GLIDE_MS;
    return { duration, curve: glideCurveFrom(android ? MODAL_GLIDE_ANDROID_CURVE : MODAL_GLIDE_CURVE, from, velocity, duration) };
}

function cardHasOtherAnimation(card: HTMLElement): boolean {
    if (typeof card.getAnimations !== 'function') return false;
    try {
        return card.getAnimations().some((a) => a.playState === 'running');
    } catch (e) {
        return false;
    }
}

function startGlide(el: HTMLElement, to: number, from: number, timing: { duration: number; curve: GlideCurve }, layer: boolean): ModalGlide | null {
    const options: KeyframeAnimationOptions = { duration: timing.duration, easing: 'cubic-bezier(' + timing.curve.map((n) => Math.round(n * 10000) / 10000).join(', ') + ')' };
    if (layer) options.pseudoElement = '::after';
    else if (cardHasOtherAnimation(el)) options.composite = 'add';
    let anim: Animation | null;
    try {
        anim = animateElement(el, [{ transform: 'translate3d(0,' + from + 'px,0)' }, { transform: 'translate3d(0,0,0)' }], options);
    } catch (e) {
        anim = null;
    }
    return anim ? { el, to, from, duration: timing.duration, curve: timing.curve, anim } : null;
}

export function modalCardShownTop(card: HTMLElement): number {
    if (!modalRest || modalRest.card !== card) return NaN;
    return modalRest.top + (modalGlide && modalGlide.el === card ? glideMotion(modalGlide).offset : 0);
}

function modalMotionAllowed(): boolean {
    try {
        return typeof window.matchMedia !== 'function' || !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (e) {
        return true;
    }
}

function stopModalGlide(): void {
    const glide = modalGlide;
    modalGlide = null;
    if (!glide) return;
    try { glide.anim.cancel(); } catch (e) { quietFailure('modal-keyboard', e); }
}

function stopLayerGlide(): void {
    const glide = layerGlide;
    layerGlide = null;
    if (!glide) return;
    try { glide.anim.cancel(); } catch (e) { quietFailure('modal-keyboard', e); }
}

function layerGlideSupported(): boolean {
    try {
        return typeof KeyframeEffect === 'function' && 'pseudoElement' in KeyframeEffect.prototype;
    } catch (e) {
        return false;
    }
}

export function glideKeyboardLayer(card: ModalGlide | null): void {
    const id = topmostModal();
    const modal = id ? modalElement(id) : null;
    const height = modal ? uiState.modalViewportHeight : 0;
    const seen = keyboardLayer;
    keyboardLayer = modal ? { modal, height } : null;
    if (layerGlide && (!modal || !height || layerGlide.el !== modal)) stopLayerGlide();
    if (!modal || !height || !seen || seen.modal !== modal || Math.abs(seen.height - height) < 1) return;
    const running = layerGlide;
    const motion = running ? glideMotion(running) : null;
    stopLayerGlide();
    const from = Math.round(seen.height > 0 ? seen.height + (motion ? motion.offset : 0) - height : window.innerHeight - height);
    if (!(Math.abs(from) >= 2) || !modalMotionAllowed() || !layerGlideSupported()) return;
    const glide = startGlide(modal, height, from, card ? { duration: card.duration, curve: card.curve } : glideTiming(from, motion ? motion.velocity : null), true);
    layerGlide = glide;
    if (glide) glide.anim.onfinish = () => {
        if (layerGlide === glide) layerGlide = null;
    };
}

function watchModalCard(card: HTMLElement | null): void {
    if (card === modalWatched) return;
    modalWatched = card;
    if (!modalResizeObserver) return;
    modalResizeObserver.disconnect();
    if (!card) return;
    modalResizeObserver.observe(card);
    if (card.parentElement) modalResizeObserver.observe(card.parentElement);
}

export function glideModalCard(shown: number, animate: boolean): ModalGlide | null {
    const now = topmostModalCard();
    watchModalCard(now ? now.card : null);
    if (modalGlide && (!now || modalGlide.el !== now.card)) stopModalGlide();
    const to = now ? cardLayoutTop(now.card) - uiState.modalViewportTop : NaN;
    if (!now || !Number.isFinite(to)) {
        stopModalGlide();
        modalRest = null;
        return null;
    }
    const was = modalRest;
    modalRest = { card: now.card, top: to, width: window.innerWidth };
    if (modalGlide && Math.abs(modalGlide.to - to) < 1) return null;
    const running = modalGlide;
    const velocity = running ? glideMotion(running).velocity : null;
    stopModalGlide();
    if (!(animate || running) || !was || was.card !== now.card || was.width !== modalRest.width) return null;
    const from = Math.round(shown - to);
    if (!Number.isFinite(from) || Math.abs(from) < 2 || !modalMotionAllowed()) return null;
    const glide = startGlide(now.card, to, from, glideTiming(from, velocity), false);
    modalGlide = glide;
    if (glide) glide.anim.onfinish = () => {
        if (modalGlide === glide) modalGlide = null;
    };
    return glide;
}

function noteModalResized(entries: ResizeObserverEntry[]): void {
    const now = topmostModalCard();
    if (!now || now.card !== modalWatched) return;
    const viewport = isAndroidDevice() && entries.some((entry) => entry.target === now.card.parentElement);
    glideModalCard(modalCardShownTop(now.card), viewport);
}

export function endModalGlides(): void {
    stopModalGlide();
    stopLayerGlide();
    if (modalResizeObserver) modalResizeObserver.disconnect();
    modalResizeObserver = null;
    modalRest = null;
    keyboardLayer = null;
    modalWatched = null;
}

export function resetModalGlides(): void {
    endModalGlides();
    modalResizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(noteModalResized) : null;
}
