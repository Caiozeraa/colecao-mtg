// Caixa para digitar um nome, no lugar da caixinha do navegador. Devolve o texto, ou null se cancelar.
export function perguntar(titulo, valor = '') {
  const d = document.createElement('dialog');
  d.className = 'pergunta';
  d.innerHTML = `<label class="campo-rotulo"><span></span><input class="campo" maxlength="80" autocomplete="off" enterkeyhint="done"></label>
    <div class="linha"><button type="button" class="botao">Cancelar</button><button type="button" class="botao principal">OK</button></div>`;
  d.querySelector('span').textContent = titulo;
  const campo = d.querySelector('input'), [nao, sim] = d.querySelectorAll('.botao');
  campo.value = valor;
  document.body.append(d);
  return new Promise(resolver => {
    let resposta = null;
    const fechar = r => { resposta = r; d.close(); };
    nao.addEventListener('click', () => fechar(null));
    sim.addEventListener('click', () => fechar(campo.value.trim() || null));
    campo.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); sim.click(); } });
    d.addEventListener('close', () => { d.remove(); resolver(resposta); });
    d.showModal();
    campo.focus(); campo.select();
  });
}
