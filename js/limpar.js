// Põe um ✕ em todo campo de busca, para apagar o texto de uma vez (o iPhone não mostra o do navegador).
function equipar(campo) {
  if (campo.parentElement.classList.contains('com-limpar')) return;
  const caixa = document.createElement('div'), x = document.createElement('button');
  caixa.className = 'com-limpar';
  x.type = 'button'; x.className = 'limpar'; x.textContent = '✕'; x.setAttribute('aria-label', 'Apagar a busca');
  campo.replaceWith(caixa);
  caixa.append(campo, x);
  const mostrar = () => { x.hidden = !campo.value; };
  campo.addEventListener('input', mostrar);
  // Sem isto o teclado fecha antes de o toque chegar ao botão
  x.addEventListener('pointerdown', e => e.preventDefault());
  x.addEventListener('click', e => {
    e.preventDefault();
    campo.value = '';
    campo.dispatchEvent(new Event('input', { bubbles: true }));
    campo.focus();
  });
  mostrar();
}
const procurar = () => document.querySelectorAll('input[type="search"]').forEach(equipar);
new MutationObserver(procurar).observe(document.body, { childList: true, subtree: true });
procurar();
