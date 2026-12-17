export interface ZtoStoreFunctionOptions {
    env: (name: string) => string | undefined;
    fetch?: typeof fetch;
    timeoutMs?: number;
}

export function createStoreFunctionHandler(options: ZtoStoreFunctionOptions): (request: Request) => Promise<Response>;
