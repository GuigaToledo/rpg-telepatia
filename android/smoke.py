#!/usr/bin/env python3
"""Teste no emulador: controla a página pelo depurador do WebView (só existe no APK de teste)."""
import json
import re
import subprocess
import sys
import time
import urllib.request

import websocket  # pip install websocket-client

PKG = 'io.github.guigatoledo.rpgtelepatia'
failures = []


def adb(*args, check=True):
    return subprocess.run(['adb', *args], check=check, capture_output=True, text=True).stdout.strip()


def shot(name):
    with open(f'telas/{name}.png', 'wb') as f:
        subprocess.run(['adb', 'exec-out', 'screencap', '-p'], stdout=f, check=False)


class Page:
    def __init__(self):
        sock = None
        for _ in range(60):
            found = re.search(r'webview_devtools_remote_\d+', adb('shell', 'cat', '/proc/net/unix', check=False))
            if found:
                sock = found.group(0)
                break
            time.sleep(1)
        adb('forward', 'tcp:9222', f'localabstract:{sock}')
        for _ in range(60):
            try:
                pages = json.load(urllib.request.urlopen('http://127.0.0.1:9222/json', timeout=5))
                page = next(p for p in pages if p['url'].startswith('https://'))
                break
            except Exception:
                time.sleep(1)
        self.ws = websocket.create_connection(page['webSocketDebuggerUrl'], suppress_origin=True, timeout=30)
        self.id = 0

    def js(self, code):
        self.id += 1
        self.ws.send(json.dumps({'id': self.id, 'method': 'Runtime.evaluate', 'params': {
            'expression': code, 'awaitPromise': True, 'returnByValue': True, 'userGesture': True}}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get('id') == self.id:
                result = msg.get('result', {})
                if 'exceptionDetails' in result:
                    raise RuntimeError(result['exceptionDetails'].get('exception', {}).get('description'))
                return result.get('result', {}).get('value')

    def wait(self, label, code, seconds=30, required=True):
        end = time.time() + seconds
        while time.time() < end:
            try:
                if self.js(code):
                    print('OK   ', label, flush=True)
                    return True
            except Exception:
                pass
            time.sleep(1)
        print('FALHA' if required else 'AVISO', label, flush=True)
        if required:
            failures.append(label)
        return False


def tap_native(pattern):
    """Toca em um botão de uma janela do próprio Android."""
    adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml', check=False)
    xml = adb('shell', 'cat', '/sdcard/ui.xml', check=False)
    for node in re.findall(r'<node [^>]*>', xml):
        if re.search(rf'text="({pattern})"', node):
            x1, y1, x2, y2 = map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', node).groups())
            adb('shell', 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2))
            return True
    return False


adb('install', '-r', '-t', 'RpgTelepatia-teste.apk')
for perm in ('RECORD_AUDIO', 'CAMERA', 'POST_NOTIFICATIONS', 'BLUETOOTH_CONNECT'):
    adb('shell', 'pm', 'grant', PKG, f'android.permission.{perm}', check=False)
adb('logcat', '-c', check=False)
adb('shell', 'am', 'start', '-W', '-n', f'{PKG}/.MainActivity')
time.sleep(10)
page = Page()
page.wait('tela inicial carregada', "!!document.getElementById('in-name') && !!window.Telepatia.chatUi", 60)
shot('1-entrada')

page.js("document.getElementById('in-name').value='Teste';document.getElementById('new-code').click();"
        "document.querySelector('#join-form [type=submit]').click();true")
page.wait('entrou na mesa', "!!Telepatia.debug.room && !!Telepatia.debug.mic.raw", 40)
page.wait('conectou ao servidor de encontro', "document.getElementById('status').classList.contains('ok')", 40)
time.sleep(3)
shot('2-mesa')
service = adb('shell', 'dumpsys', 'activity', 'services', PKG, check=False)
print('serviço de chamada ativo:', 'CallService' in service)

# compartilhar tela
page.js("document.querySelector('#controls [data-act=screen]').click();true")
time.sleep(4)
shot('3-pedido-tela')
if not tap_native('Start now|Start|START NOW|Iniciar'):
    print('AVISO não achei o botão de iniciar a captura')
page.wait('tela capturada', "Telepatia.debug.room.state.screen && document.querySelector('.tile.screen video').videoWidth>0", 25, False)
shot('4-compartilhando')
page.js("Telepatia.debug.room.state.screen && document.querySelector('#controls [data-act=screen]').click();true")

# som de outro programa (participante Música)
page.js("document.querySelector('#controls [data-act=appaudio]').click();true")
time.sleep(4)
if not tap_native('Start now|Start|START NOW|Iniciar'):
    print('AVISO não achei o botão de iniciar a captura de som')
page.wait('som transmitido', "Telepatia.debug.room.state.app && !!document.querySelector('.music-member')", 25, False)
shot('4b-musica-sistema')
page.js("Telepatia.debug.room.state.app && document.querySelector('#controls [data-act=appaudio]').click();true")
time.sleep(2)

# chat: mensagem, anexo e salvar na pasta Downloads
page.js("Telepatia.chatUi.open('geral');document.getElementById('chat-input').value='oi do celular';"
        "document.getElementById('chat-send').click();true")
page.wait('mensagem enviada', "document.querySelectorAll('#chat-list .msg').length>=1", 10)
page.js("(()=>{const d=new DataTransfer();d.items.add(new File([new Uint8Array(500000).fill(7)],'ficha-teste.bin'));"
        "const f=document.getElementById('chat-file');f.files=d.files;f.dispatchEvent(new Event('change'));return true})()")
page.wait('anexo na conversa', "[...document.querySelectorAll('#chat-list .file-line button')].some(b=>b.textContent==='Salvar')", 15)
page.js("[...document.querySelectorAll('#chat-list .file-line button')].find(b=>b.textContent==='Salvar').click();true")
page.wait('arquivo salvo', "document.getElementById('toast').textContent.includes('Downloads')", 15)
saved = adb('shell', 'ls', '-l', '/sdcard/Download', check=False)
print('Downloads:', saved.replace('\n', ' | '))
shot('5-chat')
page.js("Telepatia.chatUi.open(null);true")

# música do YouTube dentro do aplicativo
page.js("Telepatia.music.command('!tocar https://www.youtube.com/watch?v=aqz-KE-bpKQ').then(()=>true)")
page.wait('YouTube tocando', "Telepatia.music.player && Telepatia.music.player.time()>1", 45, False)
shot('6-musica')
page.js("Telepatia.music.command('!parar').then(()=>true)")

# saída de áudio escolhida separadamente
page.js("document.querySelector('#controls [data-act=settings]').click();true")
time.sleep(3)
page.js("(()=>{const s=document.getElementById('sel-out');s.value='Viva-voz';s.dispatchEvent(new Event('change'));return true})()")
page.wait('viva-voz em uso', "document.getElementById('out-note').textContent.includes('Viva-voz')", 15)
print(page.js("document.getElementById('out-note').textContent"))
shot('7-viva-voz')
page.js("document.getElementById('close-settings').click();true")
time.sleep(2)

print('versão do app:', page.js('TelepatiaNative.appVersion()'))

# janela pequena
adb('shell', 'input', 'keyevent', '3')
time.sleep(5)
shot('8-janela-pequena')
pinned = 'mode=pinned' in adb('shell', 'dumpsys', 'activity', 'activities', check=False)
print('janela pequena:', pinned)
if not pinned:
    failures.append('janela pequena')

log = adb('logcat', '-d', check=False)
with open('telas/logcat.txt', 'w', errors='replace') as f:
    f.write(log)
if 'FATAL EXCEPTION' in log and PKG in log.split('FATAL EXCEPTION', 1)[1][:2000]:
    failures.append('o app quebrou')
print('Resultado:', 'tudo certo' if not failures else f'falhas: {failures}')
sys.exit(1 if failures else 0)
