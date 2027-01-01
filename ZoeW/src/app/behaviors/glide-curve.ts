export type GlideCurve = readonly [number, number, number, number];

function bezierPoint(p1: number, p2: number, s: number): number {
    const r = 1 - s;
    return 3 * p1 * s * r * r + 3 * p2 * s * s * r + s * s * s;
}

function bezierSlope(p1: number, p2: number, s: number): number {
    const r = 1 - s;
    return 3 * p1 * r * r + 6 * (p2 - p1) * s * r + 3 * (1 - p2) * s * s;
}

function bezierParam(x1: number, x2: number, x: number): number {
    let lo = 0;
    let hi = 1;
    let s = x;
    for (let i = 0; i < 24; i++) {
        const err = bezierPoint(x1, x2, s) - x;
        if (Math.abs(err) < 1e-5) return s;
        if (err > 0) hi = s;
        else lo = s;
        const slope = bezierSlope(x1, x2, s);
        const next = slope > 1e-6 ? s - err / slope : NaN;
        s = next > lo && next < hi ? next : (lo + hi) / 2;
    }
    return s;
}

export function glideCurveAt(curve: GlideCurve, t: number): { progress: number; slope: number } {
    const x = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0));
    const s = bezierParam(curve[0], curve[2], x);
    const dx = bezierSlope(curve[0], curve[2], s);
    return { progress: bezierPoint(curve[1], curve[3], s), slope: dx > 1e-6 ? bezierSlope(curve[1], curve[3], s) / dx : 0 };
}

export function glideCurveFrom(base: GlideCurve, from: number, velocity: number | null, duration: number): GlideCurve {
    if (velocity === null) return base;
    const slope = -velocity * duration / from;
    const lift = Number.isFinite(slope) ? Math.min(1, Math.max(0, slope * base[0])) : base[1];
    return [base[0], lift, base[2], base[3]];
}
