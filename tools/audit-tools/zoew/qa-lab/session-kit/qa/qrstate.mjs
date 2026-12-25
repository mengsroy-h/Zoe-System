import { modals, press, toasts, open, closeAll } from '/tmp/claude-0/s/055719161725/scratchpad/pr510/tools/audit-tools/zoew/qa-lab/kit.mjs';
const s = await open('android', { rows: 4 }); const p = s.page; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
p.on('framenavigated', (f) => console.log('navigated', f.url().slice(0, 120)));
const st = () => p.evaluate(() => ({ ready: document.readyState, app: !!window.checkPinAndOpenConfig, locked: window.securityState && window.securityState.appIsLocked, need: document.body.className, page: window.viewState && window.viewState.currentPage, conf: (localStorage.getItem('zoew_firebase_config') || '').slice(0, 80), text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 300) })).catch((e) => String(e).slice(0, 100));
console.log('before', JSON.stringify(await st()));
await p.evaluate(() => window.checkPinAndOpenConfig()); await sleep(500); console.log('modals', await modals(p));
await p.evaluate(() => window.fillConfigFields ? 1 : 0).then((x) => console.log('fill', x));
const link = 'https://zoew.example.app/#setup=' + encodeURIComponent(Buffer.from(JSON.stringify({ apiKey: 'AIzaSyLabLabLabLabLabLabLabLabLabLab1', authDomain: 'shop-1.firebaseapp.com', databaseURL: 'https://shop-1-default-rtdb.asia-southeast1.firebasedatabase.app', projectId: 'shop-1', storageBucket: 'shop-1.appspot.com', messagingSenderId: '123456789012', appId: '1:123456789012:web:abcdef0123456789' })).toString('base64'));
if ((await modals(p)).includes('pinSetupModal')) { await p.fill('#newSecurityPinInput', '482915'); await p.fill('#confirmSecurityPinInput', '482915'); await press(s, '#pinSetupSaveBtn'); await sleep(2500); }
console.log('modals', await modals(p));
await p.fill('#setupLinkInput', link).catch((e) => console.log(String(e).slice(0, 200))); await press(s, '#setupLinkApplyBtn');
for (let i = 0; i < 8; i++) { await sleep(700); console.log(i, JSON.stringify(await modals(p)), JSON.stringify(await toasts(p)), JSON.stringify(await st())); }
await closeAll(); process.exit(0);
