// Empurrar uma linha para a esquerda mostra a lixeira. O gesto é tratado aqui: a rolagem lateral do navegador falhou no iPhone.
let atual = null; // { linha, x0, y0, base, largura, eixo, x }
let engolirClique = false;

const abrir = (linha, x) => linha.style.setProperty('--x', x + 'px');
const fecharOutras = menos => document.querySelectorAll('.desliza.aberta').forEach(l => { if (l !== menos) { l.classList.remove('aberta'); abrir(l, 0); } });

document.addEventListener('touchstart', e => {
  engolirClique = false;
  const linha = e.target.closest?.('.desliza');
  fecharOutras(linha);
  if (!linha || e.touches.length > 1) { atual = null; return; }
  const lixo = linha.querySelector('.apagar-lado');
  const largura = lixo.offsetWidth + parseFloat(getComputedStyle(lixo).marginLeft);
  const { clientX: x0, clientY: y0 } = e.touches[0];
  atual = { linha, x0, y0, largura, base: linha.classList.contains('aberta') ? -largura : 0, eixo: null };
}, { passive: true });

document.addEventListener('touchmove', e => {
  if (!atual) return;
  const dx = e.touches[0].clientX - atual.x0, dy = e.touches[0].clientY - atual.y0;
  if (!atual.eixo) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    atual.eixo = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    if (atual.eixo === 'x') atual.linha.classList.add('arrastando');
  }
  if (atual.eixo !== 'x') return; // para cima e para baixo a página rola normalmente
  e.preventDefault();
  atual.x = Math.min(0, Math.max(-atual.largura, atual.base + dx));
  abrir(atual.linha, atual.x);
}, { passive: false });

function soltar() {
  if (atual?.eixo === 'x') {
    const { linha, largura, base, x } = atual;
    // Basta andar um terço para abrir (ou fechar)
    const aberta = base ? x < -largura * 2 / 3 : x < -largura / 3;
    linha.classList.remove('arrastando');
    linha.classList.toggle('aberta', aberta);
    abrir(linha, aberta ? -largura : 0);
    engolirClique = true; // arrastar não conta como toque no que está embaixo
  }
  atual = null;
}
document.addEventListener('touchend', soltar);
document.addEventListener('touchcancel', soltar);
document.addEventListener('click', e => {
  if (!engolirClique || !e.target.closest?.('.desliza')) return;
  engolirClique = false;
  e.preventDefault(); e.stopImmediatePropagation();
}, true);

// Voltar: puxar da borda esquerda para a direita faz o mesmo que o botão "Voltar" ou "Fechar".
let borda = null;
document.addEventListener('touchstart', e => {
  const { clientX: x, clientY: y } = e.touches[0];
  borda = x <= 28 && e.touches.length === 1 ? { x, y } : null;
}, { passive: true });
document.addEventListener('touchend', e => {
  if (!borda) return;
  const dx = e.changedTouches[0].clientX - borda.x, dy = e.changedTouches[0].clientY - borda.y;
  borda = null;
  if (dx < 70 || dx < 2 * Math.abs(dy) || document.querySelector('#scanner[open]')) return;
  const pergunta = document.querySelector('dialog.pergunta[open] .botao');
  const aberta = document.querySelector('#folha[open] .fechar .botao, #grafico[open] [data-a="grafico-fechar"]');
  const folha = document.querySelector('#folha[open], #grafico[open]');
  (pergunta || aberta || (folha ? null : document.querySelector('main .topo [data-a="ir"]')))?.click();
});
