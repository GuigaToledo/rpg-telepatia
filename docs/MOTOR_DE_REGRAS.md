# Motor de regras

## 1. O que já existe [código]
`js/dice.js` + `dice-net.js`: rolagem justa entre aparelhos, d4 a d100, melhor/pior de 2 a 5 d20, margem de ameaça
(10 a 20), multiplicador de crítico ×2 a ×4 sobre os dados (o modificador não é multiplicado), fórmula livre
(`1d8+2d6+3`, `2d20kh+5`). 27 testes. **É a base da F6: não reescrever.**

## 2. Princípio: motor universal + adaptador

```
 rules.js (universal)             rules-t20.js (adaptador)           dados do mestre (JSON)
  Atributo, Perícia, Teste         lê/valida o "pacote do sistema"    perícias, magias, condições,
  Ataque, Defesa, Dano, Cura       → fornece ao motor: fórmulas,       armas, monstros que o MESTRE
  Condição, Recurso, Iniciativa      nomes, regras de crítico...       cadastrou ou importou
  Progressão (níveis)
```
O motor **não conhece** nenhum sistema: recebe um *pacote de sistema* (objeto de dados + pequenas funções de regra
declaradas em lista fechada). Trocar de sistema = trocar de pacote; mapa, voz e rede não mudam.

### Formato do pacote (rascunho)
```js
{ id:'t20', name:'Tormenta 20', schema:1, source:'cadastro do mestre',
  attributes:['FOR','DES','CON','INT','SAB','CAR'],
  checks:{ formula:'1d20 + mod', crit:{ source:'weapon.margin', mult:'weapon.mult' } },
  resources:['pv','pm'],
  conditions:[{ id, name, effects:[...] }],     // efeitos de uma lista fechada: 'mod-attr','mod-defesa','impede-acao',...
  skills:[], weapons:[], spells:[], monsters:[] }
```
`effects` usa **vocabulário fechado** (nada de texto livre executável). O que o vocabulário não cobre o mestre aplica
à mão com uma "nota de regra" no log; o motor não inventa.

## 3. Operações do motor
`resolve(action)` calcula e devolve `{ rolls, changes, log }` **sem aplicar nada**; aplicar é do mestre após aprovar.
Ações: `check`, `attack`, `cast`, `heal`, `condition-add/remove`, `initiative`, `rest`. Cada resultado cita as regras
usadas (rastreável): `log:[{rule:'t20.crit.margin', value:19, source:'arma Espada (cadastro do mestre)'}]`.

## 4. Adaptador de Tormenta 20 (F6)

**Fatos já confirmados e implementados:** margem de ameaça da arma (18/19/20, padrão 20) e multiplicador (×2/×3/×4,
padrão ×2), crítico multiplica os dados de dano. **Pendente de conferir no livro:** se bônus fixos entram no
multiplicador (hoje não entram).

**Regra de conteúdo (obrigatória):**
- **Não embutir** no repositório fichas de classes, listas de magias, bestiário ou textos do livro: são protegidos.
- O adaptador entrega **a estrutura** (campos, fórmulas genéricas de teste/ataque/dano, PV/PM, condições como
  contêineres) e o mestre **cadastra** os próprios valores (formulário ou importação de arquivo `.json`).
- Todo item cadastrado guarda `source` (de onde veio: "livro básico p. X, cadastrado por fulano") e `validated:false`
  até o mestre marcar como conferido. Itens não validados aparecem com aviso.
- Onde a regra não for conhecida, o motor pede ao mestre em vez de adivinhar.

## 5. Magias (F6/F7)
Magia cadastrada = `{ name, cost:{pm}, range, area:{shape,size}, save?, effect:[...], fx:'fogo' }`. A frase "lanço Bola
de Fogo nos três inimigos perto da árvore" vira proposta com **lista de alvos resolvida pelo motor** (alcance, área,
linha de visão do mapa), mostrada ao mestre antes de rolar. Resistência, dano e cura passam pelo `resolve`.

## 6. Testes obrigatórios do motor (`tools/regras.test.js`)
Determinismo com sementes fixas; crítico só quando o d20 ≥ margem e acerta; PV nunca abaixo de 0 nem acima do máximo
sem regra que permita; condição expira; custo de PM recusado se insuficiente; pacote inválido recusado; trocar de
pacote não altera o resultado de outro; item `validated:false` gera aviso; nenhuma ação altera estado sem `apply`.
