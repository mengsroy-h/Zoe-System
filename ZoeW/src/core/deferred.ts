export type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void };

export function deferred<T = void>(): Deferred<T> {
    let resolve: Deferred<T>['resolve'] = () => {};
    let reject: Deferred<T>['reject'] = () => {};
    const promise = new Promise<T>((settle, refuse) => { resolve = settle; reject = refuse; });
    return { promise, resolve, reject };
}
