# Roteiro de teste do mapa (para o dono, passo a passo)

O Chrome automatizado que uso aqui não consegue entrar na chamada (pede permissão de microfone), então estes passos
**só você consegue fazer** e são os que faltam para dar a Fase 1 por concluída. Marque cada linha; se algo falhar,
anote o número do passo e o que apareceu.

## A. Sozinho, com 3 janelas do Chrome (10 minutos)
1. Na pasta do projeto, abra um terminal e rode `python -m http.server 8137`. (Se já estiver rodando, pule.)
2. Abra 3 janelas do Chrome em `http://localhost:8137/`. Em cada uma: **Configurações → Recursos experimentais →
   ligue "Mapa (experimental)"**.
3. Em cada janela use um nome diferente (**Mestre**, **Ana**, **Beto**) e **o mesmo código de mesa** (ex.: `teste-mapa-123`).
   Permita o microfone quando o Chrome pedir.
4. Nas três, clique no botão do mapa (ícone de mapa na barra de baixo).
5. Na janela **Mestre**: clique **Sou o mestre**. Deve aparecer a chave (grupos de letras e números) na barra de status.
   - Esperado: nas janelas Ana e Beto o mapa do Mestre aparece igual, e o aviso "Mestre desta mesa" no chat.
6. **Mestre:** modo **Editar** → escolha um token (ex.: Aldric) → no seletor de dono escolha **Dono: Ana**. Faça o mesmo
   com outro token para **Beto**.
7. **Ana:** toque no token dela, toque num destino. Deve aparecer o caminho e o custo. Clique **Pedir ao mestre para mover**.
   - Esperado: no Mestre aparece um cartão com os botões Aprovar, Ajustar, Recusar, Perguntar.
8. **Mestre:** clique **Aprovar**. Esperado: o token anda nas três janelas e aparece uma linha no chat.
9. **Ana** tenta o token do Beto: não deve conseguir (mensagem "esse token não é seu").
10. **Mestre:** peça de novo e use **Recusar** com um motivo. Esperado: Ana vê o motivo.
11. **Voz/texto (Ana):** digite `ando 3 quadrados para o norte` e **Entender**. Esperado: o caminho aparece; só vai ao
    mestre se ela clicar em Pedir. Digite `posso andar?` e `o dragão é forte`: nada deve acontecer.
12. **Turnos (Mestre):** **Iniciar combate**, **Próximo turno** algumas vezes. Esperado: Ana e Beto veem "vez de ...".
13. **Neblina (Mestre):** marque **Neblina**. Esperado: Ana vê só o que o token dela enxerga (o resto escurece e
    tokens longe somem); o Mestre continua vendo tudo. Desmarque: tudo volta.
14. **Efeitos (Mestre):** escolha "Explosão", clique **Efeito**, toque no mapa. Esperado: aparece nas três janelas.
15. **Isométrico:** clique **Isométrico** em qualquer janela. Esperado: muda só o desenho; caminho e seleção ficam.
16. **Mestre cai:** feche a janela do Mestre. Esperado: Ana e Beto veem o aviso "O mestre saiu: o mapa fica só para ver".
    Reabra o Mestre, entre na mesma mesa, clique **Sou o mestre**: o mapa volta nas outras.

## B. Com amigos / outros aparelhos (depois de publicar)
17. Repita 4 a 10 com um celular Android (Chrome) como jogador e o computador como mestre.
18. No celular: o mapa cabe na tela? Dá para tocar nos tokens? Arrastar e dar zoom com dois dedos funcionam?
19. No programa de **Windows** instalado e no **APK**: repita 4 a 8 (o programa abre o site publicado, então só funciona
    depois de publicar na `main`).
20. Exportar o mapa (modo Editar → Exportar): o arquivo baixa nos dois? Importar de volta funciona?
21. Desempenho: mapa de teste (30×20, 10 tokens) com zoom e arrasto — fica fluido num celular simples? Efeitos
    visuais rodam sem travar? (Anote o modelo do celular.)

## O que anotar se algo falhar
- O número do passo, o aparelho/navegador e o que apareceu na tela.
- Se der, o diário de conexão (Configurações → diagnóstico) e uma captura de tela.

Medições de cálculo (feitas no Node) estão em `tools/desempenho.js`.
