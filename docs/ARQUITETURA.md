# Arquitetura

## 1. Hoje [código]

```
 Navegador ─┐
 Windows (Electron) ──► abrem o SITE PUBLICADO (GitHub Pages) ◄── Android (WebView)
 Android ───┘
 Dentro do site, JavaScript puro, um módulo por arquivo, tudo em window.Telepatia:
   net.js        encontro por MQTT (cifrado) + ligações WebRTC (voz, vídeo, 3 canais de dados)
   chat.js       mensagens, histórico no IndexedDB, repasse; entrega tipos desconhecidos em onOther
   app.js        liga tudo; distribui mensagens por prefixo (music, replay*, dice-*)
   dice*.js      rolagem justa (commit + testemunha), animação, painel
   map-model.js  modelo lógico do mapa (etapa 1.1; ainda sem tag <script>)
```

Pontos que mandam em todo o desenho:

- **Sem servidor, sem banco central, sem contas.** O estado vive nos aparelhos.
- **Qualquer mudança na `main` chega na hora aos três apps.** Recurso novo nasce escondido (opção "experimental").
- **CSP:** scripts só do próprio site. Bibliotecas vão copiadas em `vendor/`. Sem CDN.
- **Canal de extensão já existe:** o canal de dados `chat` entrega mensagens de tipo desconhecido em `events.onOther`.
  O mapa, a voz e a aprovação usam isso, como os dados já fazem (`dice-*`).

## 2. Futuro: Telepatia Engine

Não são servidores: são **módulos de arquivo** no mesmo estilo de hoje. O que depende de quê (setas = "usa"):

```
                       ┌────────────── app.js (cola; só liga os módulos) ──────────────┐
 Voice ──► Interpreter ──► Proposals (Approval) ──► Session/GM authority ──► Sync (map-*)
 (voz)     (frase→ação)         │                         │                     │
                                ▼                         ▼                     ▼
                         Movement / Combat ◄──── Rules (universal + adaptador)   Chat/net (existentes)
                                │
                                ▼
                       MapModel (lógico) ◄── MapView top-down / MapView isométrico (só desenham)
                       Assets ──► MapView, Effects
 AI Orchestrator: usado só por Interpreter (frases difíceis), MapGen e CampaignMemory; sempre opcional
```

Regra de ouro: **setas só descem**. Nenhum módulo de baixo conhece o de cima (o `MapModel` não sabe de tela, rede,
voz ou regras). Isso evita dependência circular e deixa cada parte testável no Node.

| Módulo (nome do prompt) | Arquivo(s) | Responsabilidade | Entrada → saída |
|---|---|---|---|
| Map Studio (modelo) | `map-model.js` ✔ | Estado lógico, validação, aplicar/desfazer | operação → estado novo + operação inversa |
| Map Studio (vista) | `map-view.js`, `map-iso.js` | Desenhar e ler toques; zero regra | estado → pixels; toque → célula |
| Map Studio (editor) | `map-editor.js` | Ferramentas do mestre, desfazer, versões | ação do mestre → operação |
| Movement Engine | `map-move.js` | Distância, caminho, validação | estado + destino → caminho + alertas |
| Session Engine | `session.js` | Mestre, chaves, assinatura, campanhas, diário | — |
| Approval System | `proposals.js` | Propostas, expiração, duplicadas, auditoria | proposta → decisão → operação |
| Sync | `map-net.js` | `map-*` por pedaços, assinatura, versão | mensagens ↔ estado |
| Rules Engine | `rules.js`, `rules-t20.js` | Testes, ataques, dano, condições | ver `MOTOR_DE_REGRAS.md` |
| Combat Engine | `combat.js` | Turnos, iniciativa, alcance, área, efeitos | ação aprovada → mudanças de estado |
| Voice AI | `voice.js` | Transcrever o próprio microfone | áudio → texto + autor |
| Interpreter | `intent.js` | Frase → intenção estruturada (regras antes de IA) | texto → `{ação, alvo, quantidade...}` ou "pergunta" |
| AI Orchestrator | `ai.js` | Provedores trocáveis, limites, cache, timeout | tarefa → JSON validado |
| Asset Manager | `assets.js` | Biblioteca de imagens, metadados, licença | arquivo → asset |
| Effects | `effects.js` | Fogo, gelo, raio... só visual | `{tipo, de, para}` → animação |

## 3. Princípios

1. **A IA propõe, o motor valida, o mestre aprova, só então muda o estado.** A IA nunca escreve estado nem executa
   código; ela devolve JSON que passa por validação (`clean`) como qualquer mensagem de fora.
2. **Autoridade = aparelho do mestre.** Os outros guardam o último estado assinado e só mandam propostas.
3. **Um mapa lógico, várias vistas.** Posição, colisão e regras ficam no modelo.
4. **Camadas independentes.** O estado tem camadas (terreno, paredes, objetos, tokens, efeitos, luz, neblina,
   só-do-mestre); cada uma pode ser desenhada ou omitida sem mexer nas outras.
5. **Funciona sem IA.** Tudo que a IA faz tem um caminho manual; a IA é acelerador, não requisito.
6. **Tudo que chega de fora é validado**: tamanho, tipo, frequência, assinatura.
7. **Desempenho:** redesenhar só quando algo muda; trabalho pesado (A*, mapa grande, transcrição) em Web Worker
   (o CSP já aceita `worker-src blob:`); nada bloqueia o chat.

## 4. Camadas do estado do mapa (alvo)

`terrain` → `structures` (construções, objetos com altura) → `walls` → `tokens` (personagens, NPCs, monstros) →
`effects` (áreas, magias) → `light` → `fog` (neblina) → `gmLayer` (só o mestre vê). A Fase 1 usa `terrain`, `walls`
e `tokens`; as demais entram nas fases 2, 3 e 7. Formato em `BANCO_DE_DADOS.md`.

## 5. Autoridade e sincronização em uma figura

```
Jogador arrasta token ─► proposta (map-propose, baseVersion) ─► aparelho do MESTRE
   MESTRE valida (Movement), mostra cartão ─► Aprovar ─► aplica op, version+1, ASSINA ─► map-op para todos
   Todos conferem assinatura + version maior ─► aplicam.   Mestre cai ─► mapa vira "só ver".
```
