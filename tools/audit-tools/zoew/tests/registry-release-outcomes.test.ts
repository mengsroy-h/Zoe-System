/**
 * ⛔ ការដោះលែង barcode ពីបញ្ជីឯកសិទ្ធិ (`registry`) ៖ ប្រាប់ថាបានតែពេល Server បញ្ជាក់។
 *    មិនបាន ➜ ចូលជួររង់ចាំ (មានពិដាន) · barcode ដែលកញ្ចប់ណាមួយនៅកាន់ ➜ មិនដោះលែងទេ។
 */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { REGISTRY_RELEASE_QUEUE_MAX, REGISTRY_RELEASE_RETRY_MAX, pendingRegistryReleases } from '../../../../ZoeW/src/core/clock';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { DB_LISTENER_KEY_HISTORY, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { flushPendingRegistryReleases, isBarcodeAlreadyUsed, queueRegistryReleaseRetry, releaseBarcodesInRegistry, releaseRegistryKeys } from '../../../../ZoeW/src/domain/registry';
import { memoryServer } from './helpers/memory-server';

const REGISTRY = 'zoew_barcode_registry/';
const server = memoryServer('registry');
const holding = (code: string): any => ({ id: 'r1', barcodes: [{ code }] });
const flushed = async () => { flushPendingRegistryReleases(); for (let i = 0; i < 40 && dataState.registryReleaseFlushInFlight; i++) await Promise.resolve(); };

beforeEach(() => { server.start(); pendingRegistryReleases.clear(); dataState.registryReleaseFlushInFlight = false; });
afterEach(() => { pendingRegistryReleases.clear(); server.stop(); });

it('ដោះលែងបានតែ key ដែលគ្មានម្ចាស់ · ប្រភពមានម្ចាស់ថ្មី ➜ មិនលុប', async () => {
    server.put(REGISTRY + 'A', true); server.put(REGISTRY + 'B', { intent: 'new' });
    expect(await releaseRegistryKeys(['A', 'GONE'])).toBe(true);
    expect(await releaseRegistryKeys(['B'])).toBe(false);
    expect(server.at('zoew_barcode_registry')).toEqual({ B: { intent: 'new' } });
});

it('គ្មានអ្វីត្រូវដោះលែង · គ្មាន database · code ទទេ ➜ គ្មានការសរសេរ', async () => {
    expect([await releaseRegistryKeys([]), await releaseBarcodesInRegistry([]), await releaseBarcodesInRegistry(['', null])]).toEqual([true, false, false]);
    firebaseState.db = null;
    expect(await releaseBarcodesInRegistry(['A'])).toBe(false);
    pendingRegistryReleases.set('A', { attempts: 1 });
    await flushed();
    expect([server.writes, [...pendingRegistryReleases]]).toEqual([[], [['A', { attempts: 1 }]]]);
});

it('ប្តូរគណនីពេលកំពុងដោះលែង ➜ មិនអះអាងថាបាន ហើយមិនបន្ថែមជួរឲ្យគណនីថ្មី', async () => {
    server.put(REGISTRY + 'A', true);
    server.onWrite = () => { firebaseState.authGeneration++; };
    expect(await releaseRegistryKeys(['A'])).toBe(false);
    server.put(REGISTRY + 'B', true); pendingRegistryReleases.set('B', { attempts: 1 });
    await flushed();
    expect(pendingRegistryReleases.size).toBe(0);
});

it('Server បដិសេធ ➜ ត្រឡប់ចូលជួរ រាប់ម្តងបន្ថែម រហូតដល់ពិដាន · ដោះលែងបានវិញ ➜ ជួរទទេ', async () => {
    server.put(REGISTRY + 'A', true); server.denied.add(REGISTRY);
    queueRegistryReleaseRetry(['A'], 1);
    await flushed();
    expect([...pendingRegistryReleases]).toEqual([['A', { attempts: 2 }]]);
    server.denied.clear();
    await flushed();
    expect([pendingRegistryReleases.size, server.at(REGISTRY + 'A')]).toEqual([0, null]);
    server.denied.add(REGISTRY);
    queueRegistryReleaseRetry(['A'], REGISTRY_RELEASE_RETRY_MAX - 1);
    await flushed();
    expect(pendingRegistryReleases.size).toBe(0);
});

it('ជួរមានពិដាន ៖ key ថ្មីលើសពិដានមិនចូល · key ចាស់នៅធ្វើបច្ចុប្បន្នភាពបាន', () => {
    for (let i = 0; i < REGISTRY_RELEASE_QUEUE_MAX; i++) queueRegistryReleaseRetry(['K' + i], 1);
    queueRegistryReleaseRetry(['NEW', 'K0'], 2);
    expect([pendingRegistryReleases.size, pendingRegistryReleases.has('NEW'), pendingRegistryReleases.get('K0')]).toEqual([REGISTRY_RELEASE_QUEUE_MAX, false, { attempts: 2 }]);
});

it('កញ្ចប់នៅកាន់ barcode ➜ ចេញពីជួរដោយមិនដោះលែង · បញ្ជីមិនទាន់ Sync ➜ រង់ចាំដោយមិនរាប់', async () => {
    server.put(REGISTRY + 'A', true); dataState.scanHistory = [holding('A')];
    queueRegistryReleaseRetry(['A'], 1);
    dbListenerPendingPaths.add(DB_LISTENER_KEY_HISTORY);
    await flushed();
    expect([...pendingRegistryReleases]).toEqual([['A', { attempts: 1 }]]);
    dbListenerPendingPaths.clear();
    await flushed();
    expect([pendingRegistryReleases.size, server.at(REGISTRY + 'A'), server.writes]).toEqual([0, true, []]);
});

it('barcode ប្រើរួច ៖ មិនប្រកាន់អក្សរតូចធំ និងដកឃ្លា · មើលទាំងប្រវត្តិ និងធុងសំរាម', () => {
    dataState.scanHistory = [holding('Ab1')]; dataState.deletedItems = [holding('C2')];
    expect([' ab1 ', 'c2', 'D3', '', null].map(isBarcodeAlreadyUsed)).toEqual([true, true, false, false, false]);
});
