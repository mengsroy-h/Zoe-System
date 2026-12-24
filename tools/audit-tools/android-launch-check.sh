#!/usr/bin/env bash
# បើក APK លើ emulator ពិត ៖ ដំឡើងបាន · MainActivity នៅមុខ · គ្មាន crash · អត្ថបទ App លេច ហើយមិនស្ថិតក្រោមរបាស្ថានភាព
# ឬរបា Back (WebView ចាប់ពី 80 ៖ JS របស់ App ជា es2020) · រូបអេក្រង់សម្រាប់មើលដោយភ្នែក។
#   SYSTEM_IMAGE='system-images;android-34;google_apis;x86_64' bash tools/audit-tools/android-launch-check.sh <apk> <ថតរូប>
# ⛔ APK sign ដោយ key បណ្ដោះអាសន្នដែលបង្កើតនៅទីនេះ (មិនមែន keystore របស់ Release) ➜ ប្រើសម្រាប់សាកតែប៉ុណ្ណោះ។
set -euo pipefail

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
        timeout 20 "$SDK/platform-tools/adb" emu kill > /dev/null 2>&1 || true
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

"$SDK/emulator/emulator" -avd zoe -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 3072 > "$WORK/emulator.txt" 2>&1 &
EMULATOR_PID=$!
ADB="$SDK/platform-tools/adb"
timeout 120 "$ADB" wait-for-device || { tail -20 "$WORK/emulator.txt"; fail 'emulator មិនឆ្លើយ'; }
booted=''
for _ in $(seq 1 120); do
    booted=$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)
    [ "$booted" = 1 ] && break
    sleep 2
done
[ "$booted" = 1 ] || { tail -20 "$WORK/emulator.txt"; fail 'emulator boot មិនចប់'; }
"$ADB" shell input keyevent 82 || true
echo "Android $("$ADB" shell getprop ro.build.version.release | tr -d '\r') (API $("$ADB" shell getprop ro.build.version.sdk | tr -d '\r'))"
"$ADB" shell dumpsys webviewupdate 2>/dev/null | grep -i 'current webview package' || true

for try in 1 2 3 4 5; do
    if "$ADB" install -r "$WORK/app.apk"; then break; fi
    [ "$try" = 5 ] && fail 'ដំឡើង APK មិនបាន'
    sleep 5
done
# ⛔ App កាន់ខ្សែ «stable» ទៅ provider របស់ Google Play services ➜ Android បិទ App ពេល Play services ចាប់ផ្តើមឡើងវិញ (DEPENDENCY DIED)
links() {
    { "$ADB" shell dumpsys activity -a providers 2> /dev/null || true; } | tr -d '\r' > "$SHOTS/providers.txt"
    awk -v app="$APP" '/ContentProviderRecord\{/ { record = $0 } index($0, "-> ") && index($0, ":" app "/") { print record " " $0 }' "$SHOTS/providers.txt" \
        | sed 's/  */ /g' | sort -u
}
"$ADB" logcat -c || true
"$ADB" shell am start -W -n "$APP/.MainActivity"
: > "$SHOTS/links.txt"
opened=$SECONDS
while [ $((SECONDS - opened)) -lt 24 ]; do
    links | sed "s/^/$((SECONDS - opened))s /" >> "$SHOTS/links.txt"
    sleep 1
done
echo '--- provider ដែល App កាន់ ២៤ វិនាទីដំបូង'
sed -E 's/^([0-9]+s) .*\{[0-9a-f]+ u0 ([^}]*)\} -> [0-9]+:[^ ]* (s[0-9]+).*/\2 \3 \1/' "$SHOTS/links.txt" | awk '{ k = $1 " " $2; if (!(k in first)) { first[k] = $3; order[++n] = k } last[k] = $3; count[k]++ } END { for (i = 1; i <= n; i++) print "  " order[i] " " first[order[i]] "–" last[order[i]] " ×" count[order[i]] }'
"$ADB" exec-out screencap -p > "$SHOTS/open.png"
# ⛔ Android គណនារបាប្រព័ន្ធឡើងវិញក្រោយបើក ➜ វាស់រហូតដល់លេខដដែល ២ ដងជាប់គ្នា (មិនមែនលេខបណ្ដោះអាសន្ន)
bars_before=''
for _ in 1 2 3 4 5 6 7 8; do
    "$ADB" shell uiautomator dump /sdcard/zoe-ui.xml > /dev/null 2>&1 || true
    "$ADB" exec-out cat /sdcard/zoe-ui.xml > "$SHOTS/ui.xml" 2> /dev/null || true
    "$ADB" shell dumpsys window > "$SHOTS/window.txt" || true
    bars=$(grep -oE "type=(statusBars|navigationBars|displayCutout)\b.*frame=\[[^ ]*|mStable=[^ ]*" "$SHOTS/window.txt" | sort -u || true)
    if [ -n "$bars" ] && [ "$bars" = "$bars_before" ] && grep -q "package=\"$APP\"" "$SHOTS/ui.xml" \
        && grep -qP 'text="[^"]*[\x{1780}-\x{17FF}]' "$SHOTS/ui.xml"; then break; fi
    bars_before=$bars
    sleep 4
done
app_pid() { "$ADB" shell pidof "$APP" 2> /dev/null | tr -d '\r' || true; }
# ⛔ ប្រព័ន្ធបើក process ថ្មីជំនួសវិញ ➜ PID នៅមាន ទោះ App ទើបគាំង ➜ អានមូលហេតុដែល Android កត់ទុក (API 30+) មិនមែនតែ PID
collect() {
    "$ADB" logcat -d > "$SHOTS/logcat.txt" 2> /dev/null || true
    "$ADB" logcat -b events -d > "$SHOTS/events.txt" 2> /dev/null || true
    { "$ADB" shell dumpsys activity exit-info "$APP" 2> /dev/null || true; } | tr -d '\r' > "$SHOTS/exit-info.txt"
}
why() {
    echo '--- មូលហេតុដែល Android កត់ (exit-info)'; grep -E 'reason=|description=' "$SHOTS/exit-info.txt" | head -20 || true
    echo '--- ព្រឹត្តិការណ៍ process'; grep -E "am_(proc_died|proc_start|kill|crash|anr|low_memory)" "$SHOTS/events.txt" | grep -E "$APP|webview|low_memory" | tail -20 || true
    echo '--- logcat'; grep -E "$APP|libc +:|DEBUG +:|chromium|Render process|lowmemorykiller|AndroidRuntime" "$SHOTS/logcat.txt" | tail -60 | cut -c1-240 || true
}
alive=1
for _ in $(seq 1 "${REOPENS:-5}"); do
    "$ADB" shell am start -W -a android.intent.action.MAIN -c android.intent.category.HOME > /dev/null
    sleep 2
    "$ADB" shell am start -W -n "$APP/.MainActivity" > /dev/null
    sleep 4
    if [ -z "$(app_pid)" ]; then alive=''; break; fi
done
"$ADB" exec-out screencap -p > "$SHOTS/reopen.png"
LINKS=$(links)
echo '--- provider ដែល App កាន់ (s = stable)'; echo "$LINKS"
collect

if grep -E "FATAL EXCEPTION|Fatal signal" -A 12 "$SHOTS/logcat.txt" | grep -q "$APP"; then
    grep -E "FATAL EXCEPTION|Fatal signal" -A 25 "$SHOTS/logcat.txt" | head -60
    fail 'App គាំងពេលបើក'
fi
[ -n "$alive" ] || { why; fail 'App មិនរត់ក្រោយបើក'; }
if grep -qE 'reason=[4-7] ' "$SHOTS/exit-info.txt"; then why; fail 'App គាំង ហើយ Android បើកវាឡើងវិញ'; fi
"$ADB" shell dumpsys activity activities | tr -d '\r' > "$SHOTS/activities.txt"
grep -E "(mResumedActivity|topResumedActivity|ResumedActivity).*${APP}/\.MainActivity" "$SHOTS/activities.txt" > /dev/null || fail 'MainActivity មិននៅមុខ'
grep -E "Error loading plugins|PluginLoadException|InvalidPluginException" "$SHOTS/logcat.txt" && fail 'plugin Capacitor ផ្ទុកមិនបាន'
WEBVIEW=$("$ADB" shell dumpsys webviewupdate 2>/dev/null | tr -d '\r' | sed -n 's/.*[Cc]urrent [Ww]eb[Vv]iew package.*, \([0-9]*\)\..*/\1/p' | head -1)
node - "$SHOTS" "$APP" "${WEBVIEW:-0}" <<'NODE'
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
echo "✅ App បើក និងបើកឡើងវិញបាន · គ្មាន crash · plugin ផ្ទុកគ្រប់"
