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

# Toca em um elemento pelo texto visível (ou descrição); se não achar, usa a posição reserva.
tapt() { # texto x y [espera]
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null
  local xy
  xy=$(adb shell cat /sdcard/ui.xml | python3 -c '
import re,sys
want=sys.argv[1]
for node in re.findall(r"<node [^>]*>", sys.stdin.read()):
    if re.search(r"(?:text|content-desc|hint)=\"" + re.escape(want) + r"\"", node):
        x1,y1,x2,y2=map(int,re.search(r"bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]\"",node).groups())
        if x2>x1 and y2>y1: print((x1+x2)//2,(y1+y2)//2); break
' "$1")
  if [ -n "$xy" ]; then adb shell input tap $xy; sleep "${4:-2}"; else echo "(por posição: $1)"; tap "$2" "$3" "${4:-2}"; fi
}
tapt 'Seu nome' 160 378           # campo do nome (o rótulo foca o campo)
adb shell input text Teste; sleep 1
adb shell input keyevent 4; sleep 2   # fecha o teclado
tapt 'Criar' 275 338
adb exec-out screencap -p > telas/2-preenchido.png
tapt 'Entrar na mesa' 160 397 25
adb exec-out screencap -p > telas/3-mesa.png
echo "--- serviço de chamada"
adb shell dumpsys activity services $PKG | grep -E 'ServiceRecord|isForeground' || echo "serviço não está ativo"
# Compartilhar tela: toca no botão, aceita o aviso do Android e confere o serviço.
tapt 'Compartilhar tela' 186 346 4
adb shell uiautomator dump /sdcard/ui.xml >/dev/null
XY=$(adb shell cat /sdcard/ui.xml | python3 -c '
import re,sys
for node in re.findall(r"<node [^>]*>", sys.stdin.read()):
    if re.search(r"text=\"(Start now|Start|START NOW|Iniciar)\"", node):
        x1,y1,x2,y2=map(int,re.search(r"bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]\"",node).groups())
        print((x1+x2)//2,(y1+y2)//2); break
')
adb exec-out screencap -p > telas/3b-pedido-tela.png
if [ -n "$XY" ]; then adb shell input tap $XY; sleep 10; else echo "AVISO: não achei o botão de iniciar"; fi
adb exec-out screencap -p > telas/3c-compartilhando.png
echo "--- serviço de tela"
adb shell dumpsys activity services $PKG | grep -A12 'ScreenService' | grep -E 'ScreenService|isForeground' | head -3 || echo "serviço de tela não está ativo"
tapt 'Compartilhar tela' 186 346 3    # para de compartilhar
tap 301 615 6                     # engrenagem
adb exec-out screencap -p > telas/4-config.png
# Escolhe "Viva-voz" na saída: liga o caminho de áudio feito pelo próprio aplicativo.
tap 160 231 3                     # lista de saídas
adb shell uiautomator dump /sdcard/ui.xml >/dev/null
XY=$(adb shell cat /sdcard/ui.xml | python3 -c '
import re,sys
for node in re.findall(r"<node [^>]*>", sys.stdin.read()):
    if "text=\"Viva-voz\"" in node:
        x1,y1,x2,y2=map(int,re.search(r"bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]\"",node).groups())
        print((x1+x2)//2,(y1+y2)//2); break
')
if [ -n "$XY" ]; then adb shell input tap $XY; sleep 6; else echo "AVISO: não achei Viva-voz na lista"; adb shell input keyevent 4; fi
adb exec-out screencap -p > telas/4b-viva-voz.png
echo "--- áudio do aplicativo"
APP_PID=$(adb shell pidof $PKG | tr -d '\r')
adb shell dumpsys audio | grep -E "pid:$APP_PID |/$APP_PID " | head -8 || echo "nenhum fluxo de áudio listado"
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
