// Scanner (etapa 5): uma carta por vez, edição travada, revisão antes de salvar.
import * as leitor from './leitor.js';
import { lerRodape, decidir, precoDe, resumo, semAcento, juntar, hoje } from './modelo.js';

const LIXEIRA = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';

// Onde ficam o número e o nome dentro da carta (fração da largura e da altura)
const RODAPE = { x: 0.03, y: 0.895, l: 0.52, a: 0.095 };
const TITULO = { x: 0.06, y: 0.04, l: 0.74, a: 0.07 };

export function criarScanner(app) {
  const { S, db, salvar, salvarMeta, botao, chip, seletor, entrada, esc, dinheiro, arte, avisar, redesenhar, edicaoNum, FIN, nomeFin, COND, IDIOMA, locaisDo, localPadrao, mov, carregarEdicao, listaDeEdicoes } = app;
  const tela = document.querySelector('#scanner');
  const $ = s => tela.querySelector(s);
  let sessao = { itens: [] }, etapa = 'inicio', cartas = [], edicoes = [], stream = null, rodada = 0;
  let anterior = '', aceita = '', escolhendo = null, status = '', filtro = '';

  const travadas = () => S.ajustes.travadas || [];
  const total = () => sessao.itens.reduce((a, i) => a + i.q, 0);
  const valor = () => resumo(sessao.itens.map(i => ({ ...i, id: i.carta })), S.cartas).usd;
  const guardar = () => db.gravar({ meta: { sessao } });
  const finDe = c => (c.fin.includes(sessao.fin) ? sessao.fin : c.fin[0]);

  const rotuloFin = () => `Próximas: ${FIN[sessao.fin] || sessao.fin}`;

  async function abrir() {
    sessao = { itens: [], fin: S.ajustes.fin, cond: S.ajustes.cond, idioma: S.ajustes.idioma, local: S.ajustes.local, ...await db.meta('sessao') };
    etapa = 'inicio'; filtro = ''; escolhendo = null;
    tela.showModal();
    desenhar();
    listaDeEdicoes().then(l => { edicoes = l; if (etapa === 'inicio') atualizarEdicoes(); }).catch(() => {});
  }

  function fechar() { parar(); tela.close(); redesenhar(); }
  tela.addEventListener('cancel', e => { e.preventDefault(); fechar(); });

  /* ---------- telas ---------- */
  const topo = (titulo, direita = '') => `<div class="topo">${botao('sc-fechar', '‹ Sair')}<div class="linha">${direita}</div></div><h1 id="scanner-titulo">${titulo}</h1>`;

  function desenhar() {
    if (etapa === 'camera') return desenharCamera();
    tela.innerHTML = `<div class="sc-pagina">${etapa === 'revisao' ? revisao() : inicio()}</div>`;
    if (etapa === 'inicio') atualizarEdicoes();
  }

  function inicio() {
    const nomes = Object.fromEntries(edicoes.map(e => [e.s, e.n]));
    return `${topo('Scanner')}
      <p class="fraco">Escolha a coleção das cartas que vai ler. O app procura o número do rodapé só nas coleções escolhidas.</p>
      ${travadas().length ? `<ul class="lista">${travadas().map(c => `<li class="par"><div class="item"><div><div>${esc(nomes[c] || c.toUpperCase())}</div><div class="fraco num">${esc(c.toUpperCase())}</div></div></div>${botao('sc-tirar', 'Tirar', `data-id="${esc(c)}"`)}</li>`).join('')}</ul>` : '<p>Nenhuma coleção escolhida.</p>'}
      <p>${botao('sc-comecar', 'Abrir a câmera', travadas().length ? '' : 'disabled', 'principal')}
      ${total() ? botao('sc-revisar', `Revisar a sessão (${total()})`) : ''}</p>
      ${entrada('sc-edicao', 'Adicionar coleção (nome ou código)', filtro, 'type="search" autocomplete="off"')}<div id="sc-edicoes"></div>`;
  }

  function atualizarEdicoes() {
    const alvo = $('#sc-edicoes');
    if (!alvo) return;
    const q = semAcento(filtro.trim());
    if (!edicoes.length) return void (alvo.innerHTML = '<p class="fraco">Carregando a lista de coleções… (precisa de internet na primeira vez)</p>');
    const achadas = q.length < 2 ? [] : edicoes.filter(e => !travadas().includes(e.s) && semAcento(e.n + ' ' + e.s).includes(q))
      .sort((a, b) => (b.s === q) - (a.s === q)).slice(0, 8);
    alvo.innerHTML = `<ul class="lista">${achadas.map(e => `<li><button type="button" class="item" data-a="sc-travar" data-id="${esc(e.s)}"><div><div>${esc(e.n)}</div><div class="fraco num">${e.s.toUpperCase()} · ${e.total} cartas</div></div></button></li>`).join('')}</ul>`;
  }

  function desenharCamera() {
    tela.innerHTML = `<div class="sc-camera">
      <video playsinline muted autoplay></video>
      <div class="sc-guia" aria-hidden="true"><span></span></div>
      <div class="sc-alto">${botao('sc-sair-camera', '‹ Voltar')}<span class="num" id="sc-conta"></span>${botao('sc-luz', 'Luz', 'hidden')}</div>
      <div class="sc-baixo">
        <p id="sc-status" role="status" aria-live="polite"></p>
        <div id="sc-ultima"></div>
        <div class="fila">${chip('sc-fin', rotuloFin(), false)}${chip('sc-nome', 'Escolher pelo nome', false)}</div>
        <p>${botao('sc-revisar', 'Revisar e salvar', '', 'principal')}</p>
      </div>
      <div id="sc-escolha" hidden></div></div>`;
    painel();
  }

  function painel() {
    if (etapa !== 'camera' || !$('#sc-conta')) return;
    $('#sc-conta').textContent = `${total()} ${total() === 1 ? 'carta' : 'cartas'} · ${dinheiro(valor())}`;
    $('#sc-status').textContent = status;
    const i = sessao.itens.find(x => x.chave === sessao.ultima), c = i && S.cartas[i.carta];
    $('#sc-ultima').innerHTML = c ? `<div class="sc-lida">${arte(c)}<div><div>${esc(c.n)}</div><div class="fraco num">${esc(edicaoNum(c))} · ${nomeFin(c, i.fin)} · ${i.q}× · ${dinheiro(precoDe(c, i.fin))}</div></div>
      </div><div class="sc-acoes">${botao('sc-foil', nomeFin(c, 'foil'), `data-id="${esc(i.chave)}" aria-pressed="${i.fin === 'foil'}" ${c.fin.includes('foil') && c.fin.length > 1 ? '' : 'disabled'}`)}${botao('sc-mais', '+1', `data-id="${esc(i.chave)}" aria-label="Mais uma cópia"`)}${botao('sc-menos', LIXEIRA, `data-id="${esc(i.chave)}" aria-label="Desfazer a leitura"`, 'sc-lixo')}</div>` : '';
  }

  function revisao() {
    const locais = Object.fromEntries(locaisDo('fichario').map(l => [l.id, l.nome]));
    return `${topo('Revisar', botao('sc-voltar', 'Ler mais'))}
      <p class="fraco num">${total()} ${total() === 1 ? 'carta' : 'cartas'} · ${dinheiro(valor())}</p>
      ${Object.keys(locais).length ? seletor('sc-local', 'Guardar em', locais, sessao.local) : ''}
      <ul class="lista">${sessao.itens.map(i => { const c = S.cartas[i.carta], k = `data-id="${esc(i.chave)}"`; return `<li class="sc-item">${arte(c)}<div><div>${esc(c.n)}</div><div class="fraco num">${esc(edicaoNum(c))} · ${dinheiro(precoDe(c, i.fin))}</div>
        <div class="sc-campos">${seletor('sc-f:' + i.chave, 'Acabamento', Object.fromEntries(c.fin.map(f => [f, nomeFin(c, f)])), i.fin)}${seletor('sc-c:' + i.chave, 'Condição', COND, i.cond)}${seletor('sc-i:' + i.chave, 'Idioma', IDIOMA, i.idioma)}</div>
        <div class="linha">${botao('sc-menos', '−', k + ' aria-label="Menos uma"')}<span class="num">${i.q}×</span>${botao('sc-mais', '+', k + ' aria-label="Mais uma"')}</div></div></li>`; }).join('')}</ul>
      ${total() ? `<p>${botao('sc-salvar', `Adicionar ${total()} à coleção`, '', 'principal')} ${botao('sc-descartar', 'Descartar tudo')}</p>` : '<p>Nada lido ainda.</p>'}`;
  }

  /* ---------- sessão ---------- */
  function juntarNaSessao(item) {
    item.chave = [item.carta, item.fin, item.cond, item.idioma].join('|');
    const atual = sessao.itens.find(x => x.chave === item.chave);
    if (atual && atual !== item) atual.q += item.q;
    else if (!atual) sessao.itens.unshift(item);
    sessao.ultima = item.chave;
  }
  async function somar(carta) {
    juntarNaSessao({ carta: carta.id, fin: finDe(carta), cond: sessao.cond, idioma: sessao.idioma, q: 1 });
    status = `Lida: ${carta.n}`;
    painel();
    await guardar();
  }

  function perguntar(opcoes, titulo) {
    escolhendo = opcoes;
    const alvo = $('#sc-escolha');
    alvo.hidden = false;
    alvo.innerHTML = `<div class="sc-pagina"><h2>${titulo}</h2><ul class="lista">${opcoes.map(c => `<li><button type="button" class="item" data-a="sc-escolher" data-id="${c.id}">${arte(c)}<div><div>${esc(c.n)}</div><div class="fraco num">${esc(edicaoNum(c))}</div></div></button></li>`).join('')}</ul><p>${botao('sc-nenhuma', 'Nenhuma destas')}</p></div>`;
  }
  function porNome() {
    escolhendo = [];
    const alvo = $('#sc-escolha');
    alvo.hidden = false;
    alvo.innerHTML = `<div class="sc-pagina"><h2>Escolher pelo nome</h2>${entrada('sc-busca', 'Nome da carta (em inglês)', '', 'type="search" autocomplete="off"')}<div id="sc-achadas"></div><p>${botao('sc-nenhuma', 'Fechar')}</p></div>`;
    $('#sc-busca').focus();
  }
  function fecharEscolha() {
    anterior = ''; escolhendo = null; const a = $('#sc-escolha'); if (a) { a.hidden = true; a.innerHTML = ''; } }

  /* ---------- câmera e leitura ---------- */
  async function comecar() {
    etapa = 'inicio';
    const aviso = t => { const b = $('[data-a="sc-comecar"]'); if (b) b.textContent = t; };
    aviso('Carregando as cartas…');
    try {
      cartas = [];
      for (const codigo of travadas()) cartas.push(...await carregarEdicao(codigo));
    } catch (e) { desenhar(); return avisarAqui('Não deu para carregar a coleção. Confira a internet.'); }
    etapa = 'camera'; status = 'Abrindo a câmera…'; anterior = ''; aceita = '';
    desenhar();
    const minha = ++rodada;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador não libera a câmera neste endereço.');
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (minha !== rodada) return s.getTracks().forEach(t => t.stop());
      stream = s;
      const v = $('video');
      v.srcObject = stream;
      await v.play();
      if (stream.getVideoTracks()[0].getCapabilities?.().torch) $('[data-a="sc-luz"]').hidden = false;
      status = 'Preparando o leitor…'; painel();
      await leitor.preparar();
      status = 'Encaixe a carta no contorno'; painel();
      ciclo(minha);
    } catch (e) {
      console.error(e);
      status = e.name === 'NotAllowedError' ? 'Sem permissão para a câmera. Libere nos ajustes do navegador ou use “Escolher pelo nome”.' : 'Não deu para ler pela câmera: ' + e.message;
      painel();
    }
  }
  function parar() {
    rodada++;
    stream?.getTracks().forEach(t => t.stop());
    stream = null;
  }
  function avisarAqui(texto) {
    const p = document.createElement('p');
    p.className = 'alerta'; p.textContent = texto;
    $('.sc-pagina')?.prepend(p);
  }

  // Recorta uma região da carta que está no contorno
  function recorte(r) {
    const v = $('video'), g = $('.sc-guia')?.getBoundingClientRect(), t = v?.getBoundingClientRect();
    if (!v?.videoWidth || !g?.width) return null;
    const escala = Math.max(t.width / v.videoWidth, t.height / v.videoHeight); // vídeo em "cover"
    const x = (g.left - t.left - (t.width - v.videoWidth * escala) / 2) / escala, y = (g.top - t.top - (t.height - v.videoHeight * escala) / 2) / escala;
    const l = g.width / escala, a = g.height / escala;
    const c = document.createElement('canvas');
    c.width = 900; c.height = Math.round(900 * (a * r.a) / (l * r.l));
    c.getContext('2d').drawImage(v, x + l * r.x, y + a * r.y, l * r.l, a * r.a, 0, 0, c.width, c.height);
    return c;
  }

  async function ciclo(minha) {
    while (minha === rodada && tela.open) {
      try {
        if (!escolhendo && !document.hidden && $('video')?.videoWidth) {
          const rodape = await leitor.ler(recorte(RODAPE), 'numero');
          if (minha !== rodada) return;
          await interpretar(lerRodape(rodape, travadas()), await leitor.ler(recorte(TITULO), 'nome'), minha);
        }
      } catch (e) { if (minha === rodada) console.error(e); }
      await new Promise(r => setTimeout(r, 250));
    }
  }
  // Só aceita depois de duas leituras iguais, e não repete a carta que continua na frente
  async function interpretar(lido, titulo, minha) {
    if (minha !== rodada || escolhendo) return;
    const d = decidir(lido, titulo, cartas);
    if (!d) { anterior = ''; return; }
    const opcoes = d.aceita ? [d.aceita] : d.duvida;
    const chave = opcoes.map(c => c.id).join();
    const confirmada = chave === anterior;
    anterior = chave;
    if (!confirmada || chave === aceita) return;
    aceita = chave;
    if (!d.aceita) return perguntar(opcoes.slice(0, 12), opcoes.length === 1 ? 'É esta carta?' : 'Qual é a carta?');
    await somar(d.aceita);
  }

  /* ---------- ações ---------- */
  async function salvarSessao() {
    const local = S.locais[sessao.local] || await localPadrao();
    const novos = sessao.itens.map(i => {
      const p = precoDe(S.cartas[i.carta], i.fin);
      return { carta: i.carta, fin: i.fin, idioma: i.idioma, cond: i.cond, local: local.id, precoInc: p == null ? null : { v: p, moeda: 'USD' }, pago: null, q: i.q, data: hoje() };
    });
    const n = total();
    sessao = { ...sessao, itens: [], ultima: null };
    S.comecou = true;
    await salvar({ gravarLotes: juntar(S.lotes, novos), movimentos: novos.map(l => mov('entrada', l, l.q)), meta: { sessao, comecou: true } });
    fechar();
    avisar(`${n} ${n === 1 ? 'carta adicionada' : 'cartas adicionadas'} em ${local.nome}`);
  }

  const item = d => sessao.itens.find(x => x.chave === d.id);
  async function mudou() { await guardar(); etapa === 'camera' ? painel() : desenhar(); }

  const acoes = {
    scanner: abrir,
    'sc-fechar': fechar,
    async 'sc-travar'(d) { S.ajustes.travadas = [...travadas(), d.id]; filtro = ''; await salvarMeta('ajustes'); desenhar(); },
    async 'sc-tirar'(d) { S.ajustes.travadas = travadas().filter(c => c !== d.id); await salvarMeta('ajustes'); desenhar(); },
    'sc-comecar': comecar,
    'sc-sair-camera'() { parar(); etapa = 'inicio'; desenhar(); },
    'sc-revisar'() { parar(); etapa = 'revisao'; desenhar(); },
    'sc-voltar': comecar,
    async 'sc-fin'() {
      const ordem = Object.keys(FIN);
      sessao.fin = ordem[(ordem.indexOf(sessao.fin) + 1) % ordem.length];
      $('[data-a="sc-fin"]').textContent = rotuloFin();
      await guardar();
    },
    async 'sc-luz'(d) {
      const t = stream?.getVideoTracks()[0];
      if (!t) return;
      const acesa = !t.getSettings().torch;
      await t.applyConstraints({ advanced: [{ torch: acesa }] });
    },
    'sc-nome': porNome,
    'sc-nenhuma': fecharEscolha,
    async 'sc-escolher'(d) { const c = cartas.find(x => x.id === d.id); fecharEscolha(); if (c) await somar(c); },
    async 'sc-mais'(d) { const i = item(d); if (i) { i.q++; await mudou(); } },
    // Passa só a última cópia lida para foil (ou de volta)
    async 'sc-foil'(d) {
      const i = item(d);
      if (!i) return;
      const fins = S.cartas[i.carta].fin, para = i.fin === 'foil' ? fins.find(f => f !== 'foil') : 'foil';
      if (!fins.includes(para)) return;
      if (i.q > 1) i.q--; else sessao.itens = sessao.itens.filter(x => x !== i);
      juntarNaSessao({ carta: i.carta, fin: para, cond: i.cond, idioma: i.idioma, q: 1 });
      await mudou();
    },
    async 'sc-menos'(d) {
      const i = item(d);
      if (!i) return;
      if (--i.q < 1) { sessao.itens = sessao.itens.filter(x => x !== i); aceita = ''; }
      await mudou();
    },
    'sc-salvar': salvarSessao,
    async 'sc-descartar'() {
      if (!confirm(`Descartar as ${total()} cartas lidas? Nada vai para a coleção.`)) return;
      sessao = { ...sessao, itens: [], ultima: null };
      await mudou();
    },
  };

  tela.addEventListener('input', e => {
    if (e.target.id === 'sc-edicao') { filtro = e.target.value; atualizarEdicoes(); }
    if (e.target.id === 'sc-busca') {
      const q = semAcento(e.target.value.trim());
      const achadas = q.length < 2 ? [] : cartas.filter(c => semAcento(c.n).includes(q)).slice(0, 12);
      $('#sc-achadas').innerHTML = `<ul class="lista">${achadas.map(c => `<li><button type="button" class="item" data-a="sc-escolher" data-id="${c.id}">${arte(c)}<div><div>${esc(c.n)}</div><div class="fraco num">${esc(edicaoNum(c))}</div></div></button></li>`).join('')}</ul>`;
    }
  });
  tela.addEventListener('change', async e => {
    const { id, value } = e.target;
    if (id === 'sc-local') { sessao.local = value; return guardar(); }
    const m = /^sc-([fci]):(.+)$/.exec(id);
    const i = m && sessao.itens.find(x => x.chave === m[2]);
    if (!i) return;
    // Muda a linha e junta com outra igual, se houver
    sessao.itens = sessao.itens.filter(x => x !== i);
    juntarNaSessao({ ...i, [{ f: 'fin', c: 'cond', i: 'idioma' }[m[1]]]: value });
    await mudou();
  });

  return { acoes };
}
