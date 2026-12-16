export interface ZtoEdgeOptions {
    env: (name: string) => string | undefined;
    storeFetch?: typeof fetch;
}

export function createEdgeHandler(options: ZtoEdgeOptions): (request: Request) => Promise<Response>;
