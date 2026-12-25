#!/usr/bin/env bash
# Temporary QA lab: the answer of ZoeDevice.notifications() against the real notification switches of Android (Settings). Never merged.
set -euo pipefail
export LC_ALL=C.UTF-8
APK=$1; export SHOTS=$2; IMAGE=${SYSTEM_IMAGE:?}; SDK=${ANDROID_HOME:?}; WORK=$(mktemp -d); mkdir -p "$SHOTS"
if [ -e /dev/kvm ] && [ ! -w /dev/kvm ]; then sudo chmod 666 /dev/kvm; fi
SM=$(ls -d "$SDK"/cmdline-tools/*/bin/sdkmanager | tail -1); AM=${SM%sdkmanager}avdmanager
{ yes || true; } | "$SM" --install emulator platform-tools "$IMAGE" > "$WORK/sdk.txt" 2>&1 || { tail -20 "$WORK/sdk.txt"; exit 1; }
export ANDROID_AVD_HOME="$WORK/avd"; mkdir -p "$ANDROID_AVD_HOME"
echo no | "$AM" create avd -n zoe -k "$IMAGE" -d pixel_6 > "$WORK/avd.txt" 2>&1 || { cat "$WORK/avd.txt"; exit 1; }
"$SDK/emulator/emulator" -avd zoe -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 6144 > "$WORK/emulator.txt" 2>&1 &
EMU=$!
export ADB="$SDK/platform-tools/adb"
timeout 120 "$ADB" wait-for-device || { tail -20 "$WORK/emulator.txt"; exit 1; }
for _ in $(seq 1 120); do [ "$("$ADB" shell getprop sys.boot_completed 2> /dev/null | tr -d '\r' || true)" = 1 ] && break; sleep 2; done
sleep 12; "$ADB" shell wm dismiss-keyguard || true
for try in 1 2 3 4 5; do "$ADB" install -r "$APK" && break; [ "$try" = 5 ] && exit 1; sleep 6; done
code=0; node "$(dirname "$0")/${EMU_LAB:-notif-emu.mjs}" || code=$?
timeout 20 "$ADB" emu kill > /dev/null 2>&1 || true; sleep 3; kill -9 "$EMU" 2> /dev/null || true
exit "$code"
