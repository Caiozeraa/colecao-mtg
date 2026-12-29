import { perguntar } from './perguntar.js';
// Produtos selados na lista de desejos: preço em US$ do tcgcsv (arquivo diário) ou digitado.
import { numeroDecimal } from './csv.js';
import { hoje, novoId, semAcento, precoSelado, seladoNoAlvo, anotarPreco, parado, variacao, cabeNaPrioridade, MAX_PRIORIDADE } from './modelo.js';

export function criarSelados(app) {
  const { S, ui, folha, db, salvarMeta, botao, seletor, entrada, esc, dinheiro, dataBR, vazio, cabecalho, mais, avisar, abrirFolha, redesenhar, desenhar, ir, tarefa, api, deslizavel } = app;
  let catalogo = null; // { em, itens: [{ i, n, g, p }], porId }

  const desejados = () => S.selados.filter(s => !s.comprado);
  const um = id => S.selados.find(s => s.id === id);
  const salvar = () => salvarMeta('selados');
  const todos = () => [...S.desejos, ...desejados()];
  const chegaram = () => desejados().filter(seladoNoAlvo);
  const cheia = () => avisar(`A prioridade já tem ${MAX_PRIORIDADE} itens. Passe um para “Um dia”.`);

  const indexar = d => ({ ...d, porId: new Map(d.itens.map(x => [x.i, x])) });
  // Guarda o catálogo no aparelho e só busca de novo depois de 12 horas
  async function carregarCatalogo() {
    let g = await db.meta('catalogoSelados');
    if (navigator.onLine && (!g || Date.now() - g.lidoEm > 12 * 36e5)) {
      try { g = { lidoEm: Date.now(), dados: await api.selados() }; await db.gravar({ meta: { catalogoSelados: g } }); }
      catch (e) { console.warn(e); }
    }
    if (g) catalogo = indexar(g.dados);
    return catalogo;
  }

  async function atualizar() {
    if (!desejados().some(s => s.tp) || !await carregarCatalogo()) return;
    for (const s of desejados()) {
      const x = s.tp && catalogo.porId.get(s.tp);
      if (x) anotarPreco(s, x.p, catalogo.em);
    }
    await salvar();
  }

  const precoHtml = s => {
    const agora = precoSelado(s);
    if (!agora) return '<span class="fraco">sem preço: toque em Detalhes para anotar</span>';
    const v = variacao(s.inicial, agora);
    const sinal = v == null || s.inicial.data === agora.data ? '' : v === 0 ? '<span class="fraco">= igual</span>' : v < 0 ? `<span class="queda">▼ caiu ${-v}%</span>` : `<span class="alta">▲ subiu ${v}%</span>`;
    return `${sinal ? dinheiro(s.inicial.v, s.moeda) + ' → ' : ''}<strong>${dinheiro(agora.v, s.moeda)}</strong> ${sinal}`;
  };

  function item(s) {
    const dados = `data-id="${s.id}"`, agora = precoSelado(s);
    const link = s.link?.startsWith('https://') ? s.link : s.tp ? 'https://www.tcgplayer.com/product/' + s.tp : '';
    return deslizavel(s.id, 'selado-remover', `<div class="desejo">
      <button class="item" data-a="selado-detalhes" ${dados}><div><div>${esc(s.nome)}</div><div class="fraco">Produto selado</div></div></button>
      <div class="num">${precoHtml(s)}</div>
      <div class="fraco num">${seladoNoAlvo(s) ? '<strong class="alvo-ok">★ No alvo</strong> · ' : ''}Alvo: ${s.alvo == null ? 'não definido' : dinheiro(s.alvo, s.moeda)} · desde ${dataBR(s.data)}${agora ? ` · preço de ${dataBR(agora.data)}` : ''}
        ${s.motivo ? '<br>Motivo: ' + esc(s.motivo) : ''}${link ? `<br><a href="${esc(link)}" target="_blank" rel="noopener noreferrer">Ver na loja</a>` : ''}</div>
      ${parado(s) ? `<p class="nota">⏳ Parada há mais de 6 meses. Ainda quer? ${botao('selado-ainda', 'Sim, ainda quero', dados)}</p>` : ''}
      <div class="linha">${botao('selado-comprei', 'Comprei', dados, 'principal')}${botao('selado-detalhes', 'Detalhes', dados)}
        ${botao('selado-nivel', s.nivel === 'prioridade' ? '↓ Um dia' : '↑ Prioridade', dados)}${botao('selado-remover', 'Remover', dados)}</div></div>`);
  }

  const grupo = nivel => desejados().filter(s => s.nivel === nivel).sort((a, b) => seladoNoAlvo(b) - seladoNoAlvo(a) || b.data.localeCompare(a.data)).map(item).join('');

  function comprados() {
    const feitos = S.selados.filter(s => s.comprado);
    if (!feitos.length) return '';
    return `<details><summary>Selados comprados (${feitos.length})</summary><ul class="lista">${feitos.map(s => `<li class="par"><div class="item"><div><div>${esc(s.nome)}</div>
      <div class="fraco num">${dataBR(s.comprado.data)} · ${s.comprado.v == null ? 'valor não anotado' : dinheiro(s.comprado.v, s.comprado.moeda)}</div></div></div>${botao('selado-remover', 'Remover', `data-id="${s.id}"`)}</li>`).join('')}</ul></details>`;
  }

  function resultados() {
    const palavras = semAcento(ui.textoSelado || '').split(/\s+/).filter(Boolean);
    if (!catalogo) return '<p class="fraco">Sem o catálogo de preços agora (precisa de internet na primeira vez). Você ainda pode escrever o nome.</p>';
    if (!palavras.length) return `<p class="fraco">Digite parte do nome, em inglês. Ex.: “star trek bundle”. ${catalogo.itens.length.toLocaleString('pt-BR')} produtos.</p>`;
    const achados = catalogo.itens.filter(x => { const t = semAcento(x.n + ' ' + x.g); return palavras.every(p => t.includes(p)); });
    return `<ul class="lista">${achados.slice(0, ui.limite).map(x => `<li><button class="item" data-a="selado-por" data-id="${x.i}"><div><div>${esc(x.n)}</div><div class="fraco num">${esc(x.g)} · ${dinheiro(x.p)}</div></div></button></li>`).join('')}</ul>${mais(achados.length) || (achados.length ? '' : vazio('Nada encontrado', 'Tente outras palavras ou escreva o nome.'))}`;
  }

  const tela = () => `${cabecalho('Produto selado', 'desejos')}
    <p class="fraco">Preços em US$ do TCGplayer, via tcgcsv.com${catalogo ? ', de ' + dataBR(catalogo.em) : ''}.</p>
    <input class="campo" type="search" id="q-selado" placeholder="Nome do produto" aria-label="Procurar produto selado" autocomplete="off" value="${esc(ui.textoSelado || '')}"><div id="res">${resultados()}</div>
    <p>${botao('selado-escrever', 'Não achei: escrever o nome')}</p>`;

  async function incluir(dados) {
    const repetido = desejados().find(s => dados.tp ? s.tp === dados.tp : s.nome === dados.nome);
    if (repetido) return avisar(repetido.nome + ' já está nos desejos');
    const s = { id: novoId(), nivel: 'dia', alvo: null, motivo: '', link: '', data: hoje(), ...dados };
    S.selados.push(s);
    if (!S.comecou) { S.comecou = true; await salvarMeta('comecou'); }
    await salvar();
    avisar(`${s.nome} nos desejos`);
    return s;
  }

  function detalhes(id) {
    const s = um(id), agora = precoSelado(s), numero = v => v == null ? '' : String(v).replace('.', ',');
    const automatico = s.tp && catalogo?.porId.has(s.tp);
    folha.innerHTML = `<div class="fechar">${botao('fechar', 'Cancelar')}</div><h2 id="folha-titulo">${esc(s.nome)}</h2>
      ${seletor('s-nivel', 'Nível', { dia: 'Um dia', prioridade: 'Prioridade' }, s.nivel)}
      ${s.tp ? '' : seletor('s-moeda', 'Moeda do preço e do alvo', { BRL: 'Real (R$)', USD: 'Dólar (US$)' }, s.moeda)}
      ${automatico ? `<p class="fraco num">Preço automático: ${dinheiro(agora?.v)}</p>` : entrada('s-preco', 'Preço que você viu (opcional)', numero(agora?.v), 'inputmode="decimal"')}
      ${entrada('s-alvo', `Preço-alvo${s.tp ? ' em US$' : ''} (opcional)`, numero(s.alvo), 'inputmode="decimal"')}
      ${entrada('s-link', 'Link da loja (opcional)', s.link, 'type="url" placeholder="https://"')}
      ${entrada('s-motivo', 'Motivo (opcional)', s.motivo)}
      <p class="linha">${botao('selado-salvar', 'Salvar', `data-id="${id}"`, 'principal')}</p>`;
    abrirFolha(); folha.scrollTop = 0;
  }

  const acoes = {
    selado: () => { ui.textoSelado = ''; ui.limite = 60; return tarefa('Baixando os preços dos selados…', async () => { await carregarCatalogo(); ui.tela = 'selados'; }); },
    async 'selado-por'(d) {
      const x = catalogo.porId.get(Number(d.id));
      const s = await incluir({ tp: x.i, nome: x.n, moeda: 'USD' });
      if (!s) return;
      anotarPreco(s, x.p, catalogo.em); await salvar();
    },
    async 'selado-escrever'() {
      const nome = await perguntar('Nome do produto', ui.textoSelado || '');
      if (!nome) return;
      const s = await incluir({ tp: null, nome, moeda: S.ajustes.moeda === 'USD' ? 'USD' : 'BRL' });
      if (s) { ir('desejos'); detalhes(s.id); }
    },
    'selado-detalhes': d => detalhes(d.id),
    async 'selado-salvar'(d) {
      const s = um(d.id), nivel = document.querySelector('#s-nivel').value, campo = id => document.querySelector(id);
      if (nivel === 'prioridade' && !cabeNaPrioridade(todos(), s)) return cheia();
      const link = campo('#s-link').value.trim();
      if (link && !link.startsWith('https://')) return avisar('O link precisa começar com https://');
      const moeda = campo('#s-moeda')?.value || s.moeda;
      // Trocar a moeda zera o histórico: não convertemos valores
      if (moeda !== s.moeda) { delete s.inicial; delete s.ultimo; s.moeda = moeda; }
      const preco = campo('#s-preco') ? numeroDecimal(campo('#s-preco').value) : null;
      if (preco != null && preco !== s.ultimo?.v) anotarPreco(s, preco, hoje());
      Object.assign(s, { nivel, link, alvo: numeroDecimal(campo('#s-alvo').value), motivo: campo('#s-motivo').value.trim(), confirmado: hoje() });
      await salvar(); folha.close(); redesenhar(); avisar('Salvo');
    },
    async 'selado-nivel'(d) {
      const s = um(d.id);
      if (s.nivel === 'dia' && !cabeNaPrioridade(todos(), s)) return cheia();
      s.nivel = s.nivel === 'dia' ? 'prioridade' : 'dia'; await salvar(); redesenhar();
    },
    async 'selado-ainda'(d) { um(d.id).confirmado = hoje(); await salvar(); redesenhar(); },
    async 'selado-remover'(d) {
      const s = um(d.id);
      if (!confirm(`Remover ${s.nome}?`)) return;
      S.selados = S.selados.filter(x => x !== s); await salvar(); redesenhar();
    },
    'selado-comprei'(d) {
      const s = um(d.id);
      folha.innerHTML = `<div class="fechar">${botao('fechar', 'Cancelar')}</div><h2 id="folha-titulo">Comprei ${esc(s.nome)}</h2>
        ${entrada('s-pago', 'Valor pago (vazio = não sei; 0 = ganhei)', '', 'inputmode="decimal"')}
        ${seletor('s-pago-moeda', 'Moeda', { BRL: 'Real (R$)', USD: 'Dólar (US$)' }, S.ajustes.moeda)}
        <p class="linha">${botao('selado-confirmar', 'Só registrar a compra', `data-id="${s.id}"`, 'principal')}${botao('selado-confirmar', 'Registrar e adicionar as cartas', `data-id="${s.id}" data-cartas="1"`)}</p>
        <p class="fraco">“Adicionar as cartas” vale para precon e outros produtos de lista fixa.</p>`;
      abrirFolha(); folha.scrollTop = 0;
    },
    async 'selado-confirmar'(d) {
      const s = um(d.id);
      s.comprado = { v: numeroDecimal(document.querySelector('#s-pago').value), moeda: document.querySelector('#s-pago-moeda').value, data: hoje() };
      await salvar(); folha.close();
      if (!d.cartas) { redesenhar(); return avisar('Compra registrada'); }
      // Abre os produtos prontos já procurando pelo nome (no caso de deck, só o nome do deck)
      const nome = s.nome.replace(/\s*\(.*\)$/, ''), deck = nome.match(/Deck - (.+)$/);
      ui.tipoProduto = ''; ui.textoProduto = deck ? deck[1] : nome.replace(' - ', ' '); ir('produtos');
    },
  };

  return { acoes, tela, resultados, grupo, comprados, chegaram, atualizar, desejados };
}
