import { withLambda } from '@netlify/aws-lambda-compat';
import * as blobs from '@netlify/blobs';
import core from './_shared/zto-order-detail-core.cjs';
import palmStore from './_shared/zto-palm-store.cjs';

const env = new Proxy({}, {
    get(_target, key) {
        if (typeof key !== 'string') return undefined;
        return globalThis.Netlify?.env?.get(key) ?? process.env[key];
    }
});

let routed = null;

export default withLambda(async (event, context) => {
    if (event && event.httpMethod === 'GET' && palmStore.isProbeQuery(event.queryStringParameters)) {
        const result = await palmStore.probePalmStore(palmStore.palmStoreConfig(env, 'netlify'), 'netlify', { blobs });
        return { statusCode: 200, headers: palmStore.probeHeaders(), body: JSON.stringify(result) };
    }
    if (event && event.httpMethod === 'GET' && palmStore.isRouteQuery(event.queryStringParameters)) {
        const result = await palmStore.routeReply(palmStore.palmStoreConfig(env, 'netlify'));
        return { statusCode: 200, headers: palmStore.probeHeaders(), body: JSON.stringify(result) };
    }
    const key = palmStore.netlifyStoreKey(env);
    if (!routed || routed.key !== key) routed = { key, blobs: palmStore.blobsForNetlify(blobs, env) };
    return core.createModernHandler(routed.blobs)(event, context);
});
