# Mensagens e contratos

## 1. Transporte [código]
Mensagens vão pelo canal de dados `chat` (WebRTC) como JSON, entregues por `chat.js` em `events.onOther(peerId, data)`
e roteadas em `app.js` por prefixo. Prefixos: `music`, `replay*`, `dice-*` (existentes) e novos: `map-*`, `prop-*`,
`voice-*`, `camp-*`. Quem não tem ligação direta recebe por repasse do chat.

Toda mensagem nova segue: campo `t` (tipo), `v` (versão do protocolo, começa em 1), tamanho ≤ 16 KB (maior = pedaços),
limite de frequência por autor (como `ROLL_GAP` em `dice-net.js`), validação campo a campo antes de usar.
Aparelho antigo **ignora** `t` desconhecido; por isso mensagens novas nunca dependem de resposta de aparelho velho.

## 2. Mensagens

| `t` | De → para | Campos | Quem aceita / como valida |
|---|---|---|---|
| `map-want` | qualquer → mestre | `mapId?` | mestre responde com `map-state`; limite 1 por 5 s por autor |
| `map-state` | mestre → todos | `state`, `sig`, `part`/`parts`, `rid` | assinatura do mestre conferida; `version` ≥ a atual; pedaços ≤ 16 KB; `clean()` |
| `map-op` | mestre → todos | `op`, `version`, `sig` | assinatura; `version` = atual+1 (senão pede `map-want`) |
| `prop-new` | jogador → mestre | `id`, `kind`, `tokenId`, `params`, `baseVersion` | só o dono do token; `id` único; ≤ 3 pendentes por autor |
| `prop-answer` | mestre → autor | `id`, `ok`, `reason?`, `sig` | o resultado real chega como `map-op` |
| `prop-ask` | mestre → autor | `id`, `question` | pedido de esclarecimento |
| `voice-text` | jogador → mestre | `id`, `text`, `at` | só aparece ao mestre; limite de tamanho e taxa; vira entrada do `intent.js` |
| `camp-share` | mestre → todos | `item`, `sig` | só o que o mestre marcou como visível |
| `master-hello` | mestre → todos | `pub`, `fp` | adota a chave se for a primeira; avisa se mudou |

`prop-new` e `map-propose` do plano da Fase 1 são o mesmo conceito: usar **`prop-new`** (nome final); em
`FASE1_MAPA.md` ler `map-propose` como `prop-new` com `kind:'move'` e `params:{path}`.

## 3. Assinatura
ECDSA P-256 (WebCrypto). O que se assina: `canon({kind, id, version, mapId, payload})` em JSON canônico (chaves
ordenadas), como `Dice.canon`. Verificar sempre com a chave guardada em `Mesa.masterKeyPub`, nunca com a que veio na
própria mensagem.

## 4. Contratos entre módulos (funções, não rede)

```js
// map-move.js
T.MapMove.cost(state, from, to)                -> number            // regra de diagonal do mapa
T.MapMove.path(state, tokenId, to)             -> { ok, cells, cost, alerts:[] } | { ok:false, why }
T.MapMove.check(state, tokenId, cells)         -> { ok, cost, alerts, why? }   // revalida um caminho proposto
// proposals.js
T.Proposals.create(kind, tokenId, params)      -> proposta (já validada localmente)
T.Proposals.decide(id, 'ok'|'no'|{edit})       -> { op } | null     // só no mestre
T.Proposals.expire(now)
// intent.js  (nunca executa; só interpreta)
T.Intent.parse(text, ctx)  -> { type:'move'|'attack'|'cast'|'interact'|'talk'|'rule-question'|'unclear',
                                confidence:0..1, params, ask? }
// ai.js
T.AI.run(task, input, schema) -> Promise<{ ok, data, cost, cached }>   // sempre validado pelo schema; falha = ok:false
// rules.js
T.Rules.resolve(system, action, state) -> { rolls:[], changes:[], log:[] }   // calcula; quem aplica é o mestre
```

## 5. Eventos locais (barramento simples)
`T.bus.on/emit` (a criar em `session.js`): `map:changed`, `map:view`, `prop:new`, `prop:decided`, `turn:next`,
`voice:text`, `master:lost`, `master:back`. Só notificação: quem escuta lê o estado, não recebe poder de alterá-lo.

## 6. Reconexão e duplicidade
- Quem volta pede `map-want`; o mestre ao voltar manda `map-state` a todos.
- Toda mensagem tem `id` ou `version`; repetida (repasse) é ignorada. `version` antiga é ignorada.
- Proposta pendente expira em 60 s; ao reconectar o autor vê o estado, nunca "reaplica" proposta antiga.
