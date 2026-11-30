#!/usr/bin/env bash
# Teste rápido no emulador: instala, entra em uma mesa e confere que o app não quebrou.
set -euo pipefail
PKG=io.github.guigatoledo.rpgtelepatia
mkdir -p telas
adb install -r RpgTelepatia.apk
adb shell pm grant $PKG android.permission.RECORD_AUDIO
adb shell pm grant $PKG android.permission.CAMERA
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS
adb logcat -c
adb shell am start -W -n $PKG/.MainActivity
sleep 30
adb exec-out screencap -p > telas/1-entrada.png

# Toca em um elemento pelo texto que aparece na tela.
tap() {
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null
  local xy
  xy=$(adb shell cat /sdcard/ui.xml | python3 -c '
import re,sys
want=sys.argv[1]
for node in re.findall(r"<node [^>]*>", sys.stdin.read()):
    if re.search(r"(?:text|content-desc|hint|resource-id)=\"[^\"]*" + re.escape(want), node):
        x1,y1,x2,y2=map(int,re.search(r"bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]\"",node).groups())
        print((x1+x2)//2,(y1+y2)//2); break
' "$1")
  if [ -z "$xy" ]; then echo "não achei na tela: $1"; return 1; fi
  adb shell input tap $xy
  sleep 2
}

{
  tap 'in-name' && adb shell input text Teste && adb shell input keyevent 4 && sleep 2 &&
  tap 'Criar' && tap 'Entrar na mesa' && sleep 20 &&
  adb exec-out screencap -p > telas/2-mesa.png &&
  adb shell dumpsys activity services $PKG | grep -E 'ServiceRecord|isForeground' &&
  tap 'Voz e vídeo' && sleep 5 && adb exec-out screencap -p > telas/3-config.png
} || echo "AVISO: o roteiro de toques não terminou"

adb exec-out screencap -p > telas/4-final.png
adb logcat -d > telas/logcat.txt
grep -E 'chromium.*(CONSOLE|ERROR)' telas/logcat.txt | tail -20 || true
if grep -A15 'FATAL EXCEPTION' telas/logcat.txt; then echo "O app quebrou"; exit 1; fi
adb shell pidof $PKG
echo "App aberto sem quebrar"
