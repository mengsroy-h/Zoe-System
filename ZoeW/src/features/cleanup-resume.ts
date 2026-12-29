import { resumeInterruptedCleanups } from '../domain/cleanup-recovery';
import { tellMoneyOutcome } from './money-messages';

export async function resumeCleanups(): Promise<void> {
    const done = await resumeInterruptedCleanups();
    if (done?.restored) tellMoneyOutcome({ kind: 'cleanup-resumed', count: done.restored });
    if (done?.unverified) tellMoneyOutcome({ kind: 'cleanup-unverified' });
}
