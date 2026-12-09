# Auditoria do Rpg Telepatia (dezembro de 2026, versão 1.14.4)

Auditoria curta, feita para planejar o mapa, os tokens e a aprovação do mestre.
Cada ponto diz de onde veio: **[código]** foi lido no repositório, **[hipótese]** é uma dedução ainda não conferida
e **[recomendação]** é uma sugestão.

Áreas **não examinadas a fundo** nesta rodada: o código nativo do Android (`android/src/.../*.java`) além do
`MainActivity`, a captura de áudio do Windows (`desktop/AudioCapture.cs`), `js/worklet.js`, `js/media.js`,
`js/music.js`, `js/recovery.js` e o restante de `style.css`. Elas não mudam o plano da Fase 1, mas precisam ser
lidas antes da fase de voz.

## 1. Tecnologia

- **[código]** JavaScript puro, sem framework, sem `npm` e sem etapa de build no site. Cada módulo é um arquivo
  em `js/` no formato `(function () { const T = window.Telepatia ... })()` e se pendura em `window.Telepatia`.
- **[código]** A ordem de carga fica nas tags `<script>` do fim de `index.html`. Bibliotecas de terceiros ficam
  copiadas em `vendor/` (hoje só `vendor/mqtt.min.js`).
- **[código]** O CSP em `index.html` só aceita scripts do próprio site e de alguns players de música. **Não dá
  para carregar biblioteca de CDN**: se um dia entrar uma (PixiJS, por exemplo), ela vai copiada para `vendor/`.
- **[código]** `tools/versao.ps1` (chamado pelo hook `tools/hooks/pre-commit`) calcula a versão a partir de
  `style.css`, `entrar.html` e todos os `js/*.js`, e regrava o `?v=` das tags e o `version.json`.
  Arquivo novo em `js/` entra no cálculo sozinho, mas a tag `<script>` precisa ser adicionada à mão.
- **[código]** Testes: `node tools/dados.test.js`, que carrega `js/dice.js` simulando `window` no Node.
  É o modelo a seguir para os módulos novos que não dependem de tela.

## 2. Plataformas

- **[código]** Site no GitHub Pages: `https://guigatoledo.github.io/rpg-telepatia/` (há `.nojekyll` na raiz).
- **[código]** Windows: Electron em `desktop/app/main.js`, que abre **o site publicado** (`APP_URL`, linha 10)
  com `contextIsolation`, `sandbox` e sem `nodeIntegration`. O instalador é feito pelo Inno Setup
  (`desktop/installer.iss`) no GitHub Actions (`.github/workflows/windows.yml`).
- **[código]** Android: um `WebView` em `MainActivity.java` que também abre o site publicado (`APP_URL`, linha 49).
  O APK é gerado em `.github/workflows/android.yml`.
- **Consequência [código + hipótese]:** o que vai para o site chega **na hora** ao navegador, ao Windows e ao
  Android, sem gerar instalador novo. Isso é ótimo para o mapa (escreve uma vez, roda nos três), mas qualquer
  coisa enviada para a `main` vai direto para quem está jogando. Por isso o mapa deve ficar atrás de uma opção
  "Experimental" até ficar pronto.
- **[código]** `js/update.js` confere o `version.json` a cada minuto e mostra "Precisa atualizar".

## 2.1 Áudio e voz (lido na rodada do pacote de docs)

- **[código]** Cada ligação WebRTC entrega a faixa de áudio do participante em separado (`net.js`, `pc.ontrack`,
  ~linha 408): a identidade vem da ligação, sem precisar separar vozes misturadas.
- **[código]** O Android pede `RECORD_AUDIO` e serviço em primeiro plano de microfone (`AndroidManifest.xml`); o Electron
  só libera `media`, `display-capture` e poucas permissões (`desktop/app/main.js`, `ALLOWED`).
- **[código]** `js/worklet.js` é um AudioWorklet de anti-microfonia; `AudioContext` em `media.js` e `appaudio.js`.
- **[código]** Não há nenhum código de reconhecimento de fala hoje.
- **[hipótese]** `SpeechRecognition` do navegador pode não funcionar no Electron e no WebView do Android; a etapa 4.1
  (`PROMPTS_POR_FASE.md`) mede isso antes de qualquer decisão.
- **[não verificado]** Leitura completa de `media.js`, `AudioCapture.cs` e do Java do Android continua pendente (P4.1).

## 3. Rede e infraestrutura

- **[código]** Não existe servidor próprio nem banco de dados central.
- **[código]** O encontro inicial usa três servidores MQTT públicos (`js/net.js`, linhas 8 a 12). A sala vira um
  tópico e uma chave AES-GCM derivados do código da mesa por PBKDF2 (`deriveRoom`, linha 88). As mensagens no
  MQTT vão cifradas.
- **[código]** Voz e vídeo vão direto entre os aparelhos por WebRTC. Cada ligação abre três canais de dados
  (`net.js`, linhas 379 a 403): `estado` (id 0), `chat` (id 1) e `arquivos` (id 2).
- **[código]** Quando não há ligação direta, um amigo repassa a voz (relay) e, por último, a voz vai pelo MQTT
  (`js/fallback.js`).
- **[código]** Tudo que não é chat passa pelo canal `chat`: `js/chat.js` entrega mensagens de tipo desconhecido em
  `events.onOther`, e `js/app.js` (por volta da linha 619) distribui por prefixo: `music`, `replay*`, `dice-*`.
  **Esse é o ponto onde o mapa vai se ligar** (`map-*`).
- **[código]** O chat guarda o histórico no IndexedDB de cada aparelho (`rpg-telepatia-chat`), entrega as últimas
  400 mensagens a quem chega (em pacotes de 10) e repassa mensagens a quem não tem ligação direta com o autor.

## 4. Identidade, salas e permissões

- **[código]** Quem tem o código entra na mesa. **Não existe papel de mestre**, dono da sala nem permissão:
  todos os participantes são iguais.
- **[código]** Cada ligação tem um id aleatório (`room.id`). Cada aparelho tem também um id fixo de autor
  (`rpg-telepatia-id` no `localStorage`, `js/chat.js`).
- **[código]** O login com Google (`js/login.js`) é opcional e só mostra nome e foto. O `googleClientId` em
  `js/config.js` está vazio, então o botão fica escondido. O login **não** é verificado pelos outros aparelhos.
- **Consequência:** para o mestre aprovar ações, a Fase 1 precisa criar o papel de mestre de um jeito que os
  outros aparelhos consigam conferir (ver `FASE1_MAPA.md`, decisão D2).

## 5. Funcionalidades (A = pronta, B = parcial, C = criar)

| Funcionalidade | Situação | Onde |
|---|---|---|
| Voz, vídeo, compartilhar tela | A | `net.js`, `media.js`, `app.js` |
| Chat com canais, arquivos e histórico | A | `chat.js`, `chat-ui.js` |
| Rolagem de dados justa, Tormenta 20 básico | A | `dice.js`, `dice-net.js`, `dice-ui.js`, `dice-anim.js` |
| Música sincronizada | A | `music.js` |
| Recuperar falas perdidas | A | `recovery.js` |
| Identidade de participante | B: id por aparelho, sem conferência | `chat.js`, `login.js` |
| Papel de mestre e permissões | C | — |
| Mapa, tokens, movimento | C | — |
| Fichas de personagem | C | — |
| Combate, iniciativa, magias | C | — |
| Transcrição de voz e IA | C | — |

## 6. Segurança

- **[código]** O código da mesa é a única chave: quem o tem lê o MQTT da sala e entra na chamada.
- **[código]** Mensagens recebidas pelo chat são limpas antes de serem guardadas (`clean` em `chat.js`). Os dados
  têm limites de quantidade e de frequência (`dice-net.js`: `ROLL_GAP`, `WITNESS_LIMIT`).
- **[código]** O hook de commit roda o scanner da Aikido, se instalado, para barrar chaves no código.
- **[hipótese]** Qualquer participante pode mandar mensagens `map-*` falsas fingindo ser outro aparelho. Por isso o
  estado do mapa precisa ser assinado pelo mestre e conferido por todos.
- **[recomendação]** Toda mensagem nova (`map-*`) deve ter tamanho e quantidade limitados, e ser validada campo a
  campo antes de usar, no mesmo estilo de `dice-net.js`.

## 7. Custo

Hoje tudo é gratuito: GitHub Pages, GitHub Actions, MQTT público e STUN público. A Fase 1 (mapa, tokens e aprovação)
não precisa de nenhum serviço novo, então continua 100% gratuita.
