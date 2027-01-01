#!/usr/bin/env bash
# បើក APK លើ emulator ពិត ៖ ដំឡើងបាន · MainActivity នៅមុខ · គ្មាន crash · អត្ថបទ App លេច ហើយមិនស្ថិតក្រោមរបាស្ថានភាព
# ឬរបា Back (WebView ចាប់ពី 80 ៖ JS របស់ App ជា es2020) · រូបអេក្រង់សម្រាប់មើលដោយភ្នែក។
#   SYSTEM_IMAGE='system-images;android-34;google_apis;x86_64' bash tools/audit-tools/android-launch-check.sh <apk> <ថតរូប>
# ⛔ APK sign ដោយ key បណ្ដោះអាសន្នដែលបង្កើតនៅទីនេះ (មិនមែន keystore របស់ Release) ➜ ប្រើសម្រាប់សាកតែប៉ុណ្ណោះ។
set -euo pipefail
# ⛔ `grep -P '\x{1780}'` បដិសេធក្រោម locale C ➜ អត្ថបទខ្មែរមើលមិនឃើញ ➜ កំណត់ UTF-8 ច្បាស់
export LC_ALL=C.UTF-8

APK=$1
SHOTS=$2
IMAGE=${SYSTEM_IMAGE:?}
APP=com.zoesystem.zoew
SDK=${ANDROID_HOME:?}
WORK=$(mktemp -d)
EMULATOR_PID=''
# ⛔ emulator សរសេរឯកសារបន្តពេលកំពុងបិទ ➜ រង់ចាំវាបិទសិន ទើបលុបថត · ការសម្អាតមិនប្តូរលទ្ធផលតេស្តឡើយ
cleanup() {
    local result=$?
    if [ -n "$EMULATOR_PID" ]; then
        timeout 20 "$SDK/platform-tools/adb" emu kill 3>&- > /dev/null 2>&1 || true
        for _ in $(seq 1 30); do kill -0 "$EMULATOR_PID" 2> /dev/null || break; sleep 1; done
        kill -9 "$EMULATOR_PID" 2> /dev/null || true
    fi
    rm -rf "$WORK" 2> /dev/null || true
    exit "$result"
}
trap cleanup EXIT
fail() { echo "::error::$1"; exit 1; }
mkdir -p "$SHOTS"

if [ -e /dev/kvm ] && [ ! -w /dev/kvm ]; then sudo chmod 666 /dev/kvm; fi
SDKMANAGER=$(ls -d "$SDK"/cmdline-tools/*/bin/sdkmanager | tail -1)
AVDMANAGER=${SDKMANAGER%sdkmanager}avdmanager
if ! "$SDKMANAGER" --list 2> /dev/null | grep -F "$IMAGE " > /dev/null; then
    "$SDKMANAGER" --list 2> /dev/null | grep -oE "system-images;$(echo "$IMAGE" | cut -d';' -f2);[a-z0-9_]+;x86_64" | sort -u || true
    fail "គ្មាន ${IMAGE}"
fi
{ yes || true; } | "$SDKMANAGER" --install 'emulator' 'platform-tools' "$IMAGE" > "$WORK/sdk.txt" 2>&1 || { tail -20 "$WORK/sdk.txt"; fail "ដំឡើង ${IMAGE} មិនបាន"; }
export ANDROID_AVD_HOME="$WORK/avd"
mkdir -p "$ANDROID_AVD_HOME"
echo no | "$AVDMANAGER" create avd -n zoe -k "$IMAGE" -d pixel_6 > "$WORK/avd.txt" 2>&1 || { cat "$WORK/avd.txt"; fail 'បង្កើត emulator មិនបាន'; }

BUILD_TOOLS=$(ls -d "$SDK"/build-tools/*/ | sort -V | tail -1)
keytool -genkeypair -keystore "$WORK/test.p12" -storetype PKCS12 -storepass android -alias test -keyalg RSA -keysize 2048 -validity 2 -dname 'CN=ZoeW launch check' 2> /dev/null
"$BUILD_TOOLS/zipalign" -f 4 "$APK" "$WORK/aligned.apk"
"$BUILD_TOOLS/apksigner" sign --ks "$WORK/test.p12" --ks-pass pass:android --out "$WORK/app.apk" "$WORK/aligned.apk"

# ⛔ RAM 3 GB មិនគ្រប់ឲ្យ Android 17 ក្រោយ boot ដំបូង ➜ lowmemorykiller បិទ App រួមទាំង launcher (A853) ➜ 6 GB
"$SDK/emulator/emulator" -avd zoe -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 6144 > "$WORK/emulator.txt" 2>&1 &
EMULATOR_PID=$!
ADB="$SDK/platform-tools/adb"
# ⛔ emulator គាំង ➜ adb រង់ចាំរហូតអស់ម៉ោង job ដោយគ្មានមូលហេតុ ➜ រាល់ការហៅមានកំណត់ពេល ហើយឈប់ភ្លាមពីកន្លែងណាក៏ដោយ
# ($$ = shell ដើម ទោះហៅក្នុង $(…) ឬ pipe ឬមាន `|| true`)
adb() {
    local limit=${ADB_LIMIT:-60} code=0 began=$EPOCHREALTIME
    [ "$1" != install ] || limit=${ADB_INSTALL_LIMIT:-180}
    timeout -k 5 "$limit" "$ADB" "$@" 3>&- || code=$?
    # ⛔ `adb shell` បញ្ជូនលេខរបស់ពាក្យក្នុងទូរស័ព្ទមកវិញ ៖ 137 = ដំណើរការនោះត្រូវ kill ភ្លាម មិនមែន adb ជាប់ ➜ ផ្ទៀងពេលពិតផង (A1106)
    case $code in
        124 | 137)
            if [ $(((${EPOCHREALTIME/./} - ${began/./}) / 1000000)) -ge "$limit" ]; then
                echo "adb មិនឆ្លើយក្នុង ${limit} វិនាទី ៖ adb $*" > "$WORK/stuck.txt"; kill -USR1 $$
            fi ;;
    esac
    return "$code"
}
# សារទៅ stdout ដើម (3) ៖ ពាក្យបញ្ជាដែលជាប់អាចកំពុងបញ្ជូន stdout ទៅឯកសារ · ⛔ adb មិនត្រូវកាន់ 3 (server របស់វានៅរស់ក្រោយ script ចប់)
exec 3>&1
stuck() { { tail -20 "$WORK/emulator.txt"; fail "$(< "$WORK/stuck.txt")"; } >&3; }
trap stuck USR1
timeout 120 "$ADB" wait-for-device 3>&- || { tail -20 "$WORK/emulator.txt"; fail 'emulator មិនឆ្លើយ'; }
booted=''
# ⛔ adb អាចជាប់ពេល emulator កំពុង boot ➜ សួរម្តងទៀត · កំណត់ពេលសរុបដដែល
boot_deadline=$((SECONDS + ${BOOT_DEADLINE:-240}))
while [ "$SECONDS" -lt "$boot_deadline" ]; do
    booted=$(timeout -k 5 "${ADB_BOOT_LIMIT:-10}" "$ADB" shell getprop sys.boot_completed 2>/dev/null 3>&- | tr -d '\r' || true)
    [ "$booted" = 1 ] && break
    sleep 2
done
[ "$booted" = 1 ] || { tail -20 "$WORK/emulator.txt"; fail 'emulator boot មិនចប់'; }
# ⛔ កុំប្រើ `input keyevent` ពេល launcher មិនទាន់មាន window ៖ Android រង់ចាំ 5 វិនាទី ➜ ផ្ទាំង «Pixel Launcher isn't responding» បាំង App (A853)
adb shell wm dismiss-keyguard || true
# ⛔ `$(…)` ពីរក្នុងពាក្យតែមួយ ៖ trap រវាងវាធ្វើឲ្យ bash អានបន្ទាត់ខុស (exit 2) ➜ ដាក់ក្នុងអថេរ
release=$(adb shell getprop ro.build.version.release | tr -d '\r' || true)
api=$(adb shell getprop ro.build.version.sdk | tr -d '\r' || true)
echo "Android ${release} (API ${api})"
memory() { adb shell cat /proc/meminfo 2> /dev/null | tr -d '\r' | grep -E '^(MemTotal|MemAvailable|SwapTotal):' | tr -s ' ' | paste -sd' ' || true; }
echo "RAM ៖ $(memory)"
adb shell dumpsys webviewupdate 2>/dev/null | grep -i 'current webview package' || true
WEBVIEW=$(adb shell dumpsys webviewupdate 2>/dev/null | tr -d '\r' | sed -n 's/.*[Cc]urrent [Ww]eb[Vv]iew package.*, \([0-9]*\)\..*/\1/p' | head -1)

for try in 1 2 3 4 5; do
    if adb install -r "$WORK/app.apk"; then break; fi
    [ "$try" = 5 ] && fail 'ដំឡើង APK មិនបាន'
    sleep 5
done
adb logcat -c || true
adb shell am start -W -n "$APP/.MainActivity"
sleep 20
adb exec-out screencap -p > "$SHOTS/open.png"
app_pid() { adb shell pidof "$APP" 2> /dev/null | tr -d '\r' || true; }
# ⛔ ប្រព័ន្ធបើក process ថ្មីជំនួសវិញ ➜ PID នៅមាន ទោះ App ទើបគាំង ➜ អានមូលហេតុដែល Android កត់ទុក (API 30+) មិនមែនតែ PID
collect() {
    adb logcat -d > "$SHOTS/logcat.txt" 2> /dev/null || true
    adb logcat -b events -d > "$SHOTS/events.txt" 2> /dev/null || true
    { adb shell dumpsys activity exit-info "$APP" 2> /dev/null || true; } | tr -d '\r' > "$SHOTS/exit-info.txt"
}
dump_ui() {
    adb shell rm -f /sdcard/zoe-ui.xml 2> /dev/null || true
    adb shell uiautomator dump /sdcard/zoe-ui.xml > "$SHOTS/$1.txt" 2>&1 || echo "uiautomator ចប់ដោយលេខ $? ➜ អានអេក្រង់មិនបានលើកនេះ"
    adb exec-out cat /sdcard/zoe-ui.xml > "$SHOTS/$1.xml" 2> /dev/null || true
}
app_text() { grep -oE '<node [^>]*>' "$SHOTS/$1.xml" | grep "package=\"$APP\"" | grep -v 'class="android.webkit.WebView"' | grep -P ' text="[^"]*[\x{1780}-\x{17FF}]' > /dev/null; }
screen() {
    echo '--- អេក្រង់ (uiautomator)'; cat "$SHOTS/$1.txt" 2> /dev/null || true
    { grep -oE 'package="[^"]*"' "$SHOTS/$1.xml" 2> /dev/null || true; } | sort | uniq -c
    { grep -oE ' text="[^"]+"' "$SHOTS/$1.xml" 2> /dev/null || true; } | head -12
    echo '--- window នៅមុខ'; grep -E 'mCurrentFocus|mFocusedApp|Application Not Responding|Application Error' "$SHOTS/window.txt" | sort -u | head -8 || true
    echo '--- ANR'; grep -E 'am_anr|am_crash' "$SHOTS/events.txt" | cut -c1-240 | tail -8 || true
    echo '--- console របស់ WebView'; grep -E 'Capacitor|chromium|cr_|Zoe' "$SHOTS/logcat.txt" | tail -40 | cut -c1-260 || true
}
# អ្វីនៅពីលើ App ៖ Activity ដែលនៅមុខ និងលំដាប់ដែលប្រព័ន្ធប្តូរវា
front() {
    lowmem
    echo '--- Activity នៅមុខ'; grep -E 'ResumedActivity|mFocusedApp|topActivity=' "$SHOTS/activities.txt" | sort -u | head -12 | cut -c1-200 || true
    echo '--- លំដាប់ Activity'; grep -E 'wm_(set_resumed_activity|on_resume_called|on_paused_called|on_stop_called|task_to_front|create_activity|restart_activity|finish_activity|new_intent|pause_activity)|am_(anr|crash|kill)' "$SHOTS/events.txt" | tail -40 | cut -c1-220 || true
}
lowmem() {
    echo "--- RAM ៖ $(memory)"
    echo "កម្មវិធីដែល lowmemorykiller បិទ ៖ $(grep -cE "lowmemorykiller *: Kill '" "$SHOTS/logcat.txt" || true)"
    grep -E "lowmemorykiller *: Kill '($APP|com\.google\.android\.webview)" "$SHOTS/logcat.txt" | head -5 | cut -c1-300 || true
}
why() {
    lowmem
    echo '--- មូលហេតុដែល Android កត់ (exit-info)'; grep -E 'reason=|description=' "$SHOTS/exit-info.txt" | head -20 || true
    echo '--- ព្រឹត្តិការណ៍ process'; grep -E "am_(proc_died|proc_start|kill|crash|anr|low_memory)" "$SHOTS/events.txt" | grep -E "$APP|webview|low_memory" | tail -20 || true
    echo '--- logcat'; grep -E "$APP|libc +:|DEBUG +:|chromium|Render process|lowmemorykiller|AndroidRuntime" "$SHOTS/logcat.txt" | tail -60 | cut -c1-240 || true
}
# ⛔ WebView ចាស់ (113 លើ image Android 14) កាន់ខ្សែ stable ទៅ font provider របស់ Play services ➜ Play services ចាប់ផ្តើមឡើងវិញ ➜ Android បិទ App
# (WebView 133 ឡើងទៅ គ្មានខ្សែនេះ)។ បើកឡើងវិញតែពេល Android សរសេរមូលហេតុនេះផ្ទាល់ · មូលហេតុផ្សេង = ក្រហម
restarts=0
handled=''
revive() {
    local killed
    collect
    killed=$(grep -E "am_kill.*,$APP," "$SHOTS/events.txt" | tail -1 || true)
    [ -n "$killed" ] && [ "$killed" != "$handled" ] && [ "$restarts" -lt 3 ] || return 1
    grep -q 'depends on provider com\.google\.android\.gms/' <<< "$killed" || return 1
    handled=$killed
    restarts=$((restarts + 1))
    echo "Play services ចាប់ផ្តើមឡើងវិញ ➜ Android បិទ App (WebView ចាស់) ➜ បើកឡើងវិញ លើក ${restarts}"
    adb shell am start -W -n "$APP/.MainActivity" > /dev/null
    sleep 6
    [ -n "$(app_pid)" ]
}
# ⛔ Android គណនារបាប្រព័ន្ធឡើងវិញក្រោយបើក ➜ វាស់រហូតដល់លេខដដែល ២ ដងជាប់គ្នា (មិនមែនលេខបណ្ដោះអាសន្ន)
alive=1
bars_before=''
for _ in 1 2 3 4 5 6 7 8; do
    [ -n "$(app_pid)" ] || revive || { alive=''; break; }
    dump_ui ui
    adb shell dumpsys window > "$SHOTS/window.txt" || true
    bars=$(grep -oE "type=(statusBars|navigationBars|displayCutout)\b.*frame=\[[^ ]*|mStable=[^ ]*" "$SHOTS/window.txt" | sort -u || true)
    if [ -n "$bars" ] && [ "$bars" = "$bars_before" ] && app_text ui; then break; fi
    bars_before=$bars
    sleep 4
done
for _ in $(seq 1 "${REOPENS:-5}"); do
    [ -n "$alive" ] || break
    adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.HOME > /dev/null
    sleep 2
    adb shell am start -W -n "$APP/.MainActivity" > /dev/null
    sleep 4
    [ -n "$(app_pid)" ] || revive || { alive=''; break; }
done
adb exec-out screencap -p > "$SHOTS/reopen.png"
if [ -n "$alive" ]; then [ -n "$(app_pid)" ] || revive || alive=''; fi
collect

if grep -E "FATAL EXCEPTION|Fatal signal" -A 12 "$SHOTS/logcat.txt" | grep -q "$APP"; then
    grep -E "FATAL EXCEPTION|Fatal signal" -A 25 "$SHOTS/logcat.txt" | head -60
    fail 'App គាំងពេលបើក'
fi
[ -n "$alive" ] || { why; fail 'App មិនរត់ក្រោយបើក'; }
if grep -qE 'reason=[4-7] ' "$SHOTS/exit-info.txt"; then why; fail 'App គាំង ហើយ Android បើកវាឡើងវិញ'; fi
adb shell dumpsys activity activities | tr -d '\r' > "$SHOTS/activities.txt"
grep -E "(mResumedActivity|topResumedActivity|ResumedActivity).*${APP}/\.MainActivity" "$SHOTS/activities.txt" > /dev/null || { front; dump_ui now; adb shell dumpsys window > "$SHOTS/window.txt" || true; screen now; fail 'MainActivity មិននៅមុខ'; }
grep -E "Error loading plugins|PluginLoadException|InvalidPluginException" "$SHOTS/logcat.txt" && fail 'plugin Capacitor ផ្ទុកមិនបាន'
node - "$SHOTS" "$APP" "${WEBVIEW:-0}" <<'NODE' || { front; screen ui; exit 1; }
const fs = require('fs');
const [dir, app, webview] = process.argv.slice(2);
const ui = fs.readFileSync(dir + '/ui.xml', 'utf8');
const win = fs.readFileSync(dir + '/window.txt', 'utf8');
const box = (m) => m && m.slice(1, 5).map(Number);
const inset = (type) => box(new RegExp('type=' + type + '\\b[^\\n]*?frame=\\[(-?\\d+),(-?\\d+)\\]\\[(-?\\d+),(-?\\d+)\\][^\\n]*?visible=true').exec(win));
const stable = box(/mStable=\[?\(?(-?\d+),(-?\d+)\)?\]?-?\[?\(?(-?\d+),(-?\d+)/.exec(win));
const status = inset('statusBars');
const nav = inset('navigationBars');
const cutout = Math.max(0, ...[...win.matchAll(/type=displayCutout\b[^\n]*?frame=\[-?\d+,(-?\d+)\]\[-?\d+,(-?\d+)\]/g)].filter((m) => Number(m[1]) === 0).map((m) => Number(m[2])).filter((y) => y < 400));
const top = Math.max(cutout, status ? status[3] : stable ? stable[1] : 0);
const bottom = nav ? nav[1] : stable && stable[3];
// ⛔ node របស់ WebView ខ្លួនឯង (អត្ថបទ = title) ពេញអេក្រង់លើ WebView 140+ ៖ ទំព័រទុកចន្លោះដោយ safe-area ➜ វាស់តែធាតុក្នុងទំព័រ
const nodes = [...ui.matchAll(/<node\b[^>]*>/g)].map((m) => m[0]).filter((n) => n.includes('package="' + app + '"') && !n.includes('class="android.webkit.WebView"')).map((n) => {
    const text = (/ text="([^"]*)"/.exec(n) || [])[1] || (/content-desc="([^"]*)"/.exec(n) || [])[1] || '';
    const b = box(/bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"/.exec(n));
    return { text, b };
}).filter((n) => n.b && n.b[3] > n.b[1] && /[\u1780-\u17ff]/.test(n.text));
console.log('របាស្ថានភាពចប់ ' + top + ' (កាមេរ៉ាមុខ ' + cutout + ') · របា Back ចាប់ផ្តើម ' + bottom + ' · WebView ' + webview + ' · អត្ថបទខ្មែរ ' + nodes.length);
for (const n of nodes.slice(0, 12)) console.log('  [' + n.b + '] ' + n.text.slice(0, 60));
if (Number(webview) < 80) { console.log('WebView ចាស់ជាង 80 ➜ JS របស់ App មិនរត់ ➜ វាស់តែការបើក native'); process.exit(0); }
const problems = [];
if (!(top > 0) || !(bottom > top)) problems.push('អានកម្ពស់របាប្រព័ន្ធមិនបាន');
if (nodes.length < 2) problems.push('អត្ថបទ App មិនលេច');
for (const n of nodes) {
    if (n.b[1] < top) problems.push('ស្ថិតក្រោមរបាស្ថានភាព ៖ [' + n.b + '] ' + n.text.slice(0, 60));
    if (n.b[1] >= bottom) problems.push('ស្ថិតក្រោមរបា Back ៖ [' + n.b + '] ' + n.text.slice(0, 60));
}
for (const p of problems) console.log('::error::' + p);
process.exit(problems.length ? 1 : 0);
NODE
lowmem
echo "✅ App បើក និងបើកឡើងវិញបាន · គ្មាន crash · plugin ផ្ទុកគ្រប់"
