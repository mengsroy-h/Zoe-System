import { createStoreFunctionHandler } from './zto-palm-store-fn.js';

Deno.serve(createStoreFunctionHandler({ env: (name: string) => Deno.env.get(name) }));
