#!/usr/bin/env bash
# បើក APK លើ emulator ពិត ៖ ដំឡើងបាន · MainActivity នៅមុខ · គ្មាន crash · រូបអេក្រង់សម្រាប់មើលដោយភ្នែក។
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
cleanup() {
    if [ -n "$EMULATOR_PID" ]; then kill "$EMULATOR_PID" 2>/dev/null || true; fi
    rm -rf "$WORK"
}
trap cleanup EXIT
fail() { echo "::error::$1"; exit 1; }
mkdir -p "$SHOTS"

if [ -e /dev/kvm ] && [ ! -w /dev/kvm ]; then sudo chmod 666 /dev/kvm; fi
SDKMANAGER=$(ls -d "$SDK"/cmdline-tools/*/bin/sdkmanager | tail -1)
AVDMANAGER=${SDKMANAGER%sdkmanager}avdmanager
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
"$ADB" logcat -c || true
"$ADB" shell am start -W -n "$APP/.MainActivity"
sleep 20
"$ADB" exec-out screencap -p > "$SHOTS/open.png"
"$ADB" shell am start -W -a android.intent.action.MAIN -c android.intent.category.HOME > /dev/null
sleep 3
"$ADB" shell am start -W -n "$APP/.MainActivity" > /dev/null
sleep 5
"$ADB" exec-out screencap -p > "$SHOTS/reopen.png"
"$ADB" logcat -d > "$SHOTS/logcat.txt"
"$ADB" shell dumpsys window > "$SHOTS/window.txt" || true

if grep -E "FATAL EXCEPTION|Fatal signal" -A 12 "$SHOTS/logcat.txt" | grep -q "$APP"; then
    grep -E "FATAL EXCEPTION|Fatal signal" -A 25 "$SHOTS/logcat.txt" | head -60
    fail 'App គាំងពេលបើក'
fi
PID=$("$ADB" shell pidof "$APP" | tr -d '\r' || true)
[ -n "$PID" ] || fail 'App មិនរត់ក្រោយបើក'
"$ADB" shell dumpsys activity activities | tr -d '\r' > "$SHOTS/activities.txt"
grep -E "(mResumedActivity|topResumedActivity|ResumedActivity).*${APP}/\.MainActivity" "$SHOTS/activities.txt" > /dev/null || fail 'MainActivity មិននៅមុខ'
grep -E "Error loading plugins|PluginLoadException|InvalidPluginException" "$SHOTS/logcat.txt" && fail 'plugin Capacitor ផ្ទុកមិនបាន'
echo "✅ App បើក និងបើកឡើងវិញបាន · គ្មាន crash · plugin ផ្ទុកគ្រប់"
