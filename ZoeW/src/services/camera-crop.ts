export function getCoverCropRect(videoElement: Pick<HTMLVideoElement, 'videoWidth' | 'videoHeight'>, container: Element | null) {
    const vw = videoElement.videoWidth, vh = videoElement.videoHeight;
    const cw = container ? container.clientWidth : 0, ch = container ? container.clientHeight : 0;
    if (!vw || !vh || !cw || !ch) return { sx: 0, sy: 0, sWidth: vw, sHeight: vh };
    const videoRatio = vw / vh;
    const containerRatio = cw / ch;
    let sWidth, sHeight;
    if (videoRatio > containerRatio) {
        sHeight = vh;
        sWidth = Math.round(vh * containerRatio);
    } else {
        sWidth = vw;
        sHeight = Math.round(vw / containerRatio);
    }
    return { sx: Math.round((vw - sWidth) / 2), sy: Math.round((vh - sHeight) / 2), sWidth, sHeight };
}
