// Manual do app, aberto pelo botão "Como usar" na tela de entrada. O texto está no index.html (#manual-modal).
(function () {
  const $ = (id) => document.getElementById(id);
  const modal = $('manual-modal');
  const open = $('manual-open');
  if (!modal || !open) return;
  let volta = null;
  const mostrar = () => { volta = document.activeElement; modal.hidden = false; $('manual-close').focus(); };
  const fechar = () => { modal.hidden = true; if (volta && volta.focus) volta.focus(); };
  open.addEventListener('click', mostrar);
  $('manual-close').addEventListener('click', fechar);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) { e.stopPropagation(); fechar(); } }, true);
})();
