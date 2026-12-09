# Estrutura de pastas

Estrutura **real** hoje: `js/` (módulos), `vendor/` (terceiros copiados), `tools/` (testes e scripts), `docs/`,
`desktop/` (Electron), `android/` (WebView), `img/`, `style.css`, `index.html`, `entrar.html`, `version.json`.
**Não** criar `src/`, `package.json`, pasta de build nem subpastas profundas: o projeto é plano de propósito.

## Arquivos novos por fase (todos em `js/`, no padrão `(function(){ const T = window.Telepatia ... })()`)

| Fase | Arquivos | Tag `<script>` no `index.html` |
|---|---|---|
| F1 | `map-model.js` ✔, `map-move.js`, `map-view.js`, `map-editor.js`, `session.js`, `map-net.js`, `proposals.js`, `map-ui.js` | após `dice-ui.js`, antes de `app.js`, nesta ordem de dependência |
| F2 | `map-iso.js` (se não entrar na F1), `sheets.js`, `turns.js`, `los.js` | idem |
| F4 | `voice.js`, `intent.js`, `intent-pt.js` (léxico em português) | idem |
| F5 | `ai.js`, `ai-providers.js`, `mapgen.js` | idem |
| F6 | `rules.js`, `rules-t20.js`, `combat.js` | idem |
| F7 | `effects.js` | idem |
| F8 | `campaign.js`, `memory.js` | idem |
| qualquer | `assets.js` | idem |

Convenção: um arquivo = um módulo = `T.NomeEmPascal` (como `T.MapModel`, `T.Dice`). Módulos **sem tela** (`map-model`,
`map-move`, `rules`, `intent`, `los`) não tocam em `document`, para rodarem nos testes em Node.

## Testes (`tools/`)
Um arquivo por área, mesmo estilo de `dados.test.js`: `mapa.test.js` ✔, `movimento.test.js`, `sync.test.js`,
`propostas.test.js`, `intent.test.js` (com a tabela de frases em `tools/fixtures/frases.json`), `regras.test.js`,
`combate.test.js`. Um script `tools/testar-tudo.js` roda todos e sai com erro se algum falhar. Sem framework.

## Dados e recursos
- `vendor/` só recebe biblioteca de terceiros copiada, com o arquivo de licença ao lado e a versão no nome.
- `img/assets/` para tiles e sprites **próprios ou com licença livre**, com `img/assets/LICENCAS.md` listando cada um.
  Imagens enviadas pelos jogadores **não** entram no repositório: ficam no IndexedDB (ver `BANCO_DE_DADOS.md`).
- `docs/` guarda estes documentos; decisões novas entram em `DECISOES_TECNICAS.md`.

## O que não mexer sem necessidade
`net.js`, `chat.js`, `dice*.js`, `desktop/`, `android/`, `tools/versao.ps1` e o hook de commit. Mudanças em `app.js`
se limitam a: inicializar o módulo, rotear prefixos (`map-`, `prop-`, `voice-`) e chamar `reset()` ao sair da sala.
