import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ read: vi.fn(), register: vi.fn() }));
vi.mock('@capacitor/core', () => ({ registerPlugin: (name: string) => { h.register(name); return { read: h.read }; } }));

const android = () => { (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' }; };

beforeEach(() => { vi.resetModules(); h.read.mockReset(); h.register.mockClear(); });
afterEach(() => { delete (window as any).Capacitor; });

it('APK ៖ អានពេលដេកសរុបពី plugin ZoeBootClock', async () => {
    android();
    h.read.mockResolvedValue({ sleptMs: 61000 });
    const { readNativeSleptMs } = await import('../../../../../ZoeW/src/platform/boot-clock');
    expect(await readNativeSleptMs()).toBe(61000);
    expect(h.register).toHaveBeenCalledWith('ZoeBootClock');
});

it('web និង iPhone ៖ មិនហៅ plugin និងមិននាំចូល Capacitor', async () => {
    const { readNativeSleptMs } = await import('../../../../../ZoeW/src/platform/boot-clock');
    expect(await readNativeSleptMs()).toBeNull();
    (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' };
    expect(await readNativeSleptMs()).toBeNull();
    expect(h.register).not.toHaveBeenCalled();
    expect(h.read).not.toHaveBeenCalled();
});

it('APK ចាស់គ្មាន plugin ឬតម្លៃខុស ➜ null ហើយឈប់ហៅ plugin ដែលគ្មាន', async () => {
    android();
    const { readNativeSleptMs } = await import('../../../../../ZoeW/src/platform/boot-clock');
    for (const bad of [{ sleptMs: -1 }, { sleptMs: 'x' }, {}, null]) {
        h.read.mockResolvedValueOnce(bad);
        expect(await readNativeSleptMs()).toBeNull();
    }
    h.read.mockRejectedValueOnce(new Error('busy'));
    expect(await readNativeSleptMs()).toBeNull();
    h.read.mockRejectedValueOnce(Object.assign(new Error('not implemented'), { code: 'UNIMPLEMENTED' }));
    expect(await readNativeSleptMs()).toBeNull();
    const calls = h.read.mock.calls.length;
    expect(await readNativeSleptMs()).toBeNull();
    expect(h.read.mock.calls.length).toBe(calls);
});

it('Java ពិត ៖ ពេលដេក = elapsedRealtime − uptimeMillis ហើយ register មុន super.onCreate', async () => {
    const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
    const { execFileSync } = await import('node:child_process');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zoe-boot-clock-java-'));
    const sources: Record<string, string> = {
        'android/os/SystemClock.java': `package android.os; public class SystemClock { public static long uptime=0, elapsed=0; public static long uptimeMillis(){return uptime;} public static long elapsedRealtime(){return elapsed;} }`,
        'com/getcapacitor/JSObject.java': `package com.getcapacitor; public class JSObject extends java.util.HashMap<String,Object>{}`,
        'com/getcapacitor/Plugin.java': `package com.getcapacitor; public class Plugin {}`,
        'com/getcapacitor/PluginCall.java': `package com.getcapacitor; public class PluginCall { public JSObject result; public void resolve(JSObject o){result=o;} }`,
        'com/getcapacitor/PluginMethod.java': `package com.getcapacitor; public @interface PluginMethod {}`,
        'com/getcapacitor/annotation/CapacitorPlugin.java': `package com.getcapacitor.annotation; public @interface CapacitorPlugin { String name(); }`,
        'com/zoesystem/zoew/Probe.java': `package com.zoesystem.zoew;
import android.os.SystemClock; import com.getcapacitor.*;
public class Probe {
static long read(long uptime,long elapsed){SystemClock.uptime=uptime;SystemClock.elapsed=elapsed;PluginCall c=new PluginCall();new BootClockPlugin().read(c);return (Long)c.result.get("sleptMs");}
public static void main(String[] args){
if(read(5000,5000)!=0)throw new AssertionError("awake");
if(read(5000,605000)!=600000)throw new AssertionError("slept");
if(read(9000,8000)!=0)throw new AssertionError("negative");
System.out.print("PASS boot clock");
}}
`
    };
    try {
        for (const [file, source] of Object.entries(sources)) { const target = path.join(root, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, source); }
        const plugin = path.resolve(__dirname, '../../../../../ZoeW/android/app/src/main/java/com/zoesystem/zoew/BootClockPlugin.java');
        execFileSync('java', ['--module', 'jdk.compiler/com.sun.tools.javac.Main', '-d', root, plugin, ...Object.keys(sources).map((p) => path.join(root, p))], { timeout: 20000 });
        expect(execFileSync('java', ['-cp', root, 'com.zoesystem.zoew.Probe'], { timeout: 10000, encoding: 'utf8' })).toBe('PASS boot clock');
        const source = fs.readFileSync(plugin, 'utf8');
        expect(source).toContain('@CapacitorPlugin(name = "ZoeBootClock")');
        expect(/\/\/|\/\*/.test(source.replace(/"(?:[^"\\]|\\.)*"/g, '""'))).toBe(false);
        const main = fs.readFileSync(path.resolve(plugin, '../MainActivity.java'), 'utf8');
        expect(main.indexOf('registerPlugin(BootClockPlugin.class);')).toBeGreaterThan(-1);
        expect(main.indexOf('registerPlugin(BootClockPlugin.class);')).toBeLessThan(main.indexOf('super.onCreate(savedInstanceState);'));
        const shell = fs.readFileSync(path.resolve(__dirname, '../../../../../ZoeW/src/app/lifecycle/native-shell.ts'), 'utf8');
        expect(shell).toContain('setServerClockSuspensionProbe(readNativeSleptMs)');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
}, 40000);
