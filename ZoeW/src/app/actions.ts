import type { SyntheticEvent } from 'react';
import { lookupAction, ACTION_NAMES } from './action-registry';
import { sessionUserActionAllowed } from '../core/session-verification';
import { WRITE_ACTIONS, writeLocked } from '../services/write-lock';

export interface ActOptions {
    args?: unknown[] | undefined;
    evt?: boolean;
    self?: boolean;
}

export function act(name: string, ...args: unknown[]): void {
    if (!sessionUserActionAllowed(name)) return;
    const fn = lookupAction(name);
    if (!fn) {
        if (import.meta.env.DEV) console.warn('[zoew] សកម្មភាពមិនស្គាល់ ៖', name);
        return;
    }
    if (WRITE_ACTIONS.has(name) && writeLocked()) return;
    fn(...args);
}

export interface ActionHandler {
    (event: SyntheticEvent): void;
    actionName: string;
    actionOptions: ActOptions | undefined;
}

export function onAct(name: string, opts?: ActOptions): ActionHandler {
    const handler = ((event: SyntheticEvent) => {
        if (event.type === 'submit') event.preventDefault();
        const args: unknown[] = [...(opts?.args ?? [])];
        if (opts?.evt) args.unshift(event.nativeEvent);
        if (opts?.self) args.unshift(event.currentTarget);
        act(name, ...args);
    }) as ActionHandler;
    handler.actionName = name;
    handler.actionOptions = opts;
    return handler;
}

export { ACTION_NAMES };
