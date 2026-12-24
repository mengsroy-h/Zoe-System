// Temporary QA lab: real key presses as fast as a hardware scanner sends them. Never merged.
const vk = (c) => (/[0-9]/.test(c) ? { code: 'Digit' + c, key: c, vk: c.charCodeAt(0) } : /[A-Z]/.test(c) ? { code: 'Key' + c, key: c, vk: c.charCodeAt(0), shift: true } : /[a-z]/.test(c) ? { code: 'Key' + c.toUpperCase(), key: c, vk: c.toUpperCase().charCodeAt(0) } : { code: 'Minus', key: '-', vk: 189 });
export async function shoot(cdp, code, { gap = 3, suffix = 'Enter' } = {}) {
    if (cdp.keyboard) { // Safari and Firefox: the browser's own keyboard, one key after the other without a pause
        for (const c of code) await cdp.keyboard.press(/[a-z]/.test(c) ? c : (/[A-Z]/.test(c) ? 'Shift+Key' + c : (/[0-9]/.test(c) ? 'Digit' + c : 'Minus'))); if (suffix) await cdp.keyboard.press(suffix); return;
    }
    const jobs = []; const key = (type, k) => jobs.push(cdp.send('Input.dispatchKeyEvent', Object.assign({ type, code: k.code, key: k.key, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk, modifiers: k.shift ? 8 : 0 }, type === 'keyDown' && k.text !== undefined ? { text: k.text, unmodifiedText: k.text } : {})));
    for (const c of code) { const k = vk(c); k.text = c; if (k.shift) key('rawKeyDown', { code: 'ShiftLeft', key: 'Shift', vk: 16, shift: true }); key('keyDown', k); key('keyUp', k); if (k.shift) key('keyUp', { code: 'ShiftLeft', key: 'Shift', vk: 16 }); if (gap) await new Promise((r) => setTimeout(r, gap)); }
    if (suffix === 'Enter') { key('keyDown', { code: 'Enter', key: 'Enter', vk: 13, text: '\r' }); key('keyUp', { code: 'Enter', key: 'Enter', vk: 13 }); } else if (suffix === 'Tab') { key('keyDown', { code: 'Tab', key: 'Tab', vk: 9, text: '' }); key('keyUp', { code: 'Tab', key: 'Tab', vk: 9 }); }
    await Promise.all(jobs);
}
