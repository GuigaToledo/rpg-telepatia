# Documentação do projeto Rpg Telepatia: mapas, voz, IA e combate

Pacote de planejamento (dezembro de 2026). Só texto: **nenhuma linha do app foi mudada** além do modelo do mapa da
etapa 1.1, que já existia. Regra do projeto: **custo zero**. Nada de plano pago, trial ou chave dentro do código.

## Por onde começar

| Quem | Leia |
|---|---|
| Quem vai decidir | este arquivo, `ROADMAP.md`, `DECISOES_TECNICAS.md` |
| Claude Code (implementação) | `/CLAUDE.md`, `IMPLEMENTACAO_CLAUDE_CODE.md`, depois o prompt da etapa em `PROMPTS_POR_FASE.md` |

## Índice

| # | Arquivo | Conteúdo |
|---|---|---|
| 1 | `AUDITORIA.md` | O que o app é hoje (fatos do código, hipóteses, recomendações) |
| 2 | `ARQUITETURA.md` | Arquitetura atual e a futura "Telepatia Engine" em módulos |
| 3 | `ROADMAP.md` | Fases, dependências, prioridade e critérios de conclusão |
| 4 | `ESTRUTURA.md` | Pastas e arquivos novos, adaptados ao repositório real |
| 5 | `BANCO_DE_DADOS.md` | Dados guardados nos aparelhos (não há banco central) |
| 6 | `API_E_EVENTOS.md` | Mensagens entre aparelhos e contratos entre módulos |
| 7 | `IA_E_CUSTOS.md` | Voz e IA sem gastar: o que é grátis, o que não é |
| 8 | `MOTOR_DE_REGRAS.md` | Motor universal de regras e adaptador de Tormenta 20 |
| 9 | `SEGURANCA_E_TESTES.md` | Ameaças, permissões e plano de testes |
| 10 | `DECISOES_TECNICAS.md` | Decisões, alternativas descartadas e porquê |
| 11 | `IMPLEMENTACAO_CLAUDE_CODE.md` | Regras de trabalho para quem for programar |
| 12 | `PROMPTS_POR_FASE.md` | Um prompt pronto por etapa |
| + | `FASE1_MAPA.md` | Plano detalhado da Fase 1 (já existia; é a base do roadmap) |

## Onde o plano diverge do prompt original (e por quê)

1. **Não existe servidor.** O prompt fala em "servidor como autoridade". O app é 100% entre aparelhos (MQTT público
   para o encontro, WebRTC para o resto). A autoridade passa a ser **o aparelho do mestre**, com estado assinado.
   Criar servidor teria custo e manutenção, contra a regra do projeto.
2. **Não existem contas nem papel de mestre hoje.** Serão criados de forma verificável (chave assinada, decisão D2).
3. **O prompt pedia 12 documentos e 9 fases.** Mantidos, mas ordenados pelo que dá para entregar de graça e testar:
   mapa e aprovação primeiro (sem IA), voz depois, IA por último e opcional.
4. **Dados de Tormenta 20.** Não serão embutidos fichas, monstros nem magias do livro (direitos autorais). O mestre
   cadastra o que usa; o app só traz o mecanismo e as regras de dados que já existem.

## Estado hoje

- Feito: auditoria, plano da Fase 1, etapa 1.1 (modelo do mapa, 23 testes), dados de Tormenta 20 (27 testes).
- Próximo: etapa 1.2 (movimento). Ver `PROMPTS_POR_FASE.md`.
- Branch atual: `docs/plano-mapa`.
