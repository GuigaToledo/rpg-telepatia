# Fase 1: mapa, tokens e aprovação do mestre

Objetivo: o mestre monta um mapa simples, os jogadores veem o mapa e pedem para mover seus tokens, e o mestre aprova
ou recusa. Tudo sem servidor e sem IA, 100% gratuito. Voz e IA ficam para as fases seguintes (ver o fim do
documento).

Antes de começar, leia `docs/AUDITORIA.md`.

## Decisões

**D1. O aparelho do mestre é a autoridade.**
Não há servidor (ver a auditoria). O estado oficial do mapa vive no aparelho do mestre. Os jogadores mandam
**propostas**, o mestre aprova, aplica e espalha o resultado. Se o mestre sair, o mapa fica só para ver (cada aparelho
guarda o último estado recebido) até ele voltar.
*Descartado:* servidor próprio, que teria custo e manutenção, e estado "de todos", que não teria quem decidisse em conflitos.

**D2. Quem é mestre se prova com assinatura.**
Ao abrir o mapa pela primeira vez numa mesa, o aparelho que se declara mestre cria um par de chaves ECDSA P-256
(WebCrypto) e guarda a chave privada no IndexedDB, sem exportá-la. Todo estado do mapa sai assinado. Os outros só
aceitam estados com assinatura válida.
Como os outros sabem qual chave é a do mestre: o link de convite passa a levar a impressão digital da chave
(`#sala=CODIGO&mestre=XXXX`). Quem entra por um link sem impressão adota a primeira chave que vir, como no SSH, e o
aviso "mestre novo" aparece se ela mudar.
*Descartado:* login com Google, que hoje não é conferido pelos outros aparelhos e está desligado.

**D3. Um mapa lógico, duas vistas.**
`js/map-model.js` não sabe nada de tela. A vista de cima e a isométrica só leem o modelo. Trocar de vista nunca muda
posição, parede ou regra.

**D4. Canvas 2D primeiro, sem biblioteca.**
O projeto não tem build nem dependências, e o CSP não aceita CDN. Canvas 2D roda em qualquer celular e basta para
grade, paredes e tokens. A vista fica isolada em `js/map-view.js`, então trocar por PixiJS mais tarde (copiado para
`vendor/`) não mexe no modelo nem na rede.

**D5. Versão em todo estado.**
Cada mudança aplicada pelo mestre aumenta `version`. Uma proposta leva a `baseVersion` em que foi feita. O mestre
recusa sozinho uma proposta cujo token tenha mudado desde aquela versão.

**D6. Fica escondido até ficar pronto.**
Como o site publicado chega na hora ao Windows e ao Android, o botão do mapa só aparece com a opção
"Mapa (experimental)" ligada nas configurações.

**D7. Medidas sem inventar regra.**
A grade usa quadrados de 1,5 m e uma regra de diagonal configurável pelo mestre (`1` = toda diagonal custa 1 quadrado;
`1-2` = alternando 1 e 2). Nenhuma regra de Tormenta 20 é presumida no código: o padrão vem de uma configuração que o
mestre pode trocar.

> Nota (pacote de docs de dez/2026): o nome final da mensagem de proposta é `prop-new` (ver `API_E_EVENTOS.md`);
> onde este texto diz `map-propose`, leia `prop-new` com `kind:'move'`.

## Formato dos dados (rascunho)

```js
// Estado do mapa (o que o mestre assina)
{
  id: 'mapa-abc', name: 'Taverna', version: 12,
  grid: { w: 30, h: 20, cell: 1.5, diagonal: '1-2' },
  terrain: 'string de w*h códigos', // '.' chão, '#' bloqueado, '~' água, ',' difícil
  walls: [[x1, y1, x2, y2, 'parede' | 'porta' | 'porta-aberta']], // nas bordas das células
  tokens: [{ id, name, owner /* id de autor ou '' */, x, y, size: 1, color, hidden: false }],
}

// Mensagens no canal do chat (prefixo map-, distribuídas em app.js junto com dice-)
{ t: 'map-state', state, sig }                  // estado completo, ao entrar e a cada 20 mudanças
{ t: 'map-op', op, version, sig }               // mudança pequena (mover token, abrir porta)
{ t: 'map-propose', id, token, path, baseVersion }  // jogador -> mestre
{ t: 'map-answer', id, ok, reason }             // mestre -> jogador (o resultado vem como map-op)
{ t: 'map-want' }                               // quem chega pede o estado atual
```

O estado completo pode passar do tamanho seguro de uma mensagem do canal de dados. Ele é dividido em pedaços de até
16 KB (o chat faz algo parecido com o histórico, que vai em pacotes de 10 mensagens).

## Etapas

Cada etapa é pequena, tem teste e pode ser enviada sozinha. Não avance sem cumprir os critérios.

### 1.1 Modelo do mapa: `js/map-model.js` (feito)
Feito: `T.MapModel` com `create`, `clean`, `apply` (devolve o estado novo e a operação que desfaz), `cell`, `wallAt`,
`tokenById`, `fits` e `sameContent`, além de 23 testes em `tools/mapa.test.js`. O arquivo ainda **não** tem tag
`<script>` em `index.html`: ela entra na etapa 1.3, junto com a tela.

Criar, ler e mudar o estado: células, paredes, portas, tokens, `version`, e aplicar e desfazer operações.
Validação de tudo que vem de fora: tamanhos máximos (por exemplo 200×200 células e 200 tokens), tipos e coordenadas
dentro do mapa.
**Testes:** `tools/mapa.test.js`, no estilo de `tools/dados.test.js`.
**Pronto quando:** os testes passam; um estado inválido ou grande demais é recusado; aplicar e desfazer devolve o
estado igual ao de antes.

### 1.2 Movimento: `js/map-move.js` (feito)
Feito: `T.MapMove` com `check`, `cost`, `path` (A*) e `distance`, 25 testes em `tools/movimento.test.js`. Água passa por
padrão (`opts.water: 'block'` bloqueia), token de outro bloqueia (hidden também), token grande só passa onde todo o
corpo cabe, 200×200 em ~130 ms. Ainda sem tag `<script>` (entra na 1.3).

Distância com a regra de diagonal da D7, caminho mais curto (A*) que respeita parede, porta fechada, célula bloqueada
e outros tokens, e a conferência de um caminho proposto.
**Testes:** atravessar parede é recusado; porta aberta passa e porta fechada não; a diagonal não "corta" o canto
de uma parede; a distância bate com a regra escolhida.
**Pronto quando:** todos esses casos estão nos testes e passam.

### 1.3 Vista de cima: `js/map-view.js`, `js/map-ui.js` (feito, falta medir em celular real)
Feito: Canvas 2D com zoom (roda, botões, pinça) e arrasto; câmeras viram faixa no alto; botão e painel só aparecem com
"Mapa (experimental)" ligado em Voz e vídeo; mapa de teste local (30×20, 10 tokens); tocar num token e depois numa
célula mostra o caminho de `MapMove`. Testado no Chrome (desktop) e 8 testes da parte pura em `tools/mapview.test.js`.
**Não testado:** celular real, programa de Windows, APK, e o fps num aparelho modesto.

Desenhar a grade, o terreno, as paredes e os tokens em Canvas 2D, com zoom e arrasto, que funcionem também com o
dedo. Redesenhar só quando algo mudar. Botão "Mapa" na barra de controles da chamada (`#controls` em `index.html`),
escondido atrás da opção experimental (D6). As câmeras continuam visíveis numa faixa.
**Pronto quando:** abre no Chrome do computador, no programa de Windows e no APK; um mapa de 30×20 com 10 tokens se
mexe sem travar num celular modesto.

### 1.4 Editor do mestre: `js/map-editor.js`, `js/map-store.js`, `js/map-ui.js` (feito)
Feito: modo Editar com ferramentas Mover, Chão, Bloqueio, Água, Difícil, Parede, Porta (toque abre/fecha), Apagar parede e
+ Token; traço de pincel vale um passo; desfazer/refazer de 50 passos (Ctrl+Z/Y); token com nome, cor, escondido e apagar;
mapa guardado sozinho no IndexedDB (`rpg-telepatia-mapa`, `schema:1`), lista de mapas, novo mapa (4 tamanhos), exportar e
importar `.json` (validado). 20 testes em `tools/editor.test.js`. Operação nova `name` no modelo.
**Não testado:** toque em celular real; exportar (download) no WebView do Android e no programa de Windows; recorte de
lista com muitos mapas. Ainda não há redimensionar mapa existente nem apagar mapa da lista.

Escopo original da etapa:
Ferramentas de pintar terreno, pôr e tirar parede e porta, criar, mover e apagar token, além de desfazer e refazer.
Salvar o mapa no IndexedDB do aparelho do mestre e manter uma lista de mapas da mesa.
**Pronto quando:** o mapa sobrevive a recarregar a página; desfazer volta 50 passos.

### 1.5 Mestre e sincronização (feita; `js/session.js`, `js/map-net.js`, `tools/sync.test.js`)
Chaves e impressão digital (D2), assinatura do estado e das operações, `map-want`, `map-state` em pedaços e `map-op`.
Ligar o prefixo `map-` em `js/app.js` ao lado de `dice-`. Um jogador recusa estado sem assinatura válida ou com
versão menor que a que já tem.
**Testes:** assinatura válida passa; estado adulterado, chave trocada e versão antiga são recusados.
**Pronto quando:** com 3 abas abertas na mesma mesa, o mapa do mestre aparece igual nas outras; quem entra depois
recebe o mapa; um jogador que tenta mandar `map-op` não muda nada.

### 1.6 Propostas e aprovação (feita; `js/proposals.js`, `tools/propostas.test.js`; arrastar o token ficou como "tocar no token, tocar no destino e Pedir ao mestre"; cenário 10 depende da etapa 1.7)
O jogador arrasta o próprio token e vê o caminho e a distância; soltar manda `map-propose`. O mestre recebe um cartão
com jogador, token, de onde, para onde, distância, alertas (por exemplo "passa por porta fechada") e os botões
**Aprovar**, **Recusar** e **Ajustar** (o mestre arrasta outro destino). Propostas expiram em 60 s; uma proposta
repetida (mesmo `id`) é ignorada; uma proposta feita sobre versão velha é recusada sozinha (D5). O mestre move
qualquer token sem proposta. Cada movimento aprovado vira uma linha discreta no chat.
**Testes:** duplicada, expirada, versão velha, token de outra pessoa e caminho que atravessa parede.
**Pronto quando:** os 10 cenários de falha da lista abaixo foram testados à mão ou no Node.

### 1.7 Vista isométrica (feita; `iso()` em `js/map-view.js`, botão "Isométrico" no painel)
Segundo desenho em `map-view.js` usando o mesmo modelo: losangos, paredes com altura e tokens ordenados por
profundidade. Um botão troca a vista; clicar numa célula na vista isométrica aponta a mesma célula da vista de cima.
**Pronto quando:** trocar de vista no meio de uma proposta não muda o destino nem o caminho.

## Cenários de falha que precisam estar cobertos

1. O jogador sai no meio de uma proposta: ela expira e nada muda.
2. O mestre recusa: o token volta e o jogador vê o motivo.
3. Dois jogadores pedem para mover o mesmo token: só o dono pode pedir; com dono duplicado, a segunda proposta cai por
   versão velha.
4. A mesma proposta chega duas vezes (pelo repasse do chat): ignorada pelo `id`.
5. O caminho atravessa uma parede: recusado antes de chegar ao mestre e de novo no mestre.
6. Um jogador manda `map-op` ou `map-state` falso: recusado pela assinatura.
7. O mestre cai: o mapa fica só para ver, com o aviso "mestre fora da mesa".
8. O mestre volta: ele manda o estado e todos atualizam.
9. Um mapa grande demais ou malformado chega: recusado sem travar a tela.
10. Alguém troca a vista no meio de uma ação: nada muda no estado.

## Regras para quem implementar (Claude Code)

- Siga o estilo do projeto: JavaScript puro, um módulo por arquivo em `js/`, pendurado em `window.Telepatia`,
  comentários em português e nada de `npm` ou build.
- Arquivo novo em `js/` precisa da tag `<script>` em `index.html` (o `?v=` é posto pelo hook de commit).
- Não mexa em `net.js`, `chat.js` ou nos dados além do necessário para ligar o prefixo `map-`.
- Tudo que vem de outro aparelho é validado: tamanho, tipo e limite de frequência.
- Rode `node tools/dados.test.js` e `node tools/mapa.test.js` antes de cada commit.
- Uma etapa por vez, com seus critérios cumpridos, antes da próxima.

## Depois da Fase 1 (sem detalhe ainda)

| Fase | O quê | Custo |
|---|---|---|
| 2 | Fichas simples, iniciativa e turnos no mapa, alcance e linha de visão | Grátis |
| 3 | Neblina de guerra, camada só do mestre, luz | Grátis |
| 4 | Voz para ação: cada jogador transcreve o próprio microfone e um interpretador simples ("andar 3 quadrados para o norte") gera a proposta da etapa 1.6 | Grátis (reconhecimento do navegador ou Whisper no aparelho) |
| 5 | IA opcional para frases difíceis, mapa a partir de uma descrição e leitura de imagem de mapa | Grátis com limites (chave de plano gratuito de cada mestre) ou pago por uso |
| 6 | Regras de Tormenta 20 cadastradas pelo mestre, combate e magias com efeitos | Grátis |
