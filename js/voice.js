// Voz para comando (Fase 4, etapa 4.2): transcreve a fala de UMA frase do próprio jogador, neste aparelho.
//
// Usa o reconhecimento de voz do navegador, quando existe (Chrome/Edge). ATENÇÃO de privacidade: nesses navegadores o
// áudio pode ser enviado ao serviço do fabricante para virar texto (sem custo, sem chave). Por isso fica DESLIGADO por
// padrão: só ouve quando o jogador aperta o botão, e o app avisa. Onde não existe (Electron, WebView do Android) o
// jogador digita o comando: o caminho depois é o mesmo (T.Intent). O áudio nunca é gravado nem guardado pelo app.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const Ctor = () => window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let active = null;

  const supported = () => !!Ctor();

  // Ouve uma frase. callbacks: onText(texto), onEnd(motivo?). Devolve { stop } ou null se não houver suporte.
  function listen({ onText, onEnd, lang }) {
    const R = Ctor();
    if (!R) return null;
    stop();
    const rec = new R();
    rec.lang = lang || 'pt-BR';
    rec.interimResults = false;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let heard = false;
    rec.onresult = (e) => {
      const r = e.results && e.results[0] && e.results[0][0];
      if (r && r.transcript) { heard = true; onText(String(r.transcript).slice(0, 200)); }
    };
    rec.onerror = (e) => { if (onEnd) onEnd(e && e.error ? String(e.error) : 'erro'); active = null; };
    rec.onend = () => { if (active === rec) active = null; if (onEnd && !heard) onEnd('sem-fala'); else if (onEnd) onEnd(''); };
    active = rec;
    try { rec.start(); } catch (_) { active = null; return null; }
    return { stop };
  }

  function stop() {
    if (active) { try { active.stop(); } catch (_) { /* já parou */ } active = null; }
  }

  T.Voice = { supported, listen, stop };
})();
