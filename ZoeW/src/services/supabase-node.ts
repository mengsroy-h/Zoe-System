import type { SbNode } from './supabase-types';

export function isNode(value: unknown): value is SbNode {
    return value === null || typeof value === 'object' || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}
