# Como o Claude Code deve trabalhar neste projeto

Leia `/CLAUDE.md`, este arquivo e **só** os documentos que a etapa pede (cada prompt em `PROMPTS_POR_FASE.md` diz
quais). Não releia o repositório inteiro a cada sessão: o estado está em `docs/README.md` ("Estado hoje") e no git log.

## Regras obrigatórias
1. Não mudar funcionalidade existente sem necessidade demonstrada. Chamada, chat e dados nunca podem quebrar.
2. Não apagar arquivo sem autorização do dono.
3. Não trocar tecnologia sem análise e registro em `DECISOES_TECNICAS.md`.
4. Não duplicar sistema que existe (dados, chat, rede, identidade, atualização).
5. Dependência nova: primeiro tente sem; se entrar, copiada para `vendor/` com licença; avise o dono.
6. Etapas pequenas; uma por vez; só avança com os critérios cumpridos.
7. Ler os arquivos envolvidos **antes** de editar; propor o plano em poucas linhas antes de mudar estrutura.
8. Teste para cada função importante; rode **todos** os testes antes de commitar.
9. Validar no navegador (várias abas) o que tem tela; relatar o que **não** foi testado (APK, Windows, iPhone).
10. Atualizar a documentação da etapa no mesmo commit (marcar como feito, anotar desvios).
11. Registrar decisão nova em `DECISOES_TECNICAS.md`.
12. Compatibilidade: Chrome, Windows (Electron) e Android (WebView). Nada que dependa de API só de um.
13. Sem código duplicado; responsabilidades separadas (modelo ≠ vista ≠ rede).
14. Funcionalidade pela metade fica atrás de "experimental" e documentada.
15. Não esconder erro com remendo; achar a causa.
16. Dado guardado novo = `schema` + migração + teste (`BANCO_DE_DADOS.md`).
17. Nunca expor chave; nunca pôr segredo no código nem em log.
18. A IA só propõe; nada altera estado sem validação e aprovação.
19. Fase só está concluída com testes e critérios de aceitação cumpridos.
20. **Custo:** nunca ativar plano, trial, assinatura, compra ou serviço pago. Se um passo puder custar: parar, explicar
    quanto pode custar e deixar o dono fazer (regra global do usuário).

## Fluxo de cada etapa
1. Ler `CLAUDE.md` + documentos citados + arquivos que serão tocados.
2. Resumir o plano (≤ 10 linhas) e os riscos. Se mudar estrutura: mostrar impacto e pedir OK.
3. Escrever os testes primeiro quando o módulo não tem tela.
4. Implementar o mínimo que cumpre os critérios.
5. Rodar testes; testar no navegador; medir desempenho quando a etapa pedir.
6. Atualizar docs; commitar na branch da etapa (`etapa-1-2-movimento`), um commit claro em português.
7. **Publicar na `main` só com o OK do dono** (a `main` chega aos três apps na hora).
8. Relatório final (modelo abaixo).

## Convenções de código
JavaScript puro; um módulo por arquivo em `js/`, pendurado em `window.Telepatia`; comentários em português explicando o
porquê; funções pequenas; sem `innerHTML` com dado externo; módulos sem tela não usam `document`; mensagens de rede
sempre passam por `clean`; limites no topo do arquivo (`LIMITS`), como em `map-model.js` e `dice.js`.

## Git e versão
Hook: `git config core.hooksPath tools/hooks` (recalcula versão e `?v=`). Tag `<script>` nova vai à mão no
`index.html`. Commits terminam com a linha de coautoria exigida pela sessão. Nunca `--no-verify`.

## Economia de créditos
Documentos persistentes em vez de re-análise; prompts por etapa; testes automáticos no lugar de conferência longa;
tarefas simples e mecânicas sem subagente; não colar arquivo grande na conversa (ler só o trecho).

## Modelo de relatório final
**Feito** (o que mudou, arquivos) · **Testes** (comandos e resultado) · **Verificado em** (navegador/abas; Windows e APK:
sim/não) · **Desvios** do plano · **Limitações e riscos** · **Próxima etapa** · **Custo gerado:** nenhum.
