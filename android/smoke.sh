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

# Toca em posições proporcionais ao tamanho da tela (medidas em uma tela de 320x640).
read -r W H < <(adb shell wm size | sed -E 's/.*: ([0-9]+)x([0-9]+).*/\1 \2/')
tap() { adb shell input tap $(( $1 * W / 320 )) $(( $2 * H / 640 )); sleep "${3:-2}"; }

tap 160 276                       # campo do nome
adb shell input text Teste; sleep 1
adb shell input keyevent 4; sleep 2   # fecha o teclado
tap 275 355                       # Criar código
adb exec-out screencap -p > telas/2-preenchido.png
tap 160 412 25                    # Entrar na mesa
adb exec-out screencap -p > telas/3-mesa.png
echo "--- serviço de chamada"
adb shell dumpsys activity services $PKG | grep -E 'ServiceRecord|isForeground' || echo "serviço não está ativo"
tap 301 615 6                     # engrenagem
adb exec-out screencap -p > telas/4-config.png
adb shell input keyevent 4; sleep 2   # fecha as configurações
adb shell input keyevent 3; sleep 5   # botão início: deve virar janela pequena
adb exec-out screencap -p > telas/5-janela-pequena.png
echo "--- janela pequena"
adb shell dumpsys activity activities | grep -iE 'mode=pinned|windowingMode=pinned' | head -3 || echo "sem janela pequena"
adb logcat -d > telas/logcat.txt
grep -E 'chromium.*(CONSOLE|ERROR)' telas/logcat.txt | tail -20 || true
if grep -A15 'FATAL EXCEPTION' telas/logcat.txt; then echo "O app quebrou"; exit 1; fi
adb shell pidof $PKG
echo "App aberto sem quebrar"
