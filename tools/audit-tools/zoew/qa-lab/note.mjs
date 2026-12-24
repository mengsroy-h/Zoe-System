// Temporary QA lab: when does a device put itself into the list of the shop? Fake data only, never merged.
import { LICENSE_STUB } from '../scripts/fake-firebase.mjs';
import { call, device, sleep, startWorld, stopWorld, until, world } from './world.mjs';
await startWorld(); const t0 = Date.now();
const s = await device('pc-chrome', { prepare: (ctx) => ctx.route('**/license-verify.js', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: LICENSE_STUB + '\nwindow.ZoeLicense.getDeviceId = () => "lab-note-device"; window.ZoeLicense.setDeviceMeta = () => {};' })) });
const signed = Date.now(); console.log('signed in after ' + (signed - t0) + ' ms');
if (process.env.LAB_RELOAD) { await s.page.reload({ waitUntil: 'load' }); await until(() => s.page.evaluate(() => window.firebaseState && window.firebaseState.isDatabaseInitialized), 30000); console.log('opened again'); }
const has = () => world.fake.requests.some((r) => /note_my_device/.test(JSON.stringify(r)));
for (let i = 0; i < 90; i++) { if (has()) break; await sleep(1000); if (i % 10 === 0) console.log(i + 's ' + JSON.stringify(await s.page.evaluate(() => { const f = window.firebaseState, u = window.uiState; return [u.deviceInfo, f.sessionExpiryCheck, f.isDatabaseConnected, typeof f.fb.noteDevice, document.hidden]; }))); }
console.log('TOTAL note ' + (has() ? 'sent ' + (Date.now() - signed) + ' ms after the sign-in' : 'never sent') + ' ' + JSON.stringify(world.fake.requests.filter((r) => /note_my_device/.test(JSON.stringify(r))).slice(0, 2)).slice(0, 300));
await Promise.race([stopWorld(), sleep(8000)]); process.exit(0);
