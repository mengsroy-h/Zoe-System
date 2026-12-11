import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const h = vi.hoisted(() => ({ hold: vi.fn(), register: vi.fn() }));
vi.mock('@capacitor/core', () => ({ registerPlugin: (name: string) => { h.register(name); return { hold: h.hold }; } }));
const android = path.resolve(__dirname, '../../../../../ZoeW/android/app/src/main');
const javaDir = path.join(android, 'java/com/zoesystem/zoew');
const apk = () => { (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' }; };
async function wrapper() {
    vi.resetModules();
    return import('../../../../../ZoeW/src/platform/sign-keep-alive');
}
beforeEach(() => { h.hold.mockReset().mockResolvedValue({ held: true }); h.register.mockClear(); });
afterEach(() => { delete (window as any).Capacitor; });
it('web/iOS ➜ មិនផ្ទុក plugin ហើយមិនហៅ native', async () => {
    const { holdSignKeepAlive } = await wrapper();
    await holdSignKeepAlive(true); await holdSignKeepAlive(false);
    expect(h.register).not.toHaveBeenCalled(); expect(h.hold).not.toHaveBeenCalled();
});
it('APK ➜ ផ្ញើតែពេលតម្លៃប្តូរ តាមលំដាប់ · plugin បរាជ័យ ➜ ការហៅបន្ទាប់ព្យាយាមម្ដងទៀត', async () => {
    apk();
    const { holdSignKeepAlive, SIGN_KEEP_ALIVE_PLUGIN_NAME } = await wrapper();
    await Promise.all([holdSignKeepAlive(true), holdSignKeepAlive(true), holdSignKeepAlive(false), holdSignKeepAlive(false)]);
    expect(h.register).toHaveBeenCalledWith(SIGN_KEEP_ALIVE_PLUGIN_NAME);
    expect(h.hold.mock.calls.map(([o]) => o.pending)).toEqual([true, false]);
    h.hold.mockRejectedValueOnce(new Error('not implemented'));
    await holdSignKeepAlive(true);
    await holdSignKeepAlive(true);
    expect(h.hold.mock.calls.map(([o]) => o.pending)).toEqual([true, false, true, true]);
});
const stubs: Record<string, string> = {
    'android/content/Context.java': `package android.content; public class Context { public static int starts=0, stops=0; public <T> T getSystemService(Class<T> c){return c.cast(android.app.NotificationManager.instance);} public boolean stopService(Intent i){if(i.target!=com.zoesystem.zoew.SignKeepAliveService.class)throw new AssertionError();com.zoesystem.zoew.Probe.stopService();stops++;return true;} public String getString(int id){return "s"+id;} public android.content.pm.PackageManager getPackageManager(){return new android.content.pm.PackageManager();} public String getPackageName(){return "com.zoesystem.zoew";} }`,
    'android/content/Intent.java': `package android.content; public class Intent { public Class<?> target; public Intent(Context c, Class<?> t){target=t;} public Intent(){} }`,
    'android/content/pm/PackageManager.java': `package android.content.pm; public class PackageManager { public android.content.Intent getLaunchIntentForPackage(String p){if(!"com.zoesystem.zoew".equals(p))throw new AssertionError();return new android.content.Intent();} }`,
    'android/content/pm/ServiceInfo.java': `package android.content.pm; public class ServiceInfo { public static final int FOREGROUND_SERVICE_TYPE_SHORT_SERVICE=2048; }`,
    'android/app/Notification.java': `package android.app; public class Notification { public int icon; public CharSequence title, text; public boolean ongoing, silent, intent; }`,
    'android/app/NotificationChannel.java': `package android.app; public class NotificationChannel { public String id; public CharSequence name; public int importance; public boolean badge=true; public NotificationChannel(String i, CharSequence n, int imp){id=i;name=n;importance=imp;} public void setShowBadge(boolean b){badge=b;} }`,
    'android/app/NotificationManager.java': `package android.app; public class NotificationManager { public static final int IMPORTANCE_LOW=2; public static final NotificationManager instance=new NotificationManager(); public static java.util.List<NotificationChannel> channels=new java.util.ArrayList<>(); public void createNotificationChannel(NotificationChannel c){channels.add(c);} }`,
    'android/app/PendingIntent.java': `package android.app; public class PendingIntent { public static final int FLAG_IMMUTABLE=67108864, FLAG_UPDATE_CURRENT=134217728; public static int flags; public static PendingIntent getActivity(android.content.Context c,int r,android.content.Intent i,int f){flags=f;return new PendingIntent();} }`,
    'android/app/Service.java': `package android.app; public abstract class Service extends android.content.Context { public static final int START_NOT_STICKY=2; public static int stopped=0, plain=0, typed=0, type=-1, id=-1; public static boolean refuse=false; public static Notification shown; public abstract int onStartCommand(android.content.Intent i,int f,int s); public void startForeground(int i, Notification n){if(refuse)throw new IllegalStateException();plain++;id=i;shown=n;} public void startForeground(int i, Notification n, int t){if(refuse)throw new IllegalStateException();typed++;id=i;type=t;shown=n;} public static Runnable onStop; public void stopSelf(){stopped++;if(onStop!=null)onStop.run();} public void onTimeout(int s){} public void onTimeout(int s,int t){} public void onTaskRemoved(android.content.Intent i){} public void onDestroy(){} public abstract android.os.IBinder onBind(android.content.Intent i); }`,
    'android/os/Build.java': `package android.os; public class Build { public static class VERSION { public static int SDK_INT=36; } public static class VERSION_CODES { public static final int O=26, UPSIDE_DOWN_CAKE=34; } }`,
    'android/os/IBinder.java': `package android.os; public interface IBinder {}`,
    'android/os/Looper.java': `package android.os; public class Looper { public static Looper getMainLooper(){return new Looper();} }`,
    'android/os/Handler.java': `package android.os; public class Handler { public static java.util.List<Runnable> delayed=new java.util.ArrayList<>(); public static long lastDelay=-1; public Handler(Looper l){} public boolean post(Runnable r){r.run();return true;} public boolean postDelayed(Runnable r,long ms){lastDelay=ms;delayed.add(r);return true;} public void removeCallbacks(Runnable r){delayed.removeIf(x->x==r);} public static void fire(){for(Runnable r:new java.util.ArrayList<>(delayed)){delayed.remove(r);r.run();}} }`,
    'androidx/core/content/ContextCompat.java': `package androidx.core.content; public class ContextCompat { public static boolean refuse=false, deliver=false; public static int attempts=0; public static java.util.List<Runnable> queued=new java.util.ArrayList<>(); public static void startForegroundService(android.content.Context c, android.content.Intent i){attempts++;if(i.target!=com.zoesystem.zoew.SignKeepAliveService.class)throw new AssertionError();if(refuse)throw new IllegalStateException("background");android.content.Context.starts++;queued.add(com.zoesystem.zoew.Probe::deliver);if(deliver)run();} public static void run(){for(Runnable r:new java.util.ArrayList<>(queued)){queued.remove(r);r.run();}} }`,
    'androidx/core/app/NotificationCompat.java': `package androidx.core.app; public class NotificationCompat { public static final int PRIORITY_LOW=-1; public static final String CATEGORY_PROGRESS="progress"; public static class Builder { final android.app.Notification n=new android.app.Notification(); public Builder(android.content.Context c,String ch){if(!"zoew_sign".equals(ch))throw new AssertionError();} public Builder setSmallIcon(int i){n.icon=i;return this;} public Builder setContentTitle(CharSequence t){n.title=t;return this;} public Builder setContentText(CharSequence t){n.text=t;return this;} public Builder setOngoing(boolean b){n.ongoing=b;return this;} public Builder setOnlyAlertOnce(boolean b){return this;} public Builder setSilent(boolean b){n.silent=b;return this;} public Builder setPriority(int p){return this;} public Builder setCategory(String c){return this;} public Builder setContentIntent(android.app.PendingIntent p){n.intent=p!=null;return this;} public android.app.Notification build(){return n;} } }`,
    'com/zoesystem/zoew/R.java': `package com.zoesystem.zoew; public final class R { public static final class string { public static final int sign_keep_alive_channel=1, sign_keep_alive_title=2, sign_keep_alive_text=3; } public static final class drawable { public static final int ic_stat_notify=9; } }`,
    'com/getcapacitor/JSObject.java': `package com.getcapacitor; public class JSObject extends java.util.HashMap<String,Object>{}`,
    'com/getcapacitor/Plugin.java': `package com.getcapacitor; public class Plugin { public android.content.Context getContext(){return new android.content.Context();} public void load(){} protected void handleOnResume(){} protected void handleOnPause(){} protected void handleOnDestroy(){} }`,
    'com/getcapacitor/PluginCall.java': `package com.getcapacitor; public class PluginCall { public JSObject result; public Boolean value; public PluginCall(Boolean v){value=v;} public Boolean getBoolean(String k, Boolean d){if(!"pending".equals(k))throw new AssertionError();return value==null?d:value;} public void resolve(JSObject o){result=o;} }`,
    'com/getcapacitor/PluginMethod.java': `package com.getcapacitor; public @interface PluginMethod {}`,
    'com/getcapacitor/annotation/CapacitorPlugin.java': `package com.getcapacitor.annotation; public @interface CapacitorPlugin { String name(); }`,
    'com/zoesystem/zoew/Probe.java': `package com.zoesystem.zoew;
import android.app.*; import android.content.Context; import android.os.*; import androidx.core.content.ContextCompat; import com.getcapacitor.*;
public class Probe {
static void check(boolean b,String m){if(!b)throw new AssertionError(m);}
static boolean hold(SignKeepAlivePlugin p,Boolean v){PluginCall c=new PluginCall(v);p.hold(c);return Boolean.TRUE.equals(c.result.get("held"));}
static SignKeepAliveService live; static int commands=0;
public static void deliver(){if(live==null)live=new SignKeepAliveService();live.onStartCommand(null,0,++commands);}
static void destroy(){if(live!=null){SignKeepAliveService s=live;live=null;s.onDestroy();}}
public static void stopService(){check(SignKeepAliveService.foreground&&live!=null,"stopService before startForeground crashes the app");destroy();}
public static void main(String[] args){
Service.onStop=Probe::destroy;
if(args[0].equals("early")){SignKeepAlivePlugin p=new SignKeepAlivePlugin();
hold(p,true);p.handleOnPause();check(Context.starts==1&&ContextCompat.queued.size()==1,"start queued");
p.handleOnResume();check(Context.stops==0,"no stopService before startForeground");
ContextCompat.run();check(Service.typed==1&&Service.stopped==1&&live==null&&!SignKeepAliveService.foreground&&Handler.delayed.isEmpty(),"late start shows then stops itself");
p.handleOnPause();check(Context.starts==2,"next pause starts again");
check(!hold(p,false)&&Context.stops==0,"release before foreground sends no stop");
hold(p,true);check(Context.starts==3,"start again before first command");
ContextCompat.run();check(live!=null&&SignKeepAliveService.foreground&&Service.typed==3&&Service.stopped==1&&Handler.delayed.size()==1,"latest wish keeps service");
p.handleOnResume();check(Context.stops==1&&live==null&&Handler.delayed.isEmpty(),"running service stopped on resume");
p.handleOnPause();ContextCompat.run();Handler.fire();check(live==null&&!SignKeepAliveService.foreground,"own ceiling ends service");
p.handleOnResume();check(Context.stops==1,"ended service not stopped again");
System.out.print("PASS sign keep alive");return;}
if(args[0].equals("plugin")){ContextCompat.deliver=true;SignKeepAlivePlugin p=new SignKeepAlivePlugin();
check(!hold(p,true)&&Context.starts==0,"foreground hold starts nothing");
p.handleOnPause();check(Context.starts==1,"pause with pending starts");
check(hold(p,true)&&Context.starts==1,"no second start");
p.handleOnResume();check(Context.stops==1,"resume stops");
p.handleOnPause();check(Context.starts==2,"pending kept across resume");
check(!hold(p,false)&&Context.stops==2,"release stops");
p.handleOnResume();check(Context.stops==2,"nothing to stop");
p.handleOnPause();check(Context.starts==2,"no pending no start");
check(hold(p,true)&&Context.starts==3,"background hold starts");
check(!hold(p,null)&&Context.stops==3,"missing value releases");
hold(p,true);check(Context.starts==4,"restart in background");
p.handleOnDestroy();check(Context.stops==4,"destroy stops");
p.handleOnResume();p.handleOnPause();check(Context.starts==4,"destroy clears pending");
ContextCompat.refuse=true;int tries=ContextCompat.attempts;check(!hold(p,true)&&Context.starts==4&&ContextCompat.attempts==tries+1,"refused start not held");
p.handleOnResume();check(Context.stops==4,"refused start never stopped");
p.handleOnPause();check(ContextCompat.attempts==tries+2,"refused start retried on next pause");
ContextCompat.refuse=false;p.handleOnResume();p.handleOnPause();check(Context.starts==5,"allowed again");
System.out.print("PASS sign keep alive");return;}
int sdk=Integer.parseInt(args[1]);Build.VERSION.SDK_INT=sdk;Service.onStop=null;SignKeepAliveService.wanted=true;SignKeepAliveService s=new SignKeepAliveService();
if(args[0].equals("refuse")){Service.refuse=true;s.onStartCommand(null,0,1);check(Service.stopped==1&&Handler.delayed.isEmpty(),"refused foreground stops");System.out.print("PASS sign keep alive");return;}
int r=s.onStartCommand(null,0,1);
check(r==Service.START_NOT_STICKY,"not sticky");
check(Service.id==7106&&Service.shown.icon==9&&"s2".equals(String.valueOf(Service.shown.title))&&"s3".equals(String.valueOf(Service.shown.text))&&Service.shown.ongoing&&Service.shown.silent&&Service.shown.intent,"notification");
check((PendingIntent.flags&PendingIntent.FLAG_IMMUTABLE)!=0,"immutable intent");
if(sdk>=34)check(Service.typed==1&&Service.plain==0&&Service.type==2048,"short service type");else check(Service.plain==1&&Service.typed==0,"plain foreground");
if(sdk>=26)check(NotificationManager.channels.size()==1&&NotificationManager.channels.get(0).importance==NotificationManager.IMPORTANCE_LOW&&"zoew_sign".equals(NotificationManager.channels.get(0).id)&&!NotificationManager.channels.get(0).badge,"low channel");else check(NotificationManager.channels.isEmpty(),"no channel before O");
check(Handler.lastDelay==SignKeepAliveService.HOLD_MAX_MS&&Handler.delayed.size()==1,"own ceiling");
s.onStartCommand(null,0,2);check(Handler.delayed.size()==1,"one ceiling");
Handler.fire();check(Service.stopped==1,"ceiling stops");
s.onTimeout(1);check(Service.stopped==2,"timeout stops");
s.onTimeout(1,2048);check(Service.stopped==3,"typed timeout stops");
s.onTaskRemoved(null);check(Service.stopped==4,"swipe stops");
s.onStartCommand(null,0,3);s.onDestroy();check(Handler.delayed.isEmpty(),"destroy clears ceiling");
check(s.onBind(null)==null,"not bound");
SignKeepAliveService.wanted=false;int shown=Service.typed+Service.plain;s.onStartCommand(null,0,4);check(Service.typed+Service.plain==shown+1&&Service.stopped==5&&Handler.delayed.isEmpty(),"unwanted start shows then stops");
System.out.print("PASS sign keep alive");}}
`
};
it.each([['plugin', '36'], ['early', '36'], ['service', '36'], ['service', '34'], ['service', '33'], ['service', '24'], ['refuse', '36']])('Java ពិត %s SDK %s ៖ service ចាប់ផ្តើមតែពេលចេញពី App ខណៈមានការងារ · ឈប់ពេលត្រឡប់ · ពេលអស់ការងារ · មិនហៅ stopService មុន startForeground · ពេលអស់ម៉ោង · ពេលអូសបិទ · shortService លើ Android 14+', async (scenario, sdk) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zoe-sign-keep-'));
    try {
        for (const [file, source] of Object.entries(stubs)) { const target = path.join(root, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, source); }
        const sources = ['SignKeepAlivePlugin.java', 'SignKeepAliveService.java'].map((f) => path.join(javaDir, f));
        execFileSync('java', ['--module', 'jdk.compiler/com.sun.tools.javac.Main', '-d', root, ...sources, ...Object.keys(stubs).map((p) => path.join(root, p))], { timeout: 20000 });
        expect(execFileSync('java', ['-cp', root, 'com.zoesystem.zoew.Probe', scenario, sdk], { timeout: 10000, encoding: 'utf8' })).toBe('PASS sign keep alive');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
}, 40000);
it('Manifest · MainActivity · strings ៖ service មិន exported · shortService · សិទ្ធិ FOREGROUND_SERVICE តែមួយ · plugin ចុះឈ្មោះមុន super.onCreate · ឈ្មោះ plugin ស្មើ JS', async () => {
    const manifest = fs.readFileSync(path.join(android, 'AndroidManifest.xml'), 'utf8');
    const main = fs.readFileSync(path.join(javaDir, 'MainActivity.java'), 'utf8');
    const plugin = fs.readFileSync(path.join(javaDir, 'SignKeepAlivePlugin.java'), 'utf8');
    const strings = fs.readFileSync(path.join(android, 'res/values/strings.xml'), 'utf8');
    const { SIGN_KEEP_ALIVE_PLUGIN_NAME } = await wrapper();
    const service = (manifest.match(/<service\b[^>]*>/g) || []);
    expect(service).toHaveLength(1);
    expect(service[0]).toMatch(/android:name="\.SignKeepAliveService"/);
    expect(service[0]).toMatch(/android:exported="false"/);
    expect(service[0]).toMatch(/android:foregroundServiceType="shortService"/);
    const permissions = [...manifest.matchAll(/<uses-permission\s+android:name="([^"]+)"/g)].map((m) => m[1]);
    expect(permissions).toContain('android.permission.FOREGROUND_SERVICE');
    expect(permissions.filter((p) => p.startsWith('android.permission.FOREGROUND_SERVICE_'))).toEqual([]);
    expect(main.indexOf('registerPlugin(SignKeepAlivePlugin.class);')).toBeGreaterThan(-1);
    expect(main.indexOf('registerPlugin(SignKeepAlivePlugin.class);')).toBeLessThan(main.indexOf('super.onCreate(savedInstanceState);'));
    expect(plugin).toContain(`@CapacitorPlugin(name = "${SIGN_KEEP_ALIVE_PLUGIN_NAME}")`);
    for (const name of ['sign_keep_alive_channel', 'sign_keep_alive_title', 'sign_keep_alive_text']) expect(strings).toMatch(new RegExp(`<string name="${name}">[^<]*ZTO[^<]*</string>`));
});
