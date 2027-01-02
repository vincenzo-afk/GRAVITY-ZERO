#!/usr/bin/env bash
# Starts the app on the connected device, races for a moment and keeps pictures of it.
set -euo pipefail
app=io.github.vincenzoafk.gravityzero
mkdir -p release/screens
shot() { adb exec-out screencap -p >"release/screens/$1.png"; }
adb install -r release/gravity-zero.apk
# Android explains full screen once, on top of the first app that uses it.
adb shell settings put secure immersive_mode_confirmations confirmed
adb logcat -c
adb shell am start -W -n "$app/.MainActivity"
sleep 45
shot 1-title
size=$(adb shell wm size | grep -oE '[0-9]+x[0-9]+' | tail -1)
# The phone stands upright, but the game lies on its side.
w=${size#*x}
h=${size%x*}
adb shell input tap $((w / 2)) $((h / 2))
sleep 6
shot 2-menu
adb shell input keyevent KEYCODE_ENTER
sleep 6
shot 2-tracks
adb shell input keyevent KEYCODE_ENTER
sleep 40
shot 3-race
adb shell input keyevent KEYCODE_BACK
sleep 4
shot 4-paused
adb logcat -d >release/screens/log.txt
adb shell pidof "$app"
if grep -E "AndroidRuntime.*FATAL|chromium.*(Uncaught|ERR_)" release/screens/log.txt; then exit 1; fi
