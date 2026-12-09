# Rpg Telepatia

Chamada de voz e vídeo para jogar RPG online com os amigos.

**Abrir:** https://guigatoledo.github.io/rpg-telepatia/

**Programa para Windows:** [baixar o instalador](https://github.com/GuigaToledo/rpg-telepatia/releases/latest/download/RpgTelepatia-Setup.exe). O instalador é gerado publicamente pelo [GitHub Actions](https://github.com/GuigaToledo/rpg-telepatia/actions/workflows/windows.yml) com o Inno Setup. Como não tem assinatura digital paga, o Windows pode avisar: clique em "Mais informações" e "Executar assim mesmo".

**Android:** [baixar o APK](https://github.com/GuigaToledo/rpg-telepatia/releases/latest/download/RpgTelepatia.apk), abrir o arquivo e permitir a instalação. Se você instalou a primeira versão de teste, desinstale-a antes (só desta vez).

**iPhone:** abra o endereço no Safari, toque em Compartilhar e em "Adicionar à Tela de Início".

## Recursos
- Canais de texto com fotos, vídeos, arquivos (até 100 MB) e mensagens de voz. Sem servidor: o histórico fica nos aparelhos de quem participa.
- Dados de RPG (d4, d6, d8, d10, d12, d20, d100) com quantidade e modificador: a animação aparece sobre as câmeras para todos, e cada rolagem fica registrada no chat #geral e no histórico de rolagens. Rolagem oculta: só quem rolou vê, e pode revelar depois. Para Tormenta 20: rolar dois d20 e ficar com o melhor ou o pior, margem de ameaça (aviso de "ameaça de crítico"), dano crítico ×2/×3/×4 (multiplica os dados, não o modificador), fórmula livre (`1d8+2d6+3`, `2d20kh+5`) e atalhos salvos com nome.
- Música da mesa com fila e comandos no chat (`!ajuda`). YouTube e SoundCloud tocam sincronizados; Spotify e Deezer usam o player oficial e, sem login, podem tocar só um trecho.
- Falas perdidas por falha na internet são recuperadas.
- Anti-microfonia automática.
- Compartilhar tela (computador e Android; no Android a tela vai sem o som do celular).
- Janela pequena com as câmeras ao sair do app (Android) ou ao minimizar (Windows).
- Android: microfone e saída escolhidos separadamente, como microfone OTG com viva-voz.

## Como usar
1. Escreva seu nome, clique em **Criar** e depois em **Entrar na mesa**.
2. Copie o link de convite (ícone de corrente) e mande para os amigos.
3. Na engrenagem você escolhe microfone, saída de som, câmera, canal da placa de áudio e o modo de voz.

## Bom saber
- Login com Google (opcional): mostra seu nome e foto para quem está na mesa. O e-mail fica só no seu aparelho.
- Use Chrome ou Edge no computador. No celular a escolha de saída de som depende do aparelho.
- Voz e vídeo vão direto entre os participantes (WebRTC, cifrados). O encontro inicial usa servidores MQTT públicos, com mensagens cifradas pelo código da mesa.
- Quem tiver o código entra na mesa. Quem participa consegue ver o endereço IP dos outros, como em qualquer chamada direta.
- Indicado para até cerca de 6 pessoas com vídeo.
- Algumas redes bloqueiam ligação direta; nesse caso configure um retransmissor TURN em "Avançado".

Inclui [MQTT.js](https://github.com/mqttjs/MQTT.js) (licença MIT).

## Dados: como funciona por dentro
Não há servidor, então ninguém sozinho sorteia o resultado:
1. Quem rola sorteia um segredo e anuncia só o **compromisso** dele (SHA-256), junto com a rolagem pedida.
2. Uma **testemunha** sorteada entre os participantes responde com outro segredo, e o repassa aos demais.
3. Os números saem de HMAC-SHA256 dos dois segredos (sem viés). A rolagem vira uma mensagem do chat #geral com os segredos, e todo aparelho refaz a conta: o cartão mostra "Conferida", "Sem testemunha" ou "Não confere".

Rolagem oculta: o segredo de quem rolou fica só no aparelho dele até ele revelar; os outros recebem apenas o compromisso.
Limites: até 50 dados (contando os do crítico), até 5 d20 no melhor/pior e modificador entre −999 e +999. Rolagens não podem ser apagadas.

Arquivos: `js/dice.js` (regras, validação e conta), `js/dice-net.js` (combinado entre os aparelhos), `js/dice-anim.js` (animação), `js/dice-ui.js` (menu, cartão e histórico). Testes: `node tools/dados.test.js`.
