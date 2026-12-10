# Rpg Telepatia

- Site estático em JavaScript puro (sem npm, sem build). Os apps de Windows (Electron) e Android (WebView) abrem o
  site publicado, então o que vai para a `main` chega na hora a todos.
- Antes de mexer no mapa, leia `docs/AUDITORIA.md` e `docs/FASE1_MAPA.md`. Siga as etapas na ordem, uma por vez.
- Testes: `node tools/dados.test.js`, `node tools/mapa.test.js` `node tools/movimento.test.js`, `node tools/mapview.test.js` e `node tools/editor.test.js` `node tools/sync.test.js` `node tools/propostas.test.js` `node tools/intent.test.js` `node tools/los.test.js` `node tools/fichas-turnos.test.js` `node tools/neblina.test.js` `node tools/regras.test.js` `node tools/mapgen.test.js` `node tools/campanha.test.js` `node tools/versoes.test.js` `node tools/efeitos.test.js` `node tools/objetos.test.js` `node tools/ia.test.js` `node tools/importar.test.js` `node tools/pdf.test.js` `node tools/casas.test.js` `node tools/t20.test.js` e `node tools/livro.test.js` `node tools/tokenedit.test.js` `node tools/presets.test.js` `node tools/acao.test.js` `node tools/skins.test.js` `node tools/poderes.test.js`.
- Hook de commit: `git config core.hooksPath tools/hooks` (atualiza a versão e o `?v=` do `index.html`).
- Nunca gerar custo: nada de serviço pago, plano, trial ou chave de API no código.
- Visão geral, roadmap e prompts por etapa: `docs/README.md`. Siga `docs/IMPLEMENTACAO_CLAUDE_CODE.md`.
