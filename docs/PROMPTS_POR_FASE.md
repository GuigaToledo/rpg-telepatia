# Prompts por etapa (para colar no Claude Code)

Use **um prompt por vez**, em uma sessão nova. Cada um diz o que ler, o que fazer, o que não fazer e como provar que
terminou. **Cole o BLOCO COMUM abaixo antes do prompt da etapa** (o Claude Code já lê o `CLAUDE.md` sozinho).

```
BLOCO COMUM
Projeto: Rpg Telepatia (site estático em JavaScript puro, sem npm nem build; apps Windows/Android abrem o site
publicado, então tudo na `main` chega na hora a todos). Leia /CLAUDE.md e docs/IMPLEMENTACAO_CLAUDE_CODE.md antes de
começar. Responda em português. Custo zero: não ative nada pago, não ponha chave no código; se um passo puder gerar
custo, pare e avise. Primeiro leia os arquivos envolvidos e me mostre o plano em até 10 linhas e os riscos; só então
edite. Trabalhe numa branch própria; não publique na main sem meu OK. Rode node tools/dados.test.js, node
tools/mapa.test.js e os testes novos antes de cada commit. Atualize os docs tocados. No fim entregue o relatório final
(Feito, Testes, Verificado em, Desvios, Limitações, Próxima etapa, Custo gerado).
```

---

## P1.2 · Movimento (`js/map-move.js`)
**Contexto:** etapa 1.1 pronta (`js/map-model.js`, 23 testes). **Leia:** `docs/FASE1_MAPA.md` (D7, etapa 1.2),
`docs/API_E_EVENTOS.md` §4, `js/map-model.js`, `tools/mapa.test.js`.
**Objetivo:** distância, caminho mais curto e validação de caminho, sem tela e sem rede.
**Tarefas:** `T.MapMove.cost/path/check` (A*) respeitando parede, porta fechada, célula `#`, tokens, regra de
diagonal `1` e `1-2`, terreno difícil `,` (custo dobrado) e água `~` (transitável, configurável); diagonal não corta
quina de parede; alertas ("passa por porta aberta", "terreno difícil").
**Não faça:** tela, rede, `index.html`, regras de Tormenta.
**Testes:** `tools/movimento.test.js` com os casos de `SEGURANCA_E_TESTES.md` (map-move) + mapa 200×200 em < 100 ms.
**Aceite:** todos passam; `check` recusa caminho que atravessa parede; nenhuma exceção com entrada inválida.

## P1.3 · Vista de cima (`js/map-view.js`, `js/map-ui.js`)
**Leia:** `docs/FASE1_MAPA.md` (D4, D6, etapa 1.3), `index.html` (barra `#controls`, painel de dados `#dice-panel`
como exemplo de painel), `js/dice-ui.js` (estilo de painel), `style.css` (trechos de dados).
**Objetivo:** ver o mapa e os tokens, com zoom/arrasto por mouse e dedo.
**Tarefas:** Canvas 2D; grade, terreno, paredes/portas, tokens (nome, cor); redesenhar só quando algo muda; botão
"Mapa" na barra, **escondido** atrás de "Mapa (experimental)" nas configurações; câmeras continuam visíveis; tag
`<script>` de `map-model.js`, `map-move.js`, `map-view.js`, `map-ui.js` no `index.html`; mapa de demonstração local.
**Não faça:** rede, edição, propostas.
**Testes:** conversão célula↔pixel testada em Node (função pura); roteiro manual: 30×20 com 10 tokens, zoom, arrasto,
toque em celular (iframe 390 px).
**Aceite:** abre sem erro no console; opção desligada = nada muda para ninguém; mede e anota o fps.

## P1.4 · Editor do mestre (`js/map-editor.js`)
**Leia:** `FASE1_MAPA.md` (1.4), `BANCO_DE_DADOS.md`, `map-model.js` (operações).
**Tarefas:** ferramentas pintar terreno, parede, porta, token (criar/mover/apagar/editar); desfazer/refazer (50
passos) usando a operação inversa de `apply`; salvar em IndexedDB `rpg-telepatia-mapa` com `schema:1`; lista de mapas;
exportar/importar `.json` (validado por `clean`).
**Aceite:** mapa sobrevive a recarregar; desfazer 50 passos volta ao estado exato; importar arquivo inválido é recusado
com mensagem, sem travar. **Testes:** persistência e migração em Node com IndexedDB falso simples; roteiro manual.

## P1.5 · Mestre e sincronização (`js/session.js`, `js/map-net.js`)
**Leia:** `FASE1_MAPA.md` (D1, D2, 1.5), `API_E_EVENTOS.md` §1–3 e §6, `SEGURANCA_E_TESTES.md` §1,
`js/dice-net.js` (padrão de limites), `js/app.js` (roteamento `onOther`, `leave`), `js/chat.js` (`onOther`).
**Tarefas:** declarar-se mestre (par ECDSA no IndexedDB, não exportável); `master-hello`; impressão digital no convite;
assinar e conferir `map-state` (em pedaços ≤ 16 KB) e `map-op`; `map-want`; roteamento do prefixo `map-` em `app.js`
(só isso) e `reset()` ao sair; estado em cache para "só ver" se o mestre cair, com aviso.
**Não faça:** mexer em `net.js`/`chat.js`; propostas.
**Testes:** `tools/sync.test.js` (WebCrypto do Node): assinatura válida passa; adulterada, chave trocada, versão antiga
e mensagem gigante são recusadas; duas abas reais mostram o mesmo mapa; quem entra depois recebe; jogador forjando
`map-op` não muda nada.
**Aceite:** os critérios da etapa 1.5 de `FASE1_MAPA.md`, com 3 abas.

## P1.6 · Propostas e aprovação (`js/proposals.js`, painel do mestre)
**Leia:** `FASE1_MAPA.md` (1.6, D5, falhas 1–10), `API_E_EVENTOS.md` (`prop-*`), `SEGURANCA_E_TESTES.md`.
**Tarefas:** jogador arrasta o próprio token e vê caminho e distância (usa `MapMove`); `prop-new`; cartão do mestre
(jogador, token, de/para, distância, alertas) com Aprovar, Recusar, Ajustar e pedir esclarecimento; expiração 60 s;
duplicada ignorada; `baseVersion` velha recusada sozinha; limite 3 pendentes por autor; mestre move sem proposta;
linha discreta no chat por movimento aprovado; auditoria (5000 linhas) e desfazer o último movimento.
**Testes:** `tools/propostas.test.js` com os 10 cenários de falha; roteiro com 3 abas.
**Aceite:** todos os 10 cenários cobertos; token de outra pessoa nunca se move.

## P1.7 · Vista isométrica (`js/map-iso.js`)
**Leia:** `FASE1_MAPA.md` (D3, 1.7), `map-view.js`. **Tarefas:** segundo desenho sobre o **mesmo** modelo: losangos,
paredes com altura, tokens por profundidade; botão alterna; clique converte para a mesma célula; conversão
iso↔célula como função pura.
**Aceite:** alternar a vista no meio de uma proposta não muda destino nem caminho; testes de conversão passam.

## P2 · Editor completo, fichas e turnos (dividir em 2.1 a 2.6 do `ROADMAP.md`; um prompt por subetapa)
**Leia:** `ROADMAP.md` F2, `BANCO_DE_DADOS.md`, `MOTOR_DE_REGRAS.md` §1–2. **Objetivo da sessão:** *só a subetapa
indicada por mim*. Ex.: "2.4 fichas": `js/sheets.js`, modelo `Ficha` com `schema`, formulário, cópia oficial no mestre,
permissão (dono edita a própria), `tools/fichas.test.js`. "2.5": `js/turns.js` com iniciativa e passagem de turno
sincronizada pelo mestre. "2.6": `js/los.js` com alcance e linha de visão sobre as paredes do modelo.
**Aceite:** o da subetapa em `ROADMAP.md`; testes novos; sem mudar o que a F1 entregou.

## P3 · Neblina e luz
**Leia:** `ROADMAP.md` F3, `SEGURANCA_E_TESTES.md` (vazamento), `los.js`. **Tarefas:** campo de visão por token; o
mestre calcula e envia a cada jogador **só** o visível; camada do mestre nunca sai do aparelho dele; luz como alcance
com raio.
**Aceite:** teste que inspeciona as mensagens enviadas a um jogador e prova que não contêm token escondido nem célula
não vista.

## P4.1 · Spike de transcrição (decisão, sem produto)
**Leia:** `IA_E_CUSTOS.md` §2, `docs/AUDITORIA.md` (áreas não lidas: `js/media.js`, `js/worklet.js`,
`desktop/AudioCapture.cs`, android `MainActivity`). **Tarefa:** ler essas áreas e criar uma página de teste
descartável (`tools/spike-voz.html`) que roda cada opção (Web Speech, Whisper local, Vosk) no Chrome e informa
suporte, tamanho, latência e erros. **Não** integre ao app. **Entrega:** relatório com tabela por plataforma e a
recomendação; atualize `IA_E_CUSTOS.md`. **Atenção custo:** baixar modelo da internet é grátis, mas confirme licença
e **não** use API paga. Onde eu precisar testar (Windows instalado, APK), diga o passo exato.

## P4.2 · `voice.js`: transcrever o próprio microfone
**Leia:** relatório do P4.1, `API_E_EVENTOS.md` (`voice-text`), `js/media.js` (como o microfone é aberto).
**Tarefas:** botão "ouvir comandos" por jogador (desligado por padrão, indicador visível); transcrição local; filtro
simples descarta conversa comum; envia `voice-text` só ao mestre; alternativa de **digitar** o comando; áudio nunca
sai nem é guardado. **Aceite:** microfone mudo, permissão negada e desligar no meio não quebram a chamada; testes dos
limites de mensagem.

## P4.3 · `intent.js`: interpretador por regras em português
**Leia:** `SEGURANCA_E_TESTES.md` (tabela de frases), `API_E_EVENTOS.md` §4 (`Intent.parse`), `map-move.js`.
**Tarefas:** léxico em `intent-pt.js` (direções, números por extenso e dígitos, "quadrados/casas/metros", nomes de
tokens do mapa por prefixo); distinguir ordem, pergunta, conversa, ambígua; resultado estruturado com `confidence`;
`tools/fixtures/frases.json` com **≥ 60 frases** e `tools/intent.test.js`.
**Aceite:** **0 ação indevida** em pergunta/conversa/hostil; ≥ 90 % nas frases claras; nunca executa, só devolve
intenção.

## P4.4 · Voz → proposta
**Tarefas:** `voice-text` do jogador → `Intent.parse` no aparelho do mestre → se `move`, calcula caminho com
`MapMove` e cria proposta `prop-new` marcada "por voz" mostrando a **frase original** ao lado da interpretação; se
`unclear`, `prop-ask` ao jogador. **Aceite:** nada se move sem aprovação; teste ponta a ponta com 3 abas e frases do
fixture.

## P5 · IA opcional (`js/ai.js`, `js/ai-providers.js`, `js/mapgen.js`) — dividir em 5.1, 5.2, 5.3
**Leia:** `IA_E_CUSTOS.md` inteiro, `SEGURANCA_E_TESTES.md` §1. **ATENÇÃO CUSTO:** antes de qualquer chamada real,
confirme comigo qual provedor e qual **plano gratuito**; eu mesmo crio a conta e colo a chave nas configurações. Não
crie conta, não ative trial, não coloque chave no código.
- 5.1 `ai.js` com provedor **falso** nos testes: schema, orçamento, cache, timeout, 1 retentativa, resposta inválida.
- 5.2 Um adaptador real (o que eu escolher) e uso em `Intent` só para frases `unclear`.
- 5.3 Mapa por descrição: o modelo devolve JSON de operações; passa por `MapModel.clean`; **o mestre revisa antes de
  entrar em jogo**. Modelos prontos e gerador procedural funcionam sem IA.
**Aceite:** com IA desligada/sem chave/sem internet tudo funciona; uso mostrado ao mestre; nenhuma chave em log.

## P6 · Regras e combate (6.1 motor, 6.2 adaptador T20, 6.3 combate, 6.4 magias)
**Leia:** `MOTOR_DE_REGRAS.md`, `js/dice.js`, `js/dice-net.js`, `turns.js`, `los.js`. **Regras:** não inventar nem
copiar conteúdo do livro; só estrutura e cadastro pelo mestre com `source` e `validated`. **Tarefas:** `rules.js`
(ações `check/attack/cast/heal/condition`), `rules-t20.js`, `combat.js` (turno, alcance, área, linha de visão),
resolução devolvendo `{rolls, changes, log}` sem aplicar; aprovação do mestre aplica; usa as rolagens justas
existentes. **Aceite:** testes de `MOTOR_DE_REGRAS.md` §6; combate 3×3 de ponta a ponta com 3 abas.

## P7 · Efeitos visuais (`js/effects.js`)
**Leia:** `ROADMAP.md` F7, `js/dice-anim.js` (padrão de animação e respeito a "reduzir movimento"). **Tarefas:**
efeitos em Canvas, independentes de regra: `{tipo, de, para, área}`; poucos primeiro (fogo, gelo, raio, explosão,
projétil); sem imagem nova por ação. **Aceite:** 30 fps num celular modesto (anote o aparelho); desligável.

## P8 · Campanha e mestre IA (`js/campaign.js`, `js/memory.js`)
**Leia:** `ROADMAP.md` F8, `BANCO_DE_DADOS.md` (`Campanha`), `IA_E_CUSTOS.md` §4. **Tarefas:** diário, NPCs, locais,
missões com visibilidade controlada pelo mestre; busca por palavras; recuperação seletiva de contexto com orçamento;
exportar/importar. IA só se já existir a F5. **Aceite:** o jogador nunca recebe item não marcado como visível
(teste); contexto enviado à IA respeita o limite.

## P9 · Otimização e lançamento
**Leia:** `SEGURANCA_E_TESTES.md` §6, `ROADMAP.md` F9. **Tarefas:** rodar todos os testes e o checklist, perfilar,
varrer o repositório por segredos, revisar permissões, README de jogador, relatório final do projeto. **Aceite:**
checklist 100 % marcado ou itens pendentes listados com motivo.
