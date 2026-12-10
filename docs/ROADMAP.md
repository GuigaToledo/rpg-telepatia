# Roadmap

Regras: uma etapa por vez, com critérios cumpridos antes da próxima. Custo de cada fase: **R$ 0**, salvo quando
indicado. Cada etapa termina com testes passando (`node tools/dados.test.js`, `node tools/mapa.test.js` e os novos).

Correspondência com as fases do prompt original: F0 = Fase 0 · F1 = Fases 1, 2 (vista de cima) e 4 · F2 = 2 e 3
(editor e fichas) · F3 = 2 (camadas) · F4 = 5 · F5 = 3 e 9 do prompt (IA) · F6 = 6 e 7 · F7 = 7 · F8 = 8 · F9 = 9.

## Visão geral e dependências

```
F0 ✔ ─► F1 (mapa, tokens, aprovação) ─► F2 (editor+fichas+turnos) ─► F3 (neblina, luz) ─┐
                    │                                                                     ├─► F7 (efeitos)
                    ├────────────► F4 (voz → proposta) ──► F5 (IA opcional) ─► F8 (campanha/mestre IA)
                    └────────────► F6 (regras T20 + combate) ─────────────────┘
F9 (otimização e lançamento) por último, mas as medições de desempenho começam na F1.
```
F4 só precisa da F1 (propostas). F6 só precisa da F1 e da F2 (fichas). F5 precisa da F4 e da F2. Podem andar em paralelo
depois da F1, mas **um de cada vez** neste projeto.

## F0 · Auditoria (feita)
`AUDITORIA.md`, `FASE1_MAPA.md`, este pacote. **Pronto:** documentos revisados pelo dono. Lacunas conhecidas:
código nativo Android além de `MainActivity`, `desktop/AudioCapture.cs`, `worklet.js` (ler antes da F4).

## F1 · Mapa, tokens e aprovação (prioridade máxima)
Detalhe em `FASE1_MAPA.md`. Etapas: 1.1 modelo ✔ · 1.2 movimento · 1.3 vista de cima · 1.4 editor básico ·
1.5 mestre + sincronização assinada · 1.6 propostas e aprovação · 1.7 vista isométrica.
**Pronto quando:** 3 abas na mesma mesa mostram o mesmo mapa; jogador propõe, mestre aprova, todos veem; os 10 cenários
de falha de `FASE1_MAPA.md` passam; abre no Chrome, Windows e APK; 30×20 com 10 tokens sem travar em celular modesto.

## F2 · Editor completo, fichas simples e turnos
- 2.1 Camadas e objetos (`structures`) com altura, mover e redimensionar.
- 2.2 Imagem de fundo importada pelo mestre (foto/ilustração) com calibração manual da grade.
- 2.3 Versões do mapa (salvar, restaurar) e lista de mapas da mesa.
- 2.4 Fichas simples (nome, PV, atributos livres, inventário de texto) guardadas por personagem.
- 2.5 Iniciativa e turnos no mapa.
- 2.6 Alcance e linha de visão (geometria sobre as paredes do modelo).
**Pronto quando:** restaurar versão antiga funciona; ficha sobrevive a recarregar; turno passa por todos os tokens.

## F3 · Neblina, luz e camada do mestre
Neblina de guerra por jogador (cada aparelho só recebe o que o personagem enxerga: o mestre filtra antes de enviar),
luzes, elementos só do mestre (nunca saem do aparelho dele). **Pronto quando:** inspecionar a rede de um jogador não
revela token escondido nem célula não vista.

## F4 · Voz para ação (grátis)
- 4.1 Spike de transcrição: comparar as opções de `IA_E_CUSTOS.md` em Chrome, Electron e WebView; escolher.
- 4.2 ✔ (versão mínima: Web Speech onde existir, senão digitar) `voice.js`: cada jogador transcreve **o próprio microfone** e manda só texto.
- 4.3 ✔ `intent.js`: interpretador por regras em português ("anda 3 quadrados para o norte") com a lista de falas de teste.
- 4.4 Ligação ao painel de propostas; pergunta de esclarecimento quando ambíguo.
**Pronto quando:** a tabela de falas de teste (≥ 60 frases, incluindo perguntas e conversa comum) dá 0 ação indevida e
≥ 90 % de acerto nas frases claras; nunca move sem passar pelo mestre.

## F5 · IA opcional
Camada `ai.js` com provedores trocáveis, limites e cache; frases difíceis; mapa a partir de descrição; leitura de
imagem de mapa com revisão do mestre. **Custo:** só com chave do próprio mestre em plano gratuito (guardada no aparelho
dele, nunca no código). **Pronto quando:** com IA desligada ou sem internet, tudo continua funcionando.

## F6 · Regras e combate
Motor universal + adaptador Tormenta 20 com **dados cadastrados pelo mestre**; ataque, defesa, dano, cura, condições,
magias simples sobre o motor de dados já existente. **Pronto quando:** os testes de `MOTOR_DE_REGRAS.md` passam e um
combate de 3 contra 3 roda do início ao fim com aprovação.

## F7 · Efeitos visuais
Biblioteca de efeitos em Canvas (fogo, gelo, raio, água, vento, terra, luz, escuridão, explosão, escudo, projétil),
independentes das regras; respeita "reduzir movimento". **Pronto quando:** cada efeito toca a 30 fps num celular modesto.

## F8 · Campanha e mestre IA
Diário, NPCs, locais, missões, resumos e recuperação seletiva de contexto; sugestões ao mestre. **Pronto quando:** o
contexto enviado à IA é menor que o limite do orçamento e o mestre controla o que os jogadores veem.

## F9 · Otimização e lançamento
Auditoria de segurança final, perfilamento, compatibilidade (Chrome, Edge, Firefox, Safari se possível, APK, Windows),
documentação para jogadores. **Pronto quando:** checklist de `SEGURANCA_E_TESTES.md` 100 % marcado.

## Prioridades
1. F1 inteira. 2. F4 (é o que o dono quer ver funcionando). 3. F2 e F6 conforme o grupo precisar. 4. F3, F7, F5, F8, F9.

## Estado em 2026-12-09 (branch `docs/plano-mapa`, nada enviado à `main`)
| Fase | Estado |
|---|---|
| F1 mapa (1.1 a 1.7) | feita e testada no Node e no Chrome; falta o teste com 3 abas/aparelhos reais |
| F2 | turnos com tela e sincronizados pelo mestre (dado extra assinado `map-aux`); núcleos testados: fichas com tela (`sheets.js`, `sheets-ui.js`; o jogador edita a dele e o mestre vê as cópias, só leitura), linha de visão e alcance (`los.js`); **faltam** camadas/altura (2.1), imagem de fundo (2.2) e versões do mapa (2.3) |
| F3 | neblina ligada: o mestre filtra e assina o mapa de cada jogador (só o que os tokens dele veem; teste inspeciona a rede), com escurecimento na tela; luz com raio feita (modo "Escuro": só se vê o iluminado ou colado no token; luzes fixas ou presas a um token, guardadas só no aparelho do mestre); camada só do mestre feita (marcadores com texto, guardados só no aparelho dele por mapa; não entram no estado nem na rede) |
| F4 | `intent.js` (≥ 60 frases), `voice.js` (voz do navegador ou digitar) e ligação à proposta; falta o spike em Windows/APK |
| F5 | só a parte sem custo: `mapgen.js` (masmorra, floresta, taverna) ligado ao editor. **IA externa não foi feita**: exige conta e chave do dono em plano gratuito |
| F6 | motor testado + tela do mestre (`combat-ui.js`): pacote vazio de Tormenta 20 ou importado, cadastro de armas, ataque com Aplicar/Descartar e PV guardados; faltam magias e condições na tela, e usar o sorteio justo entre aparelhos |
| F7 | 11 efeitos em Canvas (`fx.js`, `efeitos.test.js`), o mestre escolhe o efeito e toca no mapa; todos veem (dado extra assinado `fx`); respeita "reduzir movimento"; falta medir 30 fps em celular modesto |
| F8 | `campaign.js` + tela do Diário (`campaign-ui.js`): o mestre escreve, busca e libera; só o liberado vai aos jogadores (assinado); falta a IA opcional |
| F9 | não feita |
- Atualização: 2.3 feita (versões do mapa: guardar, listar e restaurar no editor, `map-versions.js`, `versoes.test.js`). Também 2.2 feita (imagem de fundo com calibração da grade, enviada em partes conferidas por resumo assinado; só na vista de cima). 2.1 feita (objetos com altura, `structures`: bloqueiam passagem e visão, aparecem em caixa na vista isométrica, a neblina os filtra; `objetos.test.js`). F2 completa.
- F9 (parcial): `tools/desempenho.js` mede o cálculo (caminho 30×20 em 0,05 ms; 200×200 em ~30 ms; campo de visão e neblina em poucos ms; assinar o mapa 200×200 em ~3 ms). O desenho em Canvas e o uso em celular modesto precisam do `docs/ROTEIRO_TESTE.md`.
- F5 (IA opcional) feita sem custo: `ai.js` (provedores xAI, Gemini e Groq no formato chat completions; chave só no aparelho do mestre, desligada por padrão, limite diário, cache, resposta conferida contra lista fechada, só endereços https conhecidos) + configuração na tela Regras + frases que as regras não entendem vão ao mestre como cartão "IA entendeu: ... Aprovar movimento". `ia.test.js` com provedor de mentira. Nenhuma chamada real foi feita.
- Importar fichas: `sheet-import.js` (regras, sem IA) + `ai.extractSheet` (texto bagunçado e foto, só com a IA ligada) + prévia na tela de Ficha. Jogador aplica na própria ficha; mestre cria NPC/monstro (token com PV, defesa e atributos), ajusta um token existente ou entrega a ficha a um jogador (assinada). `importar.test.js`.
- Casas: janelas (`janela` no térreo, `janela2` no 2º andar), escada e piso superior (`upper`/`stairs` em objetos), andar do token (`z`, operação `token-level`). Janela barra a passagem mas não a visão; a do 2º andar só vale se um dos dois (atirador ou alvo) estiver lá, então de uma janela alta se atira para fora e, de fora, para dentro. Armas ganharam `range` (0 = corpo a corpo, ao lado e no mesmo andar) e o ataque no combate confere alcance e linha de visão. `casas.test.js`.
- Ficha de Tormenta 20, com modificadores de magia (anel que soma dados e PM em magias por palavra, ex.: fogo) e bônus de defesa com usos por dia (`t20-sheet.js` + `t20-ui.js`): ficha completa editável no estilo da ficha impressa (atributos com valor e modificador, PV/PM com medidores, ataques, defesa, 30 perícias com treino/½ nível/penalidade de armadura, equipamento e carga, magias com CD, descrição, habilidades e anotações). Atacar, dano, crítico, perícia e conjurar rolam pelos dados justos do chat; PM gasto na hora; cura própria imediata; dano/cura em outro token direto no mestre ou por pedido ao mestre (que lê a rolagem pública e verificada do chat; cada rolagem vale uma vez). Medidores de PV/PM acima dos tokens. Importa o PDF editável "versão multiversos" campo a campo. `t20.test.js`.
- Biblioteca de Tormenta 20 (`livro-t20.js` + `livro-ui.js`, botão "Biblioteca T20"): abas de Monstros e NPCs, Magias, Armas, Armaduras e escudos, Itens gerais e Melhorias/munições, com busca e filtro. **O app não traz texto do livro** (direitos autorais): o mestre importa o PDF dele, `PdfRead.readBook` lê no aparelho (ordem do fluxo do PDF) e `Livro.parse` organiza; o resultado fica só no `localStorage` (`rpg-telepatia-livro`). Monstro vira token no mapa (PV, defesa, atributos) ou ficha T20 editável (`T20Ui.addSheet`). Testes com texto inventado em `tools/livro.test.js`. Também lê itens mágicos (encantos, armas e armaduras específicas, poções, acessórios) e materiais especiais com preços. Limites: Reishid e artefatos não são lidos; poucos blocos fora do padrão podem faltar (conferir contra o livro).
- Editor de status do token (`token-edit.js`, botão "Editar status…" na barra do token selecionado, só o mestre): PV, PM, defesa, atributos, condições do pacote de regras, itens (com sugestões da Biblioteca T20), anotações e ficha T20 ligada ao token (criar/abrir/refazer). Guardado com os números de combate (`combat-ui.js`: `getStats`/`setStats`).
- Monstros prontos (`presets.js`, botão "+ Monstro" ao lado de "+ Token"): os monstros da Biblioteca T20 viram presets sozinhos e o mestre salva os próprios (Editar status… > Salvar como preset). Põe 1 a 12 tokens já com PV, PM, defesa, atributos, itens e notas, ou só a ficha T20.
- Lançar magias e atacar no mapa (`acao.js` + `acao-ui.js`): na Ficha T20, "Atacar alvo no mapa" (acerto contra a Defesa, crítico, dano) e "Lançar no mapa" (área lida da magia — esfera, quadrado/cubo, cone, linha —, teste de resistência de cada alvo com CD da ficha, metade ou anula, cura). O mestre aplica nos PV; o jogador pede ao mestre, que confere as rolagens públicas do chat (kind `acao` em `proposals.js`). Todos veem a área destacada, os números sobre os tokens, o efeito visual e o texto no chat (dado extra assinado `blast`). Magias da Biblioteca T20 entram na ficha com "Adicionar à minha ficha".
- Ataques de monstros: o token guarda os ataques (nome, bônus, dano, crítico; vêm dos monstros da Biblioteca e dos presets) e, em "Editar status…", o mestre escolhe o alvo e clica em Atacar: rola contra a Defesa, aplica o dano nos PV e todos veem (`acaoUi.atacarComToken`).
- Centro da área escolhido tocando no mapa: na Ficha T20, "Tocar no mapa" esconde a ficha, espera o toque num quadrado (Esc cancela) e usa esse ponto como centro (`mapUi.pickCell`); funciona para magia em área e, se houver token no quadrado, para alvo único.
