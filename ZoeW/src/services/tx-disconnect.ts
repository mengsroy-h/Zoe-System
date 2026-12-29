import type { CaughtFailure } from './backend-types';

export const txDisconnectResolving = new WeakMap<object, CaughtFailure>();
export const txMutationSources = new WeakMap<object, { promise: Promise<unknown> | null }>();
