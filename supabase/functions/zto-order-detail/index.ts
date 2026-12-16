import { createEdgeHandler } from './zto-palm-edge.js';

Deno.serve(createEdgeHandler({ env: (name: string) => Deno.env.get(name) }));
