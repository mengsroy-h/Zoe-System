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

export default withLambda(async (event, context) => {
    if (event && event.httpMethod === 'GET' && palmStore.isProbeQuery(event.queryStringParameters)) {
        const result = await palmStore.probePalmStore(palmStore.palmStoreConfig(env), (name) => env[name], 'netlify');
        return { statusCode: 200, headers: palmStore.probeHeaders(), body: JSON.stringify(result) };
    }
    return core.createModernHandler(palmStore.blobsForNetlify(blobs, env))(event, context);
});
