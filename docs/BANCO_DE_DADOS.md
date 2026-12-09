# Dados e persistência

**Não existe banco central** [código]. Cada aparelho guarda o que precisa no **IndexedDB** (volumes maiores) e no
**localStorage** (pequenas preferências). Já em uso: IndexedDB `rpg-telepatia-chat` (histórico), `localStorage`
`rpg-telepatia-id`, `-dados`, `-atalhos`, `-dados-ocultos`.

Consequência: não há "migração de servidor". Há **versão de esquema** em cada registro e uma função de migração local.
Regra: todo registro guardado leva `schema: N`; ao abrir, `migrate(registro)` sobe a versão passo a passo; registro de
versão **maior** que a conhecida é preservado e **não** editado (app antigo não destrói dado de app novo).

## Quem guarda o quê

| Dado | Quem guarda | Onde | Observação |
|---|---|---|---|
| Mapas da mesa (estado oficial, versões) | **Mestre** | IndexedDB `rpg-telepatia-mapa` | fonte da verdade |
| Último estado recebido | Todos | mesma base, loja `cache` | só para ver, se o mestre cair |
| Chave privada do mestre | Mestre | IndexedDB, **não exportável** | perde o aparelho = perde a autoria (ver riscos) |
| Impressão digital do mestre | Todos | loja `mesas` | chave pública + fingerprint por código de mesa |
| Fichas | Dono da ficha; cópia no mestre | loja `fichas` | o mestre tem a cópia oficial |
| Campanha, diário, NPCs | Mestre | loja `campanha` | exportável em arquivo `.json` |
| Imagens (fundo, assets enviados) | Quem enviou; espalhadas por pedaços | loja `blobs` | limite por arquivo e total |
| Chave de IA do mestre | Mestre | `localStorage`, nunca enviada, nunca no código | opcional |
| Auditoria (aprovações) | Mestre | loja `auditoria`, máx. 5000 linhas | |

Exportar/importar: o mestre pode baixar tudo da mesa em um `.json` (backup contra perda do aparelho). Esse backup é a
estratégia de recuperação; é recomendado em `SEGURANCA_E_TESTES.md`.

## Modelos (rascunho; o validador de cada um mora no módulo dono)

```js
Mesa     { code, masterKeyPub /*JWK*/, fingerprint, createdAt, schema }
Mapa     { id, name, version, schema, grid:{w,h,cell,diagonal,kind:'quad'|'hex'}, terrain, walls, structures, tokens,
           layers:{ light, fog, gm }, background:{ blobId, scale, dx, dy } | null }   // map-model.js já cobre grid/terrain/walls/tokens
Versao   { mapId, version, savedAt, state }            // até 50 por mapa; as mais antigas são podadas
Token    { id, name, owner /*id de autor*/, charId|null, x, y, size, color, hidden, kind:'pc'|'npc'|'monster', sprite? }
Ficha    { id, owner, system:'t20'|'livre', name, hp:{cur,max}, attrs:{}, skills:{}, conditions:[], inventory:[], notes }
Proposta { id, author, tokenId, kind, params, baseVersion, createdAt, expiresAt, status:'pend'|'ok'|'no'|'exp'|'cancel', reason? }
Auditoria{ at, by, proposalId, decision, opHash }
Campanha { id, name, sessions:[], npcs:[], places:[], quests:[], journal:[{at, text, visibleToPlayers}], summaries:[] }
Asset    { id, name, kind, w, h, origin:'proprio'|'enviado'|'ia', license, views:['top','iso'], blobId, tags }
```

## Limites (evitam travar celular modesto)
Mapa ≤ 200×200 células (já em `map-model.js`); ≤ 200 tokens; imagem de fundo ≤ 4 MB (reduzida no envio); biblioteca
de assets ≤ 100 MB por aparelho; versões de mapa ≤ 50; auditoria ≤ 5000.

## Migração
1. Esquema novo = `schema` maior + função `migrate` com teste que parte de um arquivo de exemplo da versão anterior.
2. Nunca apagar campo desconhecido ao reescrever (guarda em `extra`).
3. Mudança incompatível só com backup automático prévio na loja `backup` e aviso ao mestre.
