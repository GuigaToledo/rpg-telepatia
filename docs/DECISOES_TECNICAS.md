# Decisões técnicas

Formato: decisão · por quê · o que foi descartado. Novas decisões entram no fim com data. D1 a D7 são as de
`FASE1_MAPA.md` (resumidas aqui).

| # | Decisão | Por quê | Descartado |
|---|---|---|---|
| D1 | O aparelho do mestre é a autoridade; sem servidor | Regra de custo zero; app já é ponto a ponto | Servidor próprio (custo, manutenção, contas); estado "de todos" (sem árbitro) |
| D2 | Mestre provado por assinatura ECDSA P-256; impressão digital no convite | Não há login conferido; WebCrypto é nativo e grátis | Login Google (hoje não é verificado e está desligado); senha compartilhada |
| D3 | Um mapa lógico, duas vistas | Trocar vista não pode mudar posição nem regra | Duas representações sincronizadas |
| D4 | Canvas 2D sem biblioteca, vista isolada | Sem build; CSP bloqueia CDN; roda em celular fraco | PixiJS agora (vendor/ + peso; reavaliar só se medição na F1.3 reprovar) |
| D5 | `version` em todo estado, `baseVersion` nas propostas | Evita executar aprovação sobre cenário velho | Aprovação sem versão |
| D6 | Recurso novo atrás de "experimental" | `main` chega na hora a todos | Publicar direto |
| D7 | Diagonal configurável, sem presumir regra do T20 | Não inventar regra | Fixar 1-2-1 |
| D8 | Cada jogador transcreve o próprio microfone e manda texto | Identidade garantida, sem diarização, sem gastar banda | Mixar e diarizar; mandar áudio a um serviço |
| D9 | Interpretador por regras antes de IA | Grátis, offline, previsível, testável | IA para toda frase |
| D10 | IA opcional, chave do próprio mestre, só no aparelho dele | R$ 0 e sem segredo no repositório | Chave no código; proxy nosso (custo e risco) |
| D11 | Dados de Tormenta 20 cadastrados pelo mestre, com origem e validação | Direitos autorais; não inventar regra | Embutir bestiário/magias |
| D12 | Fonte única de rolagem: `dice.js` existente | Já testado e justo | Segundo sistema de dados |
| D13 | Bus de eventos local e módulos de arquivo, não "microserviços" | O prompt cita módulos, não servidores | Processos separados |
| D14 | Mensagens `map-`/`prop-`/`voice-` pelo canal `chat` + `onOther` | Já entrega, repassa e é testado | Novo canal WebRTC (mexe em `net.js`) |
| D15 | Estado em IndexedDB com `schema` por registro e backup `.json` | Sem banco central; perder aparelho é o risco | localStorage para tudo (limite pequeno) |
| D16 | Imagens enviadas não vão ao repositório; assets próprios têm licença listada | Direitos e tamanho do repo | Commit de imagens de terceiros |
| D17 | Proposta unificada `prop-new` (substitui `map-propose`) | Serve para movimento, ataque e magia | Mensagem por tipo de ação |

## Riscos abertos
1. **Mestre sem servidor:** se ele cai, ninguém decide. Mitigação: mapa "só ver" e backup. Aceito.
2. **Web Speech/Whisper nos três apps:** não verificado (F4.1 decide; plano B: digitar o comando).
3. **WebView do Android com WebGPU/WASM pesado:** não verificado; modelos locais podem não rodar em celular fraco.
4. **MQTT público** pode sair do ar (já é risco existente, fora do escopo).
5. **Regra de bônus no crítico do T20** a conferir no livro.
6. **Aikido/hook de commit** só roda se instalado; sem ele, conferir chaves à mão.

## Registro de mudanças de decisão
(vazio) — acrescente aqui: data · decisão alterada · motivo · impacto.
