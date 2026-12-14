/**
 * Guard (failed before the fix): with ZTO_DETAIL_IDENTITY=require, a background Palm refresh whose ZTO account now belongs
 * to another branch is answered by the server as 403 ZTO_OTHER_BRANCH (after a real ZTO doLogin). CLAUDE.md «ZTO Palm lookup»:
 * "a refreshed account on another branch ➜ the refresh token is deleted, one toast, manual login ⛔ never retried".
 * The guard asserts that contract; before the fix the App treated the 403 as transient and logs in to ZTO again every
 * PALM_REFRESH_RETRY_MS.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { PALM_REFRESH_AGE_MS, PALM_REFRESH_RETRY_MS, refreshZtoPalmSession, resetZtoPalmRefresh } from '../../../../ZoeW/src/features/zto-palm-login';
import { encryptLookupSecret } from '../../../../ZoeW/src/services/crypto';
import { NOW, OTHER_SITE, identityToken, palmLoginBody, setupWorld, storePalmConfig, teardownWorld, world, type Backend } from './zto-palm-harness';

const STORE = 'zoew_lookup_api_config';
const stored = () => JSON.parse(String(appLocalStore.getItem(STORE)));

afterEach(() => {
    resetZtoPalmRefresh();
    teardownWorld();
});

describe.each(['firebase', 'supabase'] as Backend[])('Palm refresh answered 403 ZTO_OTHER_BRANCH (%s, identity require)', (backend) => {
    it('deletes the refresh token and never logs in to ZTO again', async () => {
        await setupWorld(backend, 'require');
        resetZtoPalmRefresh();
        const body = await palmLoginBody('palm-user', identityToken(backend));
        await storePalmConfig(backend, body.sessionToken, undefined, {
            palmRefreshTokenEnc: await encryptLookupSecret(body.refreshToken), palmLoginAt: NOW - PALM_REFRESH_AGE_MS - 60000, palmExpiresAt: body.expiresAt
        });
        world.logins.length = 0;
        // ZTO moved the Palm account to another branch: doLogin now answers OTHER_SITE.
        world.loginSites.set('palm-user', OTHER_SITE);
        const first = await refreshZtoPalmSession();
        expect(world.logins, 'one ZTO login for the first refresh').toHaveLength(1);
        for (let i = 1; i <= 5; i++) {
            vi.setSystemTime(new Date(NOW + i * (PALM_REFRESH_RETRY_MS + 1000)));
            await refreshZtoPalmSession();
        }
        expect({ first, refreshKept: !!stored().palmRefreshTokenEnc, zToLogins: world.logins.length },
            'another-branch refresh must end as rejected, drop the refresh token and stop logging in to ZTO')
            .toEqual({ first: 'rejected', refreshKept: false, zToLogins: 1 });
    });
});
