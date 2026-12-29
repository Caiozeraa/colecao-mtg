import * as db from './banco.js';
import * as api from './fontes.js';
import { criarScanner } from './scanner.js';
import { criarSelados } from './selados.js';
import './deslizar.js';
import './limpar.js';
import { perguntar } from './perguntar.js';
import { lerCsv, mapear, formato, interpretar, numeroDecimal, exportarManaBox, exportarMoxfield, CAMPOS } from './csv.js';
import { novoId, hoje, juntar, editarLote, precoDe, resumo, filtrar, agrupar, ordenar, progresso, semAcento, lembrarBackup, TIPOS, precoDesejo, fotografar, precoNaInclusao, noAlvo, parado, cabeNaPrioridade, desejoRepetido, variacao, MAX_PRIORIDADE, nomesNaPrioridade, notasDe, notaDe, precoAntigo, somaReais, valeFechado, basico, FORMATOS, SECOES, grupoTipo, lerListaDeck, curva, conferirDeck, separarParaDeck, avisosDeck, terreno, faixaDeCusto, custoMana, agruparDeck, GRUPOS_DECK, ORDENS_DECK, semDestaque, temDestaque, destaca, validarBackup, PERIODOS, diasAntes, referencia, mudancas } from './modelo.js';

const $ = s => document.querySelector(s);
const tela = $('#tela'), folha = $('#folha');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dinheiro = (v, moeda = 'USD') => v == null ? 'sem preço' : (moeda === 'USD' ? 'US$ ' : moeda === 'BRL' ? 'R$ ' : moeda + ' ') + v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBR = iso => iso ? iso.slice(0, 10).split('-').reverse().join('/') : '';
const copias = n => n === 1 ? '1 cópia' : n.toLocaleString('pt-BR') + ' cópias';

const FIN = { nonfoil: 'Normal', foil: 'Foil', etched: 'Etched' };
const nomeFin = (c, f) => (f === 'foil' && c?.surge ? 'Surge Foil' : FIN[f] || f);
const COND = { mint: 'Mint', near_mint: 'Near Mint', excellent: 'Excellent', good: 'Good', light_played: 'Light Played', played: 'Played', poor: 'Poor', damaged: 'Danificada' };
const IDIOMA = { en: 'Inglês', pt: 'Português', es: 'Espanhol', fr: 'Francês', de: 'Alemão', it: 'Italiano', ja: 'Japonês', ko: 'Coreano', ru: 'Russo', zhs: 'Chinês simpl.', zht: 'Chinês trad.', ph: 'Phyrexiano' };
const RARIDADE = { common: 'Comum', uncommon: 'Incomum', rare: 'Rara', mythic: 'Mítica', special: 'Especial', bonus: 'Bônus' };
const CORES = [['W', 'Branco', '#EFE9CF'], ['U', 'Azul', '#5C9BD1'], ['B', 'Preto', '#3B3640'], ['R', 'Vermelho', '#C9604A'], ['G', 'Verde', '#5E9B6B'], ['I', 'Incolor', '#C9C6C0']];
const ORDENS = { valor: 'Maior valor', nome: 'Nome', numero: 'Edição e número' };

/* ---------- estado ---------- */
const S = { lotes: [], cartas: {}, locais: {}, estrelas: new Set(), ajustes: { fin: 'nonfoil', cond: 'near_mint', idioma: 'en', local: '', moeda: 'BRL', vista: { estilo: 'lista', grupo: 'tipo', ordem: 'custo' } }, adicoes: [], liga: {}, desejos: [], selados: [], ultimoBackup: null, precosDe: null, comecou: false, historico: [] };
const semFiltro = () => ({ texto: '', foil: false, estrela: false, cor: '', raridade: '', tipo: '', edicao: '' });
const ui = { periodo: 'ultima', abertas: new Set(), grafico: 'tudo', tela: 'inicio', arg: null, vista: 'fichario', f: semFiltro(), ordem: 'valor', limite: 60, texto: '', posse: 'todas', tipoProduto: 'Commander Deck', carregando: null, erro: null, curva: null, destaque: semDestaque() };
let importacao = null, revisao = null;
const cache = { offline: {} }; // offline: edições baixadas, com o dia dos preços

async function carregar() {
  await db.abrir();
  S.lotes = await db.tudo('lotes');
  S.cartas = Object.fromEntries((await db.tudo('cartas')).map(c => [c.id, c]));
  for (const k of ['locais', 'ajustes', 'adicoes', 'liga', 'desejos', 'selados', 'ultimoBackup', 'precosDe', 'comecou']) {
    const v = await db.meta(k);
    if (v !== undefined) S[k] = k === 'ajustes' ? { ...S.ajustes, ...v } : v;
  }
  S.estrelas = new Set(await db.meta('estrelas') || []);
  for (const m of await db.tudo('meta')) if (m.k.startsWith('offline:')) cache.offline[m.k.slice(8)] = m.v;
  S.historico = (await db.tudo('meta')).filter(m => m.k.startsWith('precos:')).map(m => ({ data: m.k.slice(7), ...m.v })).sort((a, b) => a.data.localeCompare(b.data));
}

/* ---------- gravação ---------- */
async function salvar({ gravarLotes = [], apagar = [], cartas = [], movimentos = [], meta = {} }) {
  await db.gravar({ lotes: gravarLotes, apagar, cartas, movimentos: movimentos.map(m => ({ ...m, quando: new Date().toISOString() })), meta });
  const mudou = new Set([...apagar, ...gravarLotes.map(l => l.id)]);
  S.lotes = [...S.lotes.filter(l => !mudou.has(l.id)), ...gravarLotes];
  for (const c of cartas) S.cartas[c.id] = c;
}
const salvarMeta = k => db.gravar({ meta: { [k]: k === 'estrelas' ? [...S.estrelas] : S[k] } });
const mov = (tipo, l, q) => ({ tipo, carta: l.carta, fin: l.fin, q, local: l.local, valor: l.pago || l.precoInc || null });

const locaisDo = tipo => Object.values(S.locais).filter(l => l.tipo === tipo).sort((a, b) => a.nome.localeCompare(b.nome));
async function criarLocal(nome, tipo) {
  const local = { id: novoId(), nome, tipo, ...(tipo === 'lista' ? { itens: {} } : {}) };
  S.locais[local.id] = local;
  await salvarMeta('locais');
  return local;
}
async function localPadrao() {
  return S.locais[S.ajustes.local] || locaisDo('fichario')[0] || criarLocal('Meu fichário', 'fichario');
}
function avisar(msg) {
  const a = $('#aviso'); a.textContent = msg;
  clearTimeout(avisar.t); avisar.t = setTimeout(() => (a.textContent = ''), 3500);
}

async function adicionar(carta, fin) {
  fin = fin || (carta.fin.includes(S.ajustes.fin) ? S.ajustes.fin : carta.fin[0]);
  const local = await localPadrao();
  const p = precoDe(carta, fin);
  const novo = { carta: carta.id, fin, idioma: S.ajustes.idioma, cond: S.ajustes.cond, local: local.id, precoInc: p == null ? null : { v: p, moeda: 'USD' }, pago: null, q: 1, data: hoje() };
  S.cartas[carta.id] = carta;
  await salvar({ gravarLotes: juntar(S.lotes, [novo]), cartas: [carta], movimentos: [mov('entrada', novo, 1)] });
  avisar(`${carta.n} (${nomeFin(carta, fin)}) em ${local.nome}`);
}
async function retirar(loteId) {
  const l = S.lotes.find(x => x.id === loteId);
  await salvar(l.q > 1 ? { gravarLotes: [{ ...l, q: l.q - 1 }], movimentos: [mov('saida', l, 1)] } : { apagar: [l.id], movimentos: [mov('saida', l, 1)] });
}

/* ---------- peças ---------- */
const arte = (c, extra = '', tam = 'sm') => `<div class="arte ${extra}"><span class="nome-reserva">${esc(c.n)}</span>${c[tam] ? `<img src="${esc(c[tam])}" alt="${esc(c.n)}" loading="lazy">` : ''}</div>`;
const vazio = (titulo, texto, botoes = '') => `<div class="vazio"><h2>${titulo}</h2><p>${texto}</p><div class="linha centro">${botoes}</div></div>`;
const botao = (a, rotulo, dados = '', classe = '') => `<button type="button" class="botao ${classe}" data-a="${a}" ${dados}>${rotulo}</button>`;
const chip = (a, rotulo, ativo, dados = '') => `<button type="button" class="chip" data-a="${a}" aria-pressed="${!!ativo}" ${dados}>${rotulo}</button>`;
const opcoes = (obj, atual) => Object.entries(obj).map(([k, v]) => `<option value="${esc(k)}" ${k === atual ? 'selected' : ''}>${esc(v)}</option>`).join('');
const seletor = (id, rotulo, obj, atual) => `<label class="campo-rotulo">${rotulo}<select class="campo" id="${id}">${opcoes(obj, atual)}</select></label>`;
const entrada = (id, rotulo, valor = '', extra = '') => `<label class="campo-rotulo">${rotulo}<input class="campo" id="${id}" value="${esc(valor)}" ${extra}></label>`;
const cabecalho = (titulo, voltar, direita = '') => `<div class="topo">${voltar ? botao('ir', '‹ Voltar', `data-tela="${voltar}"`) : '<span></span>'}<div class="linha">${direita}</div></div><h1>${esc(titulo)}</h1>`;
const mais = total => total > ui.limite ? `<p class="linha centro">${botao('mais', `Mostrar mais (${(total - ui.limite).toLocaleString('pt-BR')})`)}</p>` : '';
const mapaEdicoes = () => Object.fromEntries(S.lotes.map(l => [S.cartas[l.carta].s, S.cartas[l.carta].sn]).sort((a, b) => a[1].localeCompare(b[1])));

/* ---------- telas ---------- */
// Nome fixo: salvando na mesma pasta, dá para substituir o backup anterior
const ARQUIVO_BACKUP = 'colecao-backup.json';
function backupHtml() {
  return `<h2>Backup completo</h2>
    <p class="fraco">${S.ultimoBackup ? 'Último backup: ' + dataBR(S.ultimoBackup) : 'Nenhum backup feito.'}</p>
    <p class="fraco">O backup é o arquivo ${ARQUIVO_BACKUP}. No iPhone, escolha “Salvar em Arquivos” e lembre a pasta. Para atualizar, salve na mesma pasta e escolha substituir.</p>
    <div class="pilha">${botao('backup', S.ultimoBackup ? 'Atualizar backup' : 'Salvar backup', '', 'principal')}${botao('restaurar', 'Restaurar backup')}</div>`;
}
function aviso_backup() {
  return lembrarBackup(S.lotes.length + S.desejos.length + S.selados.length + locaisDo('deck').length > 0, S.ultimoBackup) ? `<div class="alerta">${S.ultimoBackup ? 'Seu último backup tem mais de 30 dias.' : 'Você ainda não fez backup.'} ${botao('backup', 'Fazer backup')}</div>` : '';
}

// Ganho e perda sempre com seta, palavra e sinal, nunca só cor
function delta(v) {
  if (!v) return '<span class="fraco">= sem mudança</span>';
  return `<span class="${v > 0 ? 'alta' : 'queda'}">${v > 0 ? '▲ +' : '▼ −'}${dinheiro(Math.abs(v))}</span>`;
}
const NOME_PERIODO = { ultima: 'Última vez', 7: '7 dias', 30: '30 dias', 90: '90 dias' };
const linhaCarta = (i, direita) => {
  const c = S.cartas[i.carta];
  return `<li><button class="item" data-a="carta" data-id="${c.id}">${arte(c)}<div><div>${esc(c.n)}</div><div class="fraco num">${esc(edicaoNum(c))}${i.fin === 'nonfoil' ? '' : ' · ' + nomeFin(c, i.fin)} · ${i.q}×</div>${reais(c, i.fin)}</div><div class="fim num">${direita}</div></button></li>`;
};
const gaveta = (k, titulo, corpo) => `<details class="gaveta" data-gaveta="${k}" ${ui.abertas.has(k) ? 'open' : ''}><summary>${titulo}</summary>${corpo}</details>`;

function maisValiosas() {
  const m = new Map();
  for (const l of S.lotes) {
    const preco = precoDe(S.cartas[l.carta], l.fin);
    if (preco == null) continue;
    const k = l.carta + '|' + l.fin, i = m.get(k) || { carta: l.carta, fin: l.fin, preco, q: 0 };
    i.q += l.q; m.set(k, i);
  }
  return gaveta('valiosas', 'Cartas mais valiosas', `<ul class="lista">${[...m.values()].sort((a, b) => b.preco - a.preco).slice(0, 10).map(i => linhaCarta(i, dinheiro(i.preco))).join('')}</ul>
    <p>${botao('ir', 'Ver toda a coleção', 'data-tela="fichario" data-arg="*"')}</p>`);
}

function mudouHtml() {
  const base = referencia(S.historico, PERIODOS[ui.periodo]);
  if (!base) return `<div class="quadro"><strong>Ainda não há o que comparar</strong><p class="fraco">O app guarda os preços a cada dia em que é aberto. A partir de amanhã você vê aqui o que mudou.</p></div>${maisValiosas()}`;
  const m = mudancas(S.lotes, S.cartas, base);
  const curto = PERIODOS[ui.periodo] && base.data > diasAntes(hoje(), PERIODOS[ui.periodo]);
  const movimento = (lista, titulo, seta) => `<h3>${seta} ${titulo}</h3>${lista.length ? `<ul class="lista">${lista.slice(0, 5).map(i => linhaCarta(i, `${delta(i.dif)}<div class="fraco">${dinheiro(i.antes)} → ${dinheiro(i.agora)}</div>`)).join('')}</ul>` : '<p class="fraco">Nenhuma no período.</p>'}`;
  return `<div class="fila">${['ultima', '7', '30', '90'].map(k => chip('periodo', NOME_PERIODO[k], ui.periodo === k, `data-k="${k}"`)).join('')}</div>
    <div class="quadro num">
      <div class="grande">${delta(m.total)}${m.total && m.pct != null ? ` <span class="fraco">(${Math.abs(m.pct).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%)</span>` : ''}</div>
      <p class="fraco">desde ${dataBR(base.data)}${curto ? ' (é o registro mais antigo)' : ''}</p>
      <dl class="partes"><dt>Mudança de preço</dt><dd>${delta(m.precos)}</dd><dt>Cartas adicionadas, removidas ou corrigidas</dt><dd>${delta(m.cartas)}</dd></dl>
    </div>
    ${gaveta('movimentos', 'Maiores altas e quedas', movimento(m.altas, 'Altas', '▲') + movimento(m.quedas, 'Quedas', '▼'))}
    ${maisValiosas()}`;
}

/* ---------- gráfico em tela cheia ---------- */
const graf = $('#grafico');
const PERIODOS_GRAFICO = { 7: '7 dias', 30: '30 dias', 90: '90 dias', tudo: 'Tudo' };
function pontos() {
  const dia = hoje();
  const todos = [...S.historico.filter(h => h.data < dia).map(h => ({ data: h.data, v: h.total })), { data: dia, v: resumo(S.lotes, S.cartas).usd }];
  return ui.grafico === 'tudo' ? todos : todos.filter(p => p.data >= diasAntes(dia, +ui.grafico));
}
function desenharGrafico() {
  const p = pontos();
  graf.innerHTML = `<div class="topo"><h2 id="grafico-titulo">Valor da coleção</h2>${botao('grafico-fechar', 'Fechar')}</div>
    <div class="fila">${Object.entries(PERIODOS_GRAFICO).map(([k, n]) => chip('grafico-periodo', n, ui.grafico === k, `data-k="${k}"`)).join('')}</div>
    <div class="leitura num" aria-live="polite"></div>
    <div class="area"></div>
    <p class="fraco">Em dólar. O valor também muda quando você adiciona ou remove cartas.</p>
    ${gaveta('tabela', 'Ver em tabela', `<table class="valores num"><thead><tr><th scope="col">Dia</th><th scope="col">Valor</th></tr></thead><tbody>${[...p].reverse().map(x => `<tr><td>${dataBR(x.data)}</td><td>${dinheiro(x.v)}</td></tr>`).join('')}</tbody></table>`)}`;
  const area = graf.querySelector('.area'), leitura = graf.querySelector('.leitura');
  const mostrar = x => (leitura.innerHTML = `<strong>${dinheiro(x.v)}</strong> <span class="fraco">${dataBR(x.data)}${x.data === hoje() ? ' (hoje)' : ''}</span>`);
  mostrar(p[p.length - 1]);
  if (p.length < 2) { area.innerHTML = '<p class="centro fraco">O gráfico aparece a partir do segundo dia de uso.</p>'; return; }

  const L = area.clientWidth, A = area.clientHeight, E = 76, D = 8, C = 20, B = 24;
  const t = p.map(x => Date.parse(x.data)), vs = p.map(x => x.v);
  let min = Math.min(...vs), max = Math.max(...vs);
  const folga = (max - min) * .1 || max * .05 || 1;
  min = Math.max(0, min - folga); max += folga;
  const X = i => E + (t[i] - t[0]) / (t[t.length - 1] - t[0]) * (L - E - D);
  const Y = v => C + (max - v) / (max - min) * (A - C - B);
  const linha = p.map((x, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(x.v).toFixed(1)}`).join(' ');
  const grade = [max - (max - min) * .05, (max + min) / 2, min + (max - min) * .05]
    .map(v => `<line class="grade-linha" x1="0" x2="${L}" y1="${Y(v)}" y2="${Y(v)}"/><text x="0" y="${Y(v) - 4}">${dinheiro(v)}</text>`).join('');
  const ultimo = p.length - 1;
  area.innerHTML = `<svg width="${L}" height="${A}" viewBox="0 0 ${L} ${A}" role="img" tabindex="0" aria-label="De ${dinheiro(p[0].v)} em ${dataBR(p[0].data)} a ${dinheiro(p[ultimo].v)} hoje. Use as setas para ver cada dia.">
    ${grade}<path class="serie" d="${linha}"/>
    <text x="${E}" y="${A - 6}">${dataBR(p[0].data)}</text><text x="${L - D}" y="${A - 6}" text-anchor="end">${dataBR(p[ultimo].data)}</text>
    <line class="cursor" y1="${C}" y2="${A - B}" x1="${X(ultimo)}" x2="${X(ultimo)}"/><circle class="ponto" r="5" cx="${X(ultimo)}" cy="${Y(p[ultimo].v)}"/></svg>`;
  const svg = area.querySelector('svg'), cursor = svg.querySelector('.cursor'), ponto = svg.querySelector('.ponto');
  let atual = ultimo;
  const marcar = i => {
    atual = i;
    cursor.setAttribute('x1', X(i)); cursor.setAttribute('x2', X(i));
    ponto.setAttribute('cx', X(i)); ponto.setAttribute('cy', Y(p[i].v));
    mostrar(p[i]);
  };
  const apontar = e => {
    const x = e.clientX - svg.getBoundingClientRect().left;
    marcar(p.reduce((melhor, _, i) => (Math.abs(X(i) - x) < Math.abs(X(melhor) - x) ? i : melhor), 0));
  };
  svg.addEventListener('pointerdown', apontar);
  svg.addEventListener('mousedown', e => e.preventDefault()); // tocar não desenha a moldura de foco
  svg.addEventListener('pointermove', apontar);
  svg.addEventListener('keydown', e => {
    const passo = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (passo) { e.preventDefault(); marcar(Math.min(ultimo, Math.max(0, atual + passo))); }
  });
}
addEventListener('resize', () => { if (graf.open) desenharGrafico(); });

const TELAS = {
  precos() {
    const local = S.locais[ui.arg], todos = paraPreencher(ui.arg);
    // A ordem e o que aparece ficam parados enquanto se digita
    if (ui.filaDe !== ui.arg + ui.precosTodas) { ui.filaDe = ui.arg + ui.precosTodas; ui.fila = new Set(todos.filter(x => ui.precosTodas || faltaPreco(x)).map(x => x.c.id + '|' + x.fin)); }
    const vistas = todos.filter(x => ui.fila.has(x.c.id + '|' + x.fin));
    const voltar = local?.tipo === 'deck' ? `data-tela="deck" data-arg="${local.id}"` : local ? `data-tela="fichario" data-arg="${local.id}"` : 'data-tela="colecao"';
    return `<div class="topo">${botao('ir', '‹ Voltar', voltar)}</div><h1>Preços em R$</h1>
      <p class="fraco">${esc(local?.nome || 'Toda a coleção')} · das mais caras em dólar para as mais baratas. Salva ao sair do campo. Terrenos básicos ficam de fora.</p>
      <p class="num" id="contagem">${contagemPrecos(todos)}</p>
      <div class="fila">${chip('precos-ver', 'Faltando', !ui.precosTodas, 'data-v=""')}${chip('precos-ver', 'Todas', ui.precosTodas, 'data-v="1"')}</div>
      <ul class="lista">${vistas.slice(0, ui.limite).map(x => {
        const n = notaDe(S.liga, x.c, x.fin);
        return `<li class="preencher">${arte(x.c)}<div class="quem"><div>${esc(x.c.n)}</div><div class="fraco num">${esc(edicaoNum(x.c))}${x.fin === 'nonfoil' ? '' : ' · ' + nomeFin(x.c, x.fin)} · ${x.q}× · ${dinheiro(x.usd).replace(' ', '\u00a0')}</div>
          <a href="${esc(linkLiga(x.c))}" target="_blank" rel="noopener">Ver na LigaMagic ↗</a></div>
          <div class="valor"><input class="campo num" data-preco="${x.c.id}" data-fin="${x.fin}" inputmode="decimal" placeholder="R$" aria-label="Preço de ${esc(x.c.n)} em reais" value="${n ? n.v.toFixed(2).replace('.', ',') : ''}">
          ${n && precoAntigo(n) ? botao('preco-igual', 'Continua igual', `data-id="${x.c.id}" data-fin="${x.fin}"`) : ''}</div></li>`;
      }).join('')}</ul>${mais(vistas.length) || (vistas.length ? '' : '<p class="fraco">Nada faltando aqui.</p>')}`;
  },

  primeiro: () => `<h1>Sua coleção</h1>
    <p class="fraco">Os dados ficam só neste aparelho.</p>
    <div class="pilha">${botao('arquivo', 'Importar CSV (ManaBox ou Moxfield)', '', 'principal')}${botao('restaurar', 'Restaurar um backup')}${botao('comecar', 'Começar vazio')}</div>`,

  inicio() {
    if (!S.comecou && !S.lotes.length) return TELAS.primeiro();
    const topo = `${cabecalho('Início', '', botao('ir', 'Backup', 'data-tela="dados"') + botao('ir', 'Ajustes', 'data-tela="ajustes"'))}${avisoAlvo(true)}${aviso_backup()}`;
    if (!S.lotes.length) return topo + vazio('Nenhuma carta ainda', 'O valor e o que mudou aparecem aqui depois que você adicionar cartas.', botao('ir', 'Importar', 'data-tela="dados"', 'principal') + botao('ir', 'Buscar carta', 'data-tela="busca"'));
    const r = resumo(S.lotes, S.cartas);
    return `${topo}
      <p class="fraco">Valor da coleção</p>
      <div class="total num">${dinheiro(r.usd)}</div>
      <p class="fraco">${copias(r.n)}${S.precosDe ? ' · preços de ' + dataBR(S.precosDe) : ''}${r.semPreco ? ` · ${r.semPreco} sem preço` : ''}</p>
      ${resumoReais(S.lotes, '*')}
      ${mudouHtml()}
      <p>${botao('grafico', 'Ver gráfico em tela cheia', '', 'principal')}</p>`;
  },

  colecao() {
    if (!S.comecou && !S.lotes.length) return TELAS.primeiro();
    const r = resumo(S.lotes, S.cartas);
    const bloco = (id, nome, lotes) => {
      const x = resumo(lotes, S.cartas);
      const botaoBloco = `<button class="bloco" data-a="ir" data-tela="fichario" data-arg="${id}"><span><strong>${esc(nome)}</strong><span class="fraco num">${copias(x.n)} · ${dinheiro(x.usd)}</span></span></button>`;
      return id === '*' ? botaoBloco : deslizavel(id, 'apagar-local', botaoBloco);
    };
    const listas = locaisDo('lista');
    return `${cabecalho('Coleção', '', botao('ir', 'Backup', 'data-tela="dados"') + botao('ir', 'Ajustes', 'data-tela="ajustes"'))}
      <div class="total num">${dinheiro(r.usd)}</div>
      <p class="fraco">${copias(r.n)}${S.precosDe ? ' · preços de ' + dataBR(S.precosDe) : ''}${r.semPreco ? ` · ${r.semPreco} sem preço` : ''}</p>
      ${S.lotes.length ? resumoReais(S.lotes, '*') : ''}
      <div class="fila">${chip('vista', 'Fichários', ui.vista === 'fichario', 'data-v="fichario"')}${chip('vista', 'Listas', ui.vista === 'lista', 'data-v="lista"')}${chip('vista', 'Precons', ui.vista === 'precon', 'data-v="precon"')}</div>
      ${ui.vista === 'precon' ? meusPrecons() : ui.vista === 'fichario' ? `<div class="pilha">
          ${S.lotes.length ? bloco('*', 'Toda a coleção', S.lotes) : ''}
          ${locaisDo('fichario').map(l => bloco(l.id, l.nome, S.lotes.filter(x => x.local === l.id))).join('')}
          ${!S.lotes.length ? vazio('Nenhuma carta ainda', 'Importe um CSV, procure pela busca ou adicione um produto pronto.', botao('ir', 'Importar', 'data-tela="dados"', 'principal') + botao('ir', 'Produtos prontos', 'data-tela="produtos"')) : ''}
          <div>${botao('novo-local', '+ Novo fichário', 'data-tipo="fichario"', 'principal')}</div></div>`
        : `<div class="pilha">${listas.map(l => deslizavel(l.id, 'apagar-local', `<button class="bloco" data-a="ir" data-tela="lista" data-arg="${l.id}"><span><strong>${esc(l.nome)}</strong><span class="fraco num">${Object.keys(l.itens).length} cartas</span></span></button>`)).join('') || vazio('Nenhuma lista ainda', 'Listas separam cartas sem contar como coleção.')}
          <div>${botao('novo-local', '+ Nova lista', 'data-tipo="lista"', 'principal')}</div></div>`}`;
  },

  fichario() {
    const local = S.locais[ui.arg];
    const lotes = ui.arg === '*' ? S.lotes : S.lotes.filter(l => l.local === ui.arg);
    const f = ui.f;
    return `${cabecalho(local?.nome || 'Toda a coleção', 'colecao', local ? botao('renomear', 'Renomear', `data-id="${local.id}"`) + botao('apagar-local', 'Apagar', `data-id="${local.id}"`) : '')}
      <input class="campo" type="search" id="filtro-texto" placeholder="Nome, tipo ou texto" aria-label="Filtrar por nome, tipo ou texto" value="${esc(f.texto)}">
      <div class="fila">${chip('filtro', 'Foil', f.foil, 'data-k="foil"')}${chip('filtro', '★ Destacadas', f.estrela, 'data-k="estrela"')}
        ${CORES.map(([k, n, hex]) => chip('cor', `<span class="cor" style="background:${hex}"></span>${n}`, f.cor === k, `data-k="${k}"`)).join('')}</div>
      <div class="tres">
        <select class="campo" id="f-raridade" aria-label="Raridade">${opcoes({ '': 'Raridade', ...RARIDADE }, f.raridade)}</select>
        <select class="campo" id="f-tipo" aria-label="Tipo">${opcoes({ '': 'Tipo', ...Object.fromEntries(TIPOS.map(t => [t, t])) }, f.tipo)}</select>
        <select class="campo" id="f-edicao" aria-label="Edição">${opcoes({ '': 'Edição', ...mapaEdicoes() }, f.edicao)}</select></div>
      <div class="fila">${Object.entries(ORDENS).map(([k, v]) => chip('ordem', v, ui.ordem === k, `data-k="${k}"`)).join('')}</div>
      <div id="res">${gradeFichario(lotes)}</div>`;
  },

  lista() {
    const l = S.locais[ui.arg];
    const itens = Object.entries(l.itens);
    return `${cabecalho(l.nome, 'colecao', botao('renomear', 'Renomear', `data-id="${l.id}"`) + botao('apagar-local', 'Apagar', `data-id="${l.id}"`))}
      ${itens.length ? `<ul class="lista">${itens.map(([id, q]) => `<li class="par"><button class="item" data-a="carta" data-id="${id}">${arte(S.cartas[id])}<div><div>${esc(S.cartas[id].n)}</div><div class="fraco num">${S.cartas[id].s.toUpperCase()} ${esc(S.cartas[id].num)} · ${q}×</div>${reais(S.cartas[id])}</div></button>${botao('tirar-lista', 'Tirar', `data-id="${id}"`)}</li>`).join('')}</ul>`
        : vazio('Lista vazia', 'Abra uma carta e use “Pôr numa lista”.', botao('ir', 'Buscar carta', 'data-tela="busca"', 'principal'))}`;
  },

  busca: () => `${cabecalho('Busca', '', botao('scanner', 'Scanner') + botao('ir', 'Edições', 'data-tela="edicoes"') + botao('ir', 'Produtos', 'data-tela="produtos"'))}
    <input class="campo" type="search" id="q" placeholder="Nome da carta (em inglês)" aria-label="Nome da carta" autocomplete="off" value="${esc(ui.texto)}"><div id="res">${resultadosBusca()}</div>`,

  edicoes: () => `${cabecalho('Edições', 'busca')}<input class="campo" type="search" id="q-edicao" placeholder="Nome ou código" aria-label="Procurar edição" value="${esc(ui.textoEdicao || '')}"><div id="res">${listaEdicoes()}</div>`,

  edicao() {
    const { codigo, cartas } = cache.edicao;
    const daqui = new Set(cartas.map(c => c.id));
    const lotes = S.lotes.filter(l => daqui.has(l.carta));
    const p = progresso(cartas, lotes), r = resumo(lotes, S.cartas);
    const tenho = new Set(lotes.map(l => l.carta));
    const numerosMeus = new Set(cartas.filter(c => tenho.has(c.id)).map(c => c.num));
    const vistas = cartas.filter(c => ui.posse === 'todas' || (ui.posse === 'tenho') === numerosMeus.has(c.num));
    return `${cabecalho(cartas[0]?.sn || codigo.toUpperCase(), 'edicoes')}
      <progress max="${p.total}" value="${p.tenho}"></progress>
      <p class="fraco num">Tenho ${p.tenho} de ${p.total} · ${dinheiro(r.usd)}</p>
      <p class="fraco num" id="baixada">${cache.offline[codigo] ? '✓ Disponível sem internet · preços de ' + dataBR(cache.offline[codigo]) : ''}</p>
      <p>${botao('baixar-edicao', cache.offline[codigo] ? 'Atualizar o que foi baixado' : 'Baixar para usar sem internet', `data-id="${codigo}"`)}</p>
      <div class="fila">${[['todas', 'Todas'], ['tenho', 'Tenho'], ['faltam', 'Faltam']].map(([k, v]) => chip('posse', v, ui.posse === k, `data-k="${k}"`)).join('')}</div>
      <div class="grade">${vistas.slice(0, ui.limite).map(c => {
        const q = lotes.filter(l => l.carta === c.id).reduce((a, l) => a + l.q, 0);
        return `<div class="celula"><button class="carta" data-a="carta" data-id="${c.id}"><div class="rel">${arte(c)}${q ? `<span class="selo num">✓ ${q}</span>` : ''}</div>
          <div class="legenda num"><span>${esc(c.num)}</span><span>${dinheiro(c.usd ?? c.usdf ?? c.usde)}</span></div></button>
          ${botao('mais-um', '+', `data-id="${c.id}" aria-label="Adicionar ${esc(c.n)}"`)}</div>`;
      }).join('')}</div>${mais(vistas.length)}`;
  },

  produtos() {
    const tipos = ['Commander Deck', 'Bundle Land Pack', 'Starter Kit', 'Jumpstart', ''];
    return `${cabecalho('Produtos prontos', 'busca')}
      <p class="fraco">Só produtos de lista fixa. Dados do MTGJSON.</p>
      <div class="fila">${tipos.map(t => chip('tipo-produto', t || 'Todos', ui.tipoProduto === t, `data-k="${t}"`)).join('')}</div>
      <input class="campo" type="search" id="q-produto" placeholder="Nome ou código da edição" aria-label="Procurar produto" value="${esc(ui.textoProduto || '')}"><div id="res">${listaProdutos()}</div>`;
  },

  precons() {
    return `${cabecalho('Precons de Commander', ui.daColecao ? 'colecao' : 'decks')}
      <p class="fraco">Toque num precon para conferir as cartas e criar o deck. Dados do MTGJSON.</p>
      <input class="campo" type="search" id="q-precon" placeholder="Nome ou código da edição" aria-label="Procurar precon" value="${esc(ui.textoPrecon || '')}"><div id="res">${listaPrecons()}</div>`;
  },

  revisao() {
    const lista = revisao.soLista, comCartas = `
      ${!revisao.deDeck || revisao.itens.some(i => i.vitrine) ? destinoHtml('p-local') : ''}
      ${seletor('p-cond', 'Condição', COND, S.ajustes.cond)}${seletor('p-idioma', 'Idioma', IDIOMA, S.ajustes.idioma)}
      ${seletor('p-fin', 'Acabamento', { produto: 'Como vem no produto', nonfoil: 'Tudo normal', foil: 'Tudo foil' }, 'produto')}
      ${entrada('p-preco', 'Preço pago pelo produto, em R$ (opcional)', '', 'inputmode="decimal"')}`;
    return `${cabecalho(revisao.nome, revisao.deDeck ? 'precons' : 'produtos')}
      <p class="fraco">Confira antes de adicionar. ${revisao.faltando.length ? `Sem correspondência no Scryfall: ${esc(revisao.faltando.join(', '))}.` : ''}</p>
      ${revisao.deDeck ? seletor('p-modo', 'O que fazer', { tenho: 'Tenho o precon: cartas entram na coleção e no deck', lista: 'Só montar a lista: nada entra na coleção' }, lista ? 'lista' : 'tenho') : ''}
      ${lista ? '' : comCartas}
      ${revisao.deDeck ? '' : '<label class="marca"><input type="checkbox" id="p-deck"> Criar um deck e guardar as cartas nele (ignora o fichário de destino)</label>'}
      <p>${botao('confirmar-produto', rotuloConfirmar(), '', 'principal')}</p>
      <ul class="lista">${revisao.itens.map((i, k) => `<li><label class="item"><input type="checkbox" data-item="${k}" ${i.marcado ? 'checked' : ''}>${arte(S.cartas[i.id] || revisao.cartas[i.id])}
        <div><div class="num">${i.q}× ${esc(i.nome)}</div><div class="fraco">${i.foil ? 'Foil' : 'Normal'}${i.vitrine ? ' · carta de vitrine' : ''}</div></div></label></li>`).join('')}</ul>`;
  },

  dados: () => `${cabecalho('Backup e arquivos', 'colecao')}
    ${backupHtml()}
    <h2>Importar</h2><div class="pilha">${botao('arquivo', 'Escolher CSV (ManaBox ou Moxfield)', '', 'principal')}</div>
    <h2>Exportar</h2><div class="pilha">${botao('exportar', 'CSV no formato ManaBox', 'data-f="manabox"')}${botao('exportar', 'CSV no formato Moxfield', 'data-f="moxfield"')}</div>
    <h2>Adições em bloco</h2>${S.adicoes.length ? `<ul class="lista">${[...S.adicoes].reverse().map(a => `<li class="par"><div class="item"><div><div>${esc(a.nome)}</div><div class="fraco num">${dataBR(a.data)} · ${copias(a.copias)}${a.preco ? ' · ' + dinheiro(a.preco.v, a.preco.moeda) : ''}</div></div></div>${botao('desfazer', 'Desfazer', `data-id="${a.id}"`)}</li>`).join('')}</ul>` : '<p class="fraco">Importações e produtos adicionados aparecem aqui e podem ser desfeitos.</p>'}`,

  revisarCsv() {
    const { nome, cab, mapa, resultado, repetido } = importacao;
    const { entradas, recusadas } = resultado;
    const temLocal = entradas.some(e => e.local);
    return `${cabecalho('Conferir importação', 'dados')}
      <p>${esc(nome)} · ${formato(cab)}</p>
      ${repetido ? '<div class="alerta">Este arquivo já foi importado. Importar de novo duplica as cartas.</div>' : ''}
      <p class="num"><strong>${entradas.length}</strong> linhas reconhecidas · ${copias(entradas.reduce((a, e) => a + e.q, 0))}</p>
      ${recusadas.length ? `<details><summary>${recusadas.length} linhas não serão importadas</summary><ul>${recusadas.slice(0, 100).map(r => `<li>Linha ${r.linha}: ${esc(r.nome)} (${r.motivo})</li>`).join('')}</ul></details>` : ''}
      <details><summary>Colunas</summary>${Object.keys(CAMPOS).map(k => seletor('mapa-' + k, k, { '': '(não usar)', ...Object.fromEntries(cab.map((h, i) => [i, h])) }, String(mapa[k] ?? ''))).join('')}</details>
      ${temLocal ? '<p class="fraco">Os fichários e listas vêm do próprio arquivo. Linhas sem fichário vão para o escolhido abaixo.</p>' : ''}
      ${destinoHtml('i-local', nome.replace(/\.csv$/i, '').replace(/^[0-9a-f]{8}-/, '').replace(/_/g, ' '))}
      <p>${botao('confirmar-csv', 'Importar', entradas.length ? '' : 'disabled', 'principal')}</p>`;
  },

  ajustes: () => `${cabecalho('Ajustes', 'colecao')}
    ${backupHtml()}
    <h2>Ao adicionar com “+”</h2>
    ${seletor('a-fin', 'Acabamento', FIN, S.ajustes.fin)}${seletor('a-cond', 'Condição', COND, S.ajustes.cond)}${seletor('a-idioma', 'Idioma da carta', IDIOMA, S.ajustes.idioma)}
    ${seletor('a-local', 'Fichário', Object.fromEntries(locaisDo('fichario').map(l => [l.id, l.nome])), S.ajustes.local)}
    <h2>Preços</h2><p class="fraco">Scryfall (TCGplayer), em dólar.${S.precosDe ? ' Atualizados em ' + dataBR(S.precosDe) + '.' : ''}</p>
    <p>${botao('atualizar-precos', 'Atualizar preços agora')}</p>
    ${seletor('a-moeda', 'Moeda do valor pago e dos arquivos sem moeda', { BRL: 'Real (R$)', USD: 'Dólar (US$)' }, S.ajustes.moeda)}
    <h2>Imagens sem internet</h2><p class="fraco" id="imagens">${cache.imagens || 'Conferindo…'}</p>
    <p>${botao('baixar-imagens', 'Baixar imagens das cartas')}</p>
    <h2>Armazenamento</h2><p class="fraco" id="persist">${cache.persist || 'Conferindo…'}</p>
    <p class="fraco num">Versão ${VERSAO_APP}</p>
    <p class="fraco">Aplicativo não oficial de fã, permitido pela política de conteúdo de fãs. Não aprovado nem endossado pela Wizards. Partes do material são propriedade da Wizards of the Coast. ©Wizards of the Coast LLC.</p>`,

  desejos() {
    const botaoBuscar = botao('ir', 'Buscar carta', 'data-tela="busca"', 'principal');
    const botaoSelado = botao('selado', '+ Produto selado');
    if (!S.desejos.length && !S.selados.length) return `<h1>Desejos</h1>${vazio('Nenhum desejo ainda', 'Toque em “Desejar” numa carta ou num nome da busca. Os detalhes podem ficar para depois.', botaoBuscar + botaoSelado)}`;
    const grupo = nivel => {
      const itens = S.desejos.filter(d => d.nivel === nivel).sort((a, b) => noAlvo(b, atualDe(b)) - noAlvo(a, atualDe(a)) || b.data.localeCompare(a.data));
      return itens.map(desejoHtml).join('') + selados.grupo(nivel) || '<p class="fraco">Nada aqui.</p>';
    };
    return `<div class="topo"><span></span><div class="linha">${botao('ir', '+ Carta', 'data-tela="busca"')}${botaoSelado}</div></div><h1>Desejos</h1>
      ${avisoAlvo(false)}
      <h2>Prioridade <span class="fraco num">${nomesNaPrioridade([...S.desejos, ...selados.desejados()]).size} de ${MAX_PRIORIDADE}</span></h2>${grupo('prioridade')}
      <h2>Um dia</h2>${grupo('dia')}
      ${selados.comprados()}`;
  },
};

TELAS.decks = () => {
  const decks = locaisDo('deck');
  const novo = botao('novo-deck', '+ Novo deck', '', 'principal');
  if (!decks.length) return `<h1>Decks</h1>${vazio('Nenhum deck ainda', 'Monte um deck para ver a curva de mana e o que falta na sua coleção.', novo)}`;
  return `<h1>Decks</h1><div class="pilha">${decks.map(d => {
    const falta = [...conferirDeck(d, S.lotes, S.cartas, S.locais).values()].reduce((a, x) => a + x.falta, 0);
    const n = d.itens.reduce((a, i) => a + i.q, 0);
    return `<button class="bloco" data-a="ir" data-tela="deck" data-arg="${d.id}"><span><strong>${esc(d.nome)}</strong><span class="fraco num">${FORMATOS[d.formato]} · ${n} ${n === 1 ? 'carta' : 'cartas'} · ${!n ? 'vazio' : falta ? '✗ faltam ' + falta : '✓ completo'}</span></span></button>`;
  }).join('')}<div>${novo}</div></div>`;
};

TELAS.deck = () => {
  const d = S.locais[ui.arg];
  if (!d) return TELAS.decks();
  const info = conferirDeck(d, S.lotes, S.cartas, S.locais);
  const total = d.itens.reduce((a, i) => a + i.q, 0);
  const valor = d.itens.reduce((a, i) => a + (precoMenor(S.cartas[i.carta]) || 0) * i.q, 0);
  const faltam = [...info.values()].filter(x => x.falta);
  const nFaltam = faltam.reduce((a, x) => a + x.falta, 0);
  const custo = faltam.reduce((a, x) => a + (precoMenor(S.cartas[x.carta]) || 0) * x.falta, 0);
  const aqui = S.lotes.some(l => l.local === d.id);
  const mover = separarParaDeck(d, S.lotes, S.cartas, S.locais).length;
  const vista = S.ajustes.vista, dq = ui.destaque, ligado = temDestaque(dq);
  const marcada = i => ligado && destaca(S.cartas[i.carta], dq);
  const marcadas = d.itens.filter(marcada).reduce((a, i) => a + i.q, 0);
  const visiveis = d.itens.filter(i => !ligado || !dq.esconder || marcada(i));

  const estadoDe = i => {
    const x = info.get(i.nome);
    const estado = x.basica ? 'Terreno básico' : x.falta ? `<span class="queda">✗ faltam ${x.falta}</span>` : '<span class="alta">✓ tenho</span>';
    const fora = Object.entries(x.emOutro).map(([nome, q]) => `⚠ ${q}× no deck ${esc(nome)}`).join(' · ');
    return `${estado}${x.aqui ? ` · ${x.aqui} aqui` : ''}${fora ? '<br>' + fora : ''}`;
  };
  const linha = i => {
    const carta = S.cartas[i.carta], m = marcada(i);
    return `<li class="${m ? 'destacada' : ''}">${deslizavel(i.id, 'deck-tirar', `<div class="par"><button class="item" data-a="deck-menu" data-item="${i.id}">
      <span class="qtd num">${i.q}</span>${arte(carta || { n: i.nome })}<div><div class="nome-custo"><span>${m ? '◆ ' : ''}${esc(i.nome)}</span>${custoHtml(carta?.mc)}</div>
      <div class="fraco num">${estadoDe(i)}</div>${reais(carta, S.lotes.find(l => l.local === d.id && l.carta === i.carta)?.fin)}</div><span class="fraco" aria-hidden="true">⋯</span></button></div>`, 'item')}</li>`;
  };
  const celula = i => {
    const carta = S.cartas[i.carta], m = marcada(i);
    return `<div class="celula ${m ? 'destacada' : ''}"><button class="carta" data-a="deck-menu" data-item="${i.id}" aria-label="${esc(i.nome)}, ${i.q}"><div class="rel">${arte(carta || { n: i.nome })}<span class="selo num">${i.q}×</span></div>
      <div class="legenda num">${m ? '<span>◆ destaque</span>' : ''}<span>${estadoDe(i)}</span>${reais(carta, null, true)}</div></button></div>`;
  };
  const bloco = (titulo, itens) => `<h3>${titulo} <span class="fraco num">${itens.reduce((a, i) => a + i.q, 0)}</span></h3>${vista.estilo === 'grade' ? `<div class="grade">${itens.map(celula).join('')}</div>` : `<ul class="lista">${itens.map(linha).join('')}</ul>`}`;
  const da = s => visiveis.filter(i => i.secao === s);
  const grupos = itens => agruparDeck(itens, S.cartas, vista.grupo, vista.ordem);
  const secoes = [
    ...(da('comandante').length ? [bloco('Comandante', da('comandante'))] : []),
    ...grupos(da('principal')).map(([g, itens]) => bloco(esc(g), itens)),
    ...(da('reserva').length ? ['<h2>Reserva</h2>', ...grupos(da('reserva')).map(([g, itens]) => bloco(esc(g), itens))] : []),
  ].join('');

  return `${cabecalho(d.nome, ui.daColecao ? 'colecao' : 'decks', botao('renomear', 'Renomear', `data-id="${d.id}"`) + botao('apagar-deck', 'Apagar', `data-id="${d.id}"`))}
    ${seletor('k-formato', 'Formato', FORMATOS, d.formato)}
    <p class="fraco num">${total} ${total === 1 ? 'carta' : 'cartas'} · ${dinheiro(valor)}</p>
    ${total ? resumoReais(itensDoDeck(d), d.id) + (d.precon || d.formato === 'commander' ? fechadoHtml(d) : '') : ''}
    <div class="linha">${botao('deck-buscar', '+ Carta', '', 'principal')}${botao('deck-colar', 'Colar lista')}</div>
    ${!total ? vazio('Deck vazio', 'Procure cartas uma a uma ou cole uma lista pronta.') : `
      ${avisosDeck(d, S.cartas).map(a => `<p class="nota">⚠ ${esc(a)}</p>`).join('')}
      <div class="alerta">${nFaltam ? `<strong>✗ Faltam ${nFaltam} ${nFaltam === 1 ? 'carta' : 'cartas'}</strong> <span class="fraco num">cerca de ${dinheiro(custo)}</span><div class="linha">${botao('deck-desejar', '♡ Mandar para os desejos')}</div>` : '<strong>✓ Você tem todas as cartas.</strong>'}
        <div class="fraco">Terrenos básicos não entram na conta.</div></div>
      <div class="linha">${mover ? botao('deck-guardar', 'Guardar minhas cópias aqui') : ''}${aqui ? botao('deck-devolver', 'Devolver ao fichário') : ''}</div>
      ${curvaHtml(d)}
      <div class="topo"><h2>Cartas</h2><div class="linha">${botao('deck-exibir', 'Exibição')}${botao('deck-destacar', ligado ? '◆ Destaque' : 'Destacar', `aria-pressed="${ligado}"`)}</div></div>
      ${ligado ? `<p class="nota num">◆ ${marcadas} ${marcadas === 1 ? 'carta destacada' : 'cartas destacadas'} ${botao('destaque-limpar', 'Limpar')}</p>` : ''}
      ${secoes}`}`;
};

// Indicadores próprios (letra e cor), sem os símbolos oficiais de mana.
function custoHtml(mc) {
  const partes = custoMana(mc);
  if (!partes.length) return '';
  return `<span class="custo" role="img" aria-label="Custo ${esc(partes.join(' '))}">${partes.map(p => p === '//' ? '<i class="sep">//</i>' : `<i class="mana m-${'WUBRG'.includes(p) && p.length === 1 ? p : 'n'}">${esc(p)}</i>`).join('')}</span>`;
}

function curvaHtml(d) {
  const c = curva(d.itens, S.cartas), maior = Math.max(1, ...c.baldes), rot = i => (i === 7 ? '7+' : i);
  const alto = q => Math.round(q / maior * 500) / 100;
  let detalhe = '';
  if (ui.curva != null) {
    const itens = d.itens.filter(i => { const k = S.cartas[i.carta]; return i.secao !== 'reserva' && k?.cmc != null && !terreno(k) && faixaDeCusto(k) === ui.curva; });
    detalhe = `<div class="alerta"><strong class="num">Custo ${rot(ui.curva)} · ${c.baldes[ui.curva]} ${c.baldes[ui.curva] === 1 ? 'carta' : 'cartas'}</strong>
      <div class="fraco num">${agruparDeck(itens, S.cartas, 'tipo').map(([g, l]) => `${g}: ${l.reduce((a, i) => a + i.q, 0)}`).join(' · ')}</div>
      <ul class="lista">${agruparDeck(itens, S.cartas, 'nada', 'nome').flatMap(g => g[1]).map(i => `<li><button class="item" data-a="deck-menu" data-item="${i.id}"><span class="qtd num">${i.q}</span><div><div class="nome-custo"><span>${esc(i.nome)}</span>${custoHtml(S.cartas[i.carta]?.mc)}</div></div></button></li>`).join('') || '<li class="item fraco">Nenhuma carta com este custo.</li>'}</ul></div>`;
  }
  return `<h2>Curva de mana</h2>
    <div class="curva num">${c.baldes.map((q, i) => `<button type="button" data-a="curva" data-i="${i}" aria-pressed="${ui.curva === i}" aria-label="Custo ${rot(i)}: ${q} cartas, ${c.permanentes[i]} permanentes e ${q - c.permanentes[i]} mágicas"><span>${q}</span>${q - c.permanentes[i] ? `<i class="magicas" style="height:${alto(q - c.permanentes[i])}rem"></i>` : ''}<i style="height:${alto(c.permanentes[i])}rem"></i><b>${rot(i)}</b></button>`).join('')}</div>
    <p class="fraco"><span class="amostra"></span> Permanentes <span class="amostra magicas"></span> Mágicas (instantâneas e feitiços) · toque numa barra</p>
    <p class="fraco num">${c.media == null ? '' : 'Custo médio ' + c.media.toFixed(1).replace('.', ',') + ' · '}${c.terrenos} terrenos${c.semDado ? ` · ${c.semDado} sem dado de custo (conecte à internet)` : ''}</p>
    ${detalhe}`;
}

const itemDoDeck = id => S.locais[ui.arg].itens.find(i => i.id === id);
function menuDeck(id) {
  const i = itemDoDeck(id), c = S.cartas[i.carta];
  folha.innerHTML = `<div class="fechar">${botao('fechar', 'Fechar')}</div><h2 id="folha-titulo">${esc(i.nome)}</h2>
    <p class="fraco">${c ? `${esc(c.sn)} · ${esc(edicaoNum(c))}` : ''}</p>
    <div class="quant"><div>No deck</div>${botao('deck-menos', '−', `data-item="${id}" aria-label="Tirar uma"`)}<span class="num">${i.q}</span>${botao('deck-mais', '+', `data-item="${id}" aria-label="Mais uma"`)}</div>
    <div class="pilha">${c ? botao('carta', 'Ver a carta', `data-id="${c.id}"`) : ''}${botao('deck-edicoes', 'Trocar a edição', `data-item="${id}"`)}
      ${Object.entries(SECOES).filter(([k]) => k !== i.secao).map(([k, v]) => botao('deck-secao', k === 'comandante' ? 'Marcar como comandante' : 'Mover para ' + v.toLowerCase(), `data-item="${id}" data-secao="${k}"`)).join('')}
      ${botao('deck-tirar', 'Tirar do deck', `data-item="${id}"`)}</div>`;
  abrirFolha();
}

let pedidoEdicoes = 0;
async function escolherEdicao({ nome, atual, acao, dados, voltar, topo = '' }) {
  const pedido = ++pedidoEdicoes;
  const desenharLista = (cartas, nota = '') => {
    folha.innerHTML = `<div class="fechar" data-edicoes="${pedido}">${voltar}</div><h2 id="folha-titulo">Edição de ${esc(nome)}</h2>${topo}${nota}
      <div class="grade">${cartas.filter(c => !c.extra || c.id === atual).map(c => {
        const q = S.lotes.filter(l => l.carta === c.id).reduce((a, l) => a + l.q, 0);
        return `<div class="celula"><button class="carta" data-a="${acao}" ${dados} data-id="${c.id}" aria-pressed="${c.id === atual}"><div class="rel">${arte(c)}${q ? `<span class="selo num">✓ ${q}</span>` : ''}</div>
          <div class="legenda num"><span>${c.id === atual ? '● atual · ' : ''}${esc(edicaoNum(c))}</span><span>${dinheiro(precoMenor(c))}</span></div></button></div>`;
      }).join('')}</div>`;
  };
  const salvas = () => impressoesDe(nome).sort((a, b) => a.sn.localeCompare(b.sn));
  // Só redesenha se esta galeria ainda estiver na tela, sem perder o que já foi digitado
  const atualizar = (cartas, nota) => {
    if (!folha.open || !folha.querySelector(`[data-edicoes="${pedido}"]`)) return;
    const n = $('#t-n')?.value, y = folha.scrollTop;
    desenharLista(cartas, nota);
    if (n) $('#t-n').value = n;
    folha.scrollTop = y;
  };
  desenharLista(salvas(), navigator.onLine ? '<p class="fraco">Procurando edições…</p>' : '<p class="nota">Sem internet: só as edições já guardadas no aparelho.</p>');
  abrirFolha(); folha.scrollTop = 0;
  if (!navigator.onLine) return;
  try {
    const cartas = await api.impressoes(nome);
    await salvar({ cartas });
    atualizar(cartas);
  } catch (e) {
    console.error(e);
    atualizar(salvas(), '<p class="nota">Não deu para procurar outras edições.</p>');
  }
}
const edicoesDoDeck = id => {
  const i = itemDoDeck(id);
  return escolherEdicao({ nome: i.nome, atual: i.carta, acao: 'deck-trocar', dados: `data-item="${id}"`, voltar: botao('deck-menu', 'Voltar', `data-item="${id}"`) });
};
function edicoesDoLote(id) {
  const l = S.lotes.find(x => x.id === id), c = S.cartas[l.carta];
  return escolherEdicao({ nome: c.n, atual: l.carta, acao: 'lote-trocar', dados: `data-lote="${id}"`, voltar: botao('carta', 'Voltar', `data-id="${l.carta}"`),
    topo: l.q > 1 ? entrada('t-n', `Quantas das ${l.q} cópias mudar`, l.q, `type="number" min="1" max="${l.q}" inputmode="numeric"`) : '' });
}
// Antes de apagar ou alterar um preço já guardado, mostra o que vai acontecer e espera o "sim"
let trocaPendente = null;
function avisoPreco({ nome, de, para, antes, depois, motivo, extras = [], cancelar, confirmar }) {
  trocaPendente = confirmar;
  const apaga = !depois;
  folha.innerHTML = `<div class="fechar">${cancelar}</div><h2 id="folha-titulo">⚠ ${apaga ? 'O preço vai ser apagado' : 'O preço vai mudar'}</h2>
    <p>${esc(nome)}<br><span class="fraco num">${esc(de)} → ${esc(para)}</span></p>
    <div class="aviso-preco" role="alert">
      <div class="fraco">Preço ao adicionar</div>
      <div class="num valores"><s>${dinheiro(antes.v, antes.moeda)}</s> → <strong>${apaga ? 'sem preço' : dinheiro(depois.v, depois.moeda)}</strong></div>
      <p>${motivo}</p>
    </div>
    ${extras.map(x => `<p class="nota">ⓘ ${esc(x)}</p>`).join('')}
    <div class="pilha">${botao('troca-confirmar', apaga ? 'Trocar e apagar o preço' : 'Trocar e mudar o preço', '', 'principal')}${cancelar.replace(/>[^<]*<\/button>/, '>Não trocar</button>')}</div>`;
  abrirFolha(); folha.scrollTop = 0;
}

// Corrige a impressão de cópias já cadastradas
async function trocarEdicaoDoLote(id, novaId, quantas) {
  const l = S.lotes.find(x => x.id === id);
  if (!l || l.carta === novaId) return;
  const antiga = l.carta, c = S.cartas[novaId];
  const n = quantas ?? ($('#t-n') ? Math.min(l.q, Math.max(1, parseInt($('#t-n').value, 10) || l.q)) : l.q);
  const fin = c.fin.includes(l.fin) ? l.fin : c.fin[0];
  // O preço "ao adicionar" era da outra impressão: só dá para refazer se a cópia entrou hoje
  const p = l.data === hoje() ? precoDe(c, fin) : null;
  const mudancas = { carta: novaId, fin, precoInc: p == null ? null : { v: p, moeda: 'USD' } };
  const antes = l.precoInc;
  if (quantas == null && antes && (p == null || p !== antes.v || antes.moeda !== 'USD')) {
    const velha = S.cartas[antiga];
    return avisoPreco({
      nome: c.n, de: edicaoNum(velha), para: edicaoNum(c), antes, depois: mudancas.precoInc,
      motivo: p != null ? `Passa a valer o preço de hoje da ${esc(edicaoNum(c))}, porque ${n > 1 ? 'essas cópias entraram' : 'essa cópia entrou'} hoje.`
        : l.data !== hoje() ? `Esse preço é da ${esc(edicaoNum(velha))} e ficaria errado na ${esc(edicaoNum(c))}. ${n > 1 ? 'Essas cópias entraram' : 'Essa cópia entrou'} em ${dataBR(l.data)}, e o app não sabe quanto a edição nova valia naquele dia.`
        : `Esse preço é da ${esc(edicaoNum(velha))}, e a ${esc(edicaoNum(c))} não tem preço disponível hoje.`,
      extras: [n > 1 ? `Vale para ${copias(n)}.` : '',
        l.pago ? `O valor que você pagou (${dinheiro(l.pago.v, l.pago.moeda)}) não muda.` : '',
        fin === l.fin ? '' : `O acabamento também muda: ${nomeFin(velha, l.fin)} → ${nomeFin(c, fin)}.`].filter(Boolean),
      cancelar: botao('lote-edicoes', 'Voltar', `data-id="${id}"`),
      confirmar: () => trocarEdicaoDoLote(id, novaId, n),
    });
  }
  const r = editarLote(S.lotes, id, mudancas, n);
  await salvar({ gravarLotes: r.gravar, apagar: r.apagar, cartas: [c], movimentos: [mov('edicao', { ...l, ...mudancas }, n)] });
  const sobrou = S.lotes.some(x => x.carta === antiga);
  if (!sobrou && S.estrelas.has(antiga)) { S.estrelas.delete(antiga); S.estrelas.add(novaId); await salvarMeta('estrelas'); }
  // Se as cópias estavam num deck, a lista do deck passa a mostrar a mesma impressão
  const deck = S.locais[l.local];
  if (deck?.tipo === 'deck' && !S.lotes.some(x => x.local === deck.id && x.carta === antiga)) {
    for (const i of deck.itens) if (i.carta === antiga) i.carta = novaId;
    await salvarMeta('locais');
  }
  atrasDaFolha(); abrirCarta(novaId); folha.scrollTop = 0;
  avisar(`Agora é ${edicaoNum(c)}${fin === l.fin ? '' : ' · ' + nomeFin(c, fin)}`);
}
function edicoesDoDesejo(id) {
  const d = desejoPor(id);
  return escolherEdicao({ nome: d.nome, atual: d.versao === 'arte' ? d.carta : null, acao: 'desejo-trocar', dados: `data-desejo="${id}"`, voltar: botao('fechar', 'Cancelar'),
    topo: `<p class="fraco">Tocar numa imagem passa o desejo para “Só esta arte”.</p>${d.versao === 'arte' ? `<p>${botao('desejo-qualquer', 'Aceitar qualquer edição', `data-id="${id}"`)}</p>` : ''}` });
}
// Na lista de desejos o "preço inicial" depende da versão aceita: avisa se ele for sumir ou mudar
function avisoDesejo(d, mudancas, cancelar, confirmar) {
  const novo = { ...d, ...mudancas };
  const antes = precoNaInclusao(d, S.cartas), depois = precoNaInclusao(novo, S.cartas);
  if (!antes || (depois && depois.v === antes.v)) return false;
  const rotulo = x => (x.versao === 'arte' && S.cartas[x.carta] ? edicaoNum(S.cartas[x.carta]) : VERSAO[x.versao]);
  avisoPreco({
    nome: d.nome, de: rotulo(d), para: rotulo(novo), cancelar, confirmar,
    antes: { v: antes.v, moeda: 'USD' }, depois: depois && { v: depois.v, moeda: 'USD' },
    motivo: depois ? `É o preço que a nova versão tinha em ${dataBR(d.fotoDe || d.data)}. A comparação “caiu/subiu” passa a usar esse valor.`
      : 'O app não guardou o preço dessa versão no dia em que você incluiu a carta, então a comparação “caiu/subiu” deixa de aparecer.',
    extras: d.alvo == null ? [] : [`O preço-alvo (${dinheiro(d.alvo)}) não muda: confira se ainda faz sentido.`],
  });
  return true;
}
async function mudarArteDoDesejo(id, mudancas, confirmado) {
  const d = desejoPor(id);
  if (!d) return;
  if (!confirmado && avisoDesejo(d, mudancas, botao('desejo-edicoes', 'Voltar', `data-id="${id}"`), () => mudarArteDoDesejo(id, mudancas, true))) return;
  Object.assign(d, mudancas);
  if (mudancas.carta) await db.gravar({ cartas: [S.cartas[mudancas.carta]] });
  await salvarDesejos();
  folha.close(); atrasDaFolha();
  avisar(d.versao === 'arte' ? `${d.nome}: ${edicaoNum(S.cartas[d.carta])}` : `${d.nome}: qualquer edição`);
}

function exibirFolha() {
  const v = S.ajustes.vista;
  folha.innerHTML = `<div class="fechar">${botao('fechar', 'Pronto')}</div><h2 id="folha-titulo">Exibição</h2>
    ${seletor('v-estilo', 'Estilo', { lista: 'Lista', grade: 'Grade de imagens' }, v.estilo)}
    ${seletor('v-grupo', 'Agrupar por', GRUPOS_DECK, v.grupo)}
    ${seletor('v-ordem', 'Ordenar por', ORDENS_DECK, v.ordem)}`;
  abrirFolha(); folha.scrollTop = 0;
}

function destaqueFolha() {
  const d = ui.destaque, dentro = folha.open ? folha.scrollTop : 0;
  const marca = (k, v, rotulo) => chip('destaque', rotulo, d[k].includes(v), `data-k="${k}" data-v="${v}"`);
  folha.innerHTML = `<div class="fechar">${botao('fechar', 'Pronto')}</div><h2 id="folha-titulo">Destacar cartas</h2>
    <p class="fraco">Cor</p><div class="linha">${CORES.map(([k, n, hex]) => marca('cores', k, `<span class="cor" style="background:${hex}"></span>${n}`)).join('')}</div>
    <p class="fraco">Custo</p><div class="linha">${[0, 1, 2, 3, 4, 5, 6, 7].map(n => marca('custos', n, n === 7 ? '7+' : n)).join('')}</div>
    ${seletor('h-tipo', 'Tipo', { '': 'Qualquer', ...Object.fromEntries(TIPOS.map(x => [x, x])) }, d.tipo)}
    ${entrada('h-texto', 'Texto da carta (em inglês)', d.texto, 'autocomplete="off"')}
    <label class="marca"><input type="checkbox" id="h-esconder" ${d.esconder ? 'checked' : ''}> Esconder as demais</label>
    <label class="marca"><input type="checkbox" id="h-todos" ${d.todos ? 'checked' : ''}> Precisa bater todos os critérios</label>
    <p>${botao('destaque-limpar', 'Limpar')}</p>`;
  abrirFolha(); folha.scrollTop = dentro;
}
// Redesenha o deck atrás da folha sem sair do lugar
function atrasDaFolha() { const y = scrollY; desenhar(); scrollTo(0, y); }

/* ---------- decks ---------- */
const precoMenor = c => c?.usd ?? c?.usdf ?? c?.usde ?? null;
const chaveNome = n => n.split(' // ')[0].toLowerCase();
// Impressão já salva no aparelho, de preferência uma que a pessoa tem.
function conhecida(nome) {
  const k = chaveNome(nome), igual = c => chaveNome(c.n) === k;
  return S.lotes.map(l => S.cartas[l.carta]).find(igual) || Object.values(S.cartas).find(c => igual(c) && !c.extra);
}
const salvarDecks = (cartas = []) => db.gravar({ cartas, meta: { locais: S.locais } });
function porNoDeck(deck, carta, q = 1, secao = 'principal') {
  S.cartas[carta.id] = carta;
  const item = deck.itens.find(i => i.nome === carta.n && i.secao === secao);
  if (item) item.q += q; else deck.itens.push({ id: novoId(), nome: carta.n, carta: carta.id, q, secao });
}
async function criarDeck(nome, formato = 'commander') {
  const deck = { id: novoId(), nome, tipo: 'deck', formato, itens: [] };
  S.locais[deck.id] = deck;
  await salvarMeta('locais');
  return deck;
}
async function moverCopias(mover, local) {
  for (const { id, n } of mover) {
    const antes = S.lotes.find(l => l.id === id);
    if (!antes) continue;
    // Sem destino informado, volta para o fichário de onde saiu
    const para = local || (S.locais[antes.veioDe]?.tipo === 'fichario' ? antes.veioDe : (await localPadrao()).id);
    const veioDe = S.locais[para]?.tipo === 'deck' ? (S.locais[antes.local]?.tipo === 'deck' ? antes.veioDe : antes.local) : undefined;
    const r = editarLote(S.lotes, id, { local: para, veioDe }, n);
    await salvar({ gravarLotes: r.gravar, apagar: r.apagar, movimentos: [mov('edicao', { ...antes, local: para }, n)] });
  }
}
const copiasDoDeck = id => S.lotes.filter(l => l.local === id).map(l => ({ id: l.id, n: l.q }));
async function apagarDeck(id) {
  await moverCopias(copiasDoDeck(id));
  delete S.locais[id];
  await salvarMeta('locais');
}
// Cartas guardadas antes dos decks não têm o custo de mana: busca uma vez.
async function completarDeck(id) {
  const ids = [...new Set((S.locais[id]?.itens || []).map(i => i.carta).filter(c => S.cartas[c] && (S.cartas[c].cmc === undefined || S.cartas[c].mc === undefined)))];
  if (!ids.length || !navigator.onLine) return;
  const { achadas } = await api.porIdentificadores(ids.map(c => ({ id: c })));
  await salvar({ cartas: achadas });
  if (ui.tela === 'deck' && ui.arg === id && !folha.open) redesenhar();
}

function buscaDeckHtml() {
  const q = semAcento((ui.textoDeck || '').trim()), deck = S.locais[ui.arg];
  if (q.length < 2) return '<p class="fraco">Digite ao menos duas letras do nome em inglês.</p>';
  const meus = new Set(S.lotes.map(l => S.cartas[l.carta].n));
  const achados = [...new Set([...meus, ...(cache.nomes || Object.values(S.cartas).map(c => c.n))])].filter(n => semAcento(n).includes(q))
    .sort((a, b) => meus.has(b) - meus.has(a) || a.localeCompare(b)).slice(0, 20);
  return achados.length ? `<ul class="lista">${achados.map(n => {
    const no = deck.itens.filter(i => i.nome === n).reduce((a, i) => a + i.q, 0);
    return `<li class="par"><div class="item"><div><div>${esc(n)}</div><div class="fraco num">${meus.has(n) ? '✓ Você tem' : 'Você não tem'}${no ? ` · ${no} no deck` : ''}</div></div></div>${botao('deck-por', '+', `data-nome="${esc(n)}" aria-label="Pôr ${esc(n)} no deck"`)}</li>`;
  }).join('')}</ul>` : '<p class="fraco">Nada encontrado.</p>';
}

async function importarLista() {
  const deck = S.locais[ui.arg];
  const { itens, recusadas } = lerListaDeck($('#l-texto').value);
  if (!itens.length) return avisar('Não reconheci nenhuma carta na lista.');
  const botaoLer = folha.querySelector('[data-a="deck-ler"]');
  botaoLer.disabled = true; botaoLer.textContent = 'Procurando as cartas…';
  try {
    const achou = new Map();
    for (const i of itens) if (!i.edicao) { const c = conhecida(i.nome); if (c) achou.set(i, c); }
    const procurar = async (lista, ident) => {
      if (!lista.length) return;
      const { achadas } = await api.porIdentificadores([...new Map(lista.map(i => [JSON.stringify(ident(i)), ident(i)])).values()]);
      for (const i of lista) {
        const c = achadas.find(c => i.edicao && i.num && c.s === i.edicao && c.num === i.num)
          || achadas.find(c => chaveNome(c.n) === chaveNome(i.nome));
        if (c) achou.set(i, c);
      }
    };
    await procurar(itens.filter(i => !achou.has(i)), i => i.edicao && i.num ? { set: i.edicao, collector_number: i.num } : { name: i.nome, ...(i.edicao ? { set: i.edicao } : {}) });
    // Edição ou número que não bateu: tenta só pelo nome
    await procurar(itens.filter(i => !achou.has(i) && i.edicao), i => ({ name: i.nome }));
    for (const [i, c] of achou) porNoDeck(deck, c, i.q, i.secao);
    await salvarDecks([...achou.values()]);
    await completarDeck(deck.id).catch(console.error);
    const fora = [...itens.filter(i => !achou.has(i)).map(i => i.nome), ...recusadas.map(r => r.texto)];
    desenhar();
    folha.innerHTML = `<div class="fechar">${botao('fechar', 'Fechar')}</div><h2 id="folha-titulo">Lista lida</h2>
      <p class="num">${[...achou.keys()].reduce((a, i) => a + i.q, 0)} cartas adicionadas.</p>
      ${fora.length ? `<p class="nota">⚠ Não encontradas: ${esc(fora.join(', '))}</p>` : ''}`;
  } catch (e) {
    console.error(e);
    botaoLer.disabled = false; botaoLer.textContent = 'Adicionar ao deck';
    avisar(navigator.onLine ? e.message : 'Sem internet.');
    $('#l-erro').textContent = navigator.onLine ? e.message : 'Sem internet. Cartas que você ainda não tem precisam de conexão.';
  }
}

function destinoHtml(id, novoNome) {
  const obj = Object.fromEntries(locaisDo('fichario').map(l => [l.id, l.nome]));
  if (novoNome) obj['novo:' + novoNome] = 'Novo: ' + novoNome;
  const atual = novoNome ? 'novo:' + novoNome : S.ajustes.local;
  if (!Object.keys(obj).length) obj['novo:Meu fichário'] = 'Novo: Meu fichário';
  return seletor(id, 'Fichário de destino', obj, atual);
}

function gradeFichario(lotes) {
  if (!lotes.length) return vazio('Fichário vazio', 'Adicione pela busca, por uma edição ou importando um arquivo.', botao('ir', 'Buscar carta', 'data-tela="busca"', 'principal'));
  const filtrados = filtrar(lotes, S.cartas, ui.f, S.estrelas);
  const grupos = ordenar(agrupar(filtrados, S.cartas), ui.ordem);
  const r = resumo(filtrados, S.cartas);
  const pago = Object.entries(r.pago).map(([m, v]) => dinheiro(v, m)).join(' + ');
  if (!grupos.length) return vazio('Nenhuma carta com esses filtros', 'Tire um filtro para ver mais.', botao('limpar', 'Limpar filtros'));
  return `<p class="fraco num">${copias(r.n)} · ${dinheiro(r.usd)}${r.comPago ? ` · pago ${pago} em ${r.comPago} de ${r.n} cópias` : ''}</p>
    ${resumoReais(filtrados, ui.arg)}
    <div class="grade">${grupos.slice(0, ui.limite).map(g => `<button class="carta" data-a="carta" data-id="${g.carta}"><div class="rel">${arte(g.c)}
      ${g.q > 1 ? `<span class="selo num">${g.q}×</span>` : ''}${S.estrelas.has(g.carta) ? '<span class="selo estrela" aria-label="destacada">★</span>' : ''}</div>
      <div class="legenda num"><span>${g.c.s.toUpperCase()} ${esc(g.c.num)}${g.fin === 'nonfoil' ? '' : ' ' + nomeFin(g.c, g.fin)}</span><span>${dinheiro(precoDe(g.c, g.fin))}</span>${reais(g.c, g.fin, true)}</div></button>`).join('')}</div>${mais(grupos.length)}`;
}

// Tocar no coração cheio tira dos desejos. Se houver detalhes anotados, confirma antes.
async function tirarDosDesejos(nome) {
  const dele = S.desejos.filter(d => d.nome === nome);
  const anotado = dele.length > 1 || dele.some(d => d.alvo != null || d.motivo || d.deck || d.nivel === 'prioridade' || d.versao !== 'qualquer');
  if (anotado && !confirm(`Remover ${nome} dos desejos? O preço-alvo e as anotações se perdem.`)) return;
  S.desejos = S.desejos.filter(d => d.nome !== nome);
  await salvarDesejos();
  const res = ui.tela === 'busca' && $('#res');
  if (res) res.innerHTML = resultadosBusca(); else redesenhar();
  avisar(nome + ' saiu dos desejos');
}
// Coração cheio e dourado quando o nome já está nos desejos
const desejada = nome => S.desejos.some(d => d.nome === nome);
const botaoDesejar = nome => botao('desejar', desejada(nome) ? '♥ Nos desejos' : '♡ Desejar', `data-nome="${esc(nome)}"`, desejada(nome) ? 'desejada' : '');
function resultadosBusca() {
  const q = semAcento(ui.texto.trim());
  if (q.length < 2) return vazio('Tenho essa carta?', 'Digite o nome para ver quantas cópias você tem e onde estão.');
  const porNome = new Map();
  for (const l of S.lotes) {
    const c = S.cartas[l.carta];
    if (semAcento(c.n).includes(q)) porNome.set(c.n, [...(porNome.get(c.n) || []), l]);
  }
  const minhas = [...porNome].sort((a, b) => a[0].localeCompare(b[0])).slice(0, 30).map(([nome, lotes]) => `
    <h2>${esc(nome)}</h2><div class="tenho num">✓ Você tem ${copias(lotes.reduce((a, l) => a + l.q, 0))}</div>
    <ul class="lista">${lotes.map(l => { const c = S.cartas[l.carta]; return `<li><button class="item" data-a="carta" data-id="${c.id}">${arte(c)}<div><div>${esc(c.sn)}</div><div class="fraco num">${c.s.toUpperCase()} ${esc(c.num)}${l.fin === 'nonfoil' ? '' : ' · ' + nomeFin(c, l.fin)} · ${l.q}× em ${esc(S.locais[l.local]?.nome)}</div></div><span class="num">${dinheiro(precoDe(c, l.fin))}</span></button></li>`; }).join('')}</ul>
    <p class="linha">${botao('impressoes', 'Outras impressões', `data-nome="${esc(nome)}"`)}${botaoDesejar(nome)}</p>`).join('');
  let outras;
  if (!cache.nomes) outras = '<p class="fraco">O índice de nomes ainda não foi baixado. Conecte à internet uma vez.</p>';
  else {
    const achados = cache.nomes.filter(n => !porNome.has(n) && semAcento(n).includes(q)).slice(0, 12);
    outras = achados.length ? `<h2>Você não tem</h2><ul class="lista">${achados.map(n => `<li class="par"><button class="item" data-a="impressoes" data-nome="${esc(n)}"><div>${esc(n)}</div><span class="fraco">0 cópias ›</span></button>${botao('desejar', desejada(n) ? '♥' : '♡', `data-nome="${esc(n)}" aria-label="${desejada(n) ? 'Tirar dos desejos' : 'Desejar'}: ${esc(n)}"`, desejada(n) ? 'coracao desejada' : 'coracao')}</li>`).join('')}</ul>` : '';
  }
  return minhas + outras || vazio('Nada encontrado', 'Confira a grafia do nome em inglês.');
}

function listaEdicoes() {
  const q = semAcento(ui.textoEdicao || '');
  const meus = {};
  for (const l of S.lotes) (meus[S.cartas[l.carta].s] ||= new Set()).add(S.cartas[l.carta].num);
  const achadas = cache.edicoes.filter(e => !q || semAcento(e.n + ' ' + e.s).includes(q));
  return `<ul class="lista">${achadas.slice(0, ui.limite).map(e => `<li><button class="item ${meus[e.s] ? '' : 'apagado'}" data-a="edicao" data-id="${e.s}"><div><div>${esc(e.n)}</div><div class="fraco num">${e.s.toUpperCase()} · ${dataBR(e.data)}${cache.offline[e.s] ? ' · ✓ sem internet' : ''}</div></div><span class="num">${meus[e.s]?.size || 0} de ${e.total}</span></button></li>`).join('')}</ul>${mais(achadas.length) || (achadas.length ? '' : vazio('Nenhuma edição', 'Confira o nome ou o código.'))}`;
}

function listaProdutos() {
  const q = semAcento(ui.textoProduto || '');
  const achados = cache.produtos.filter(p => (!ui.tipoProduto || p.tipo === ui.tipoProduto) && (!q || semAcento(p.n + ' ' + p.s).includes(q)))
    .sort((a, b) => b.data.localeCompare(a.data));
  return `<ul class="lista">${achados.slice(0, ui.limite).map(p => `<li><button class="item" data-a="produto" data-id="${esc(p.arquivo)}"><div><div>${esc(p.n)}</div><div class="fraco num">${p.s.toUpperCase()} · ${esc(p.tipo)} · ${dataBR(p.data)}</div></div></button></li>`).join('')}</ul>${mais(achados.length) || (achados.length ? '' : vazio('Nenhum produto', 'Tente outro tipo ou nome.'))}`;
}

// Empurrando a linha para a esquerda aparece o botão de apagar (gesto em deslizar.js)
// Sempre igual ao número do cache em sw.js (há um teste para isso)
const VERSAO_APP = '31';
const LIXEIRA = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';
const deslizavel = (id, acao, bloco, chave = 'id') => `<div class="desliza">${bloco}${botao(acao, LIXEIRA, `data-${chave}="${id}" aria-label="Apagar"`, 'apagar-lado')}</div>`;

// Precons que a pessoa tem. Os criados antes desta aba não têm a marca: valem os de Commander que entraram na coleção.
function meusPrecons() {
  const antigos = new Set(S.adicoes.map(a => a.deck));
  const meus = locaisDo('deck').filter(d => d.precon || (antigos.has(d.id) && d.formato === 'commander'));
  const blocos = meus.map(d => {
    const x = resumo(S.lotes.filter(l => l.local === d.id), S.cartas), total = d.itens.reduce((a, i) => a + i.q, 0);
    return deslizavel(d.id, 'apagar-precon', `<button class="bloco" data-a="ir" data-tela="deck" data-arg="${d.id}"><span><strong>${esc(d.nome)}</strong><span class="fraco num">${x.n} de ${total} cartas no deck · ${dinheiro(x.usd)}</span><span class="fraco num">${textoReais(itensDoDeck(d))}</span></span></button>`);
  }).join('');
  return `<div class="pilha">${blocos || vazio('Nenhum precon ainda', 'Os precons que você marcar como “Tenho o precon” aparecem aqui.')}
    <div>${botao('ir', '+ Adicionar precon', 'data-tela="precons"', 'principal')}</div></div>`;
}
function listaPrecons() {
  const q = semAcento(ui.textoPrecon || '');
  const achados = cache.produtos.filter(p => p.tipo === 'Commander Deck' && (!q || semAcento(p.n + ' ' + p.s).includes(q)))
    .sort((a, b) => b.data.localeCompare(a.data));
  return `<ul class="lista">${achados.slice(0, ui.limite).map(p => `<li><button class="item" data-a="precon" data-id="${esc(p.arquivo)}"><div><div>${esc(p.n)}</div><div class="fraco num">${p.s.toUpperCase()} · ${dataBR(p.data)}</div></div></button></li>`).join('')}</ul>${mais(achados.length) || (achados.length ? '' : vazio('Nenhum precon', 'Tente outro nome ou código.'))}`;
}
// O que o botão da conferência vai fazer
function rotuloConfirmar() {
  const n = revisao.itens.filter(i => i.marcado).reduce((a, i) => a + i.q, 0);
  return revisao.soLista ? 'Criar o deck' : `Adicionar ${copias(n)}`;
}

/* ---------- desejos ---------- */
const VERSAO = { qualquer: 'Qualquer edição', foil: 'Só foil', arte: 'Só esta arte' };
const impressoesDe = nome => Object.values(S.cartas).filter(c => c.n === nome);
const edicaoNum = c => `${c.s.toUpperCase()} ${c.num}`;
// Sem consulta completa das impressões, só a "arte" (uma impressão) pode ser precificada.
const atualDe = d => (d.consultado || d.versao === 'arte' ? precoDesejo(d, impressoesDe(d.nome)) : null);
const salvarDesejos = () => salvarMeta('desejos');
const chegaram = () => [...S.desejos.filter(d => noAlvo(d, atualDe(d))), ...selados.chegaram()];

function avisoAlvo(comBotao) {
  const lista = chegaram();
  return lista.length ? `<div class="alerta"><strong>★ No preço-alvo:</strong> ${lista.map(d => esc(d.nome)).join(', ')}${comBotao ? ' ' + botao('ir', 'Ver desejos', 'data-tela="desejos"') : ''}</div>` : '';
}
function jaTenho(nome) {
  const m = new Map();
  for (const l of S.lotes) {
    const c = S.cartas[l.carta];
    if (c.n !== nome) continue;
    const onde = `${S.locais[l.local]?.tipo === 'deck' ? 'deck ' : ''}${S.locais[l.local]?.nome} (${c.s.toUpperCase()}${l.fin === 'nonfoil' ? '' : ' ' + nomeFin(c, l.fin)})`;
    m.set(onde, (m.get(onde) || 0) + l.q);
  }
  return m.size ? 'Você já tem ' + [...m].map(([onde, q]) => `${q}× em ${onde}`).join(', ') : '';
}
function precoHtml(d) {
  const agora = atualDe(d), antes = precoNaInclusao(d, S.cartas);
  if (!agora) return `<span class="fraco">${d.consultado || (d.versao === 'arte' && d.carta) ? 'sem preço hoje' : 'preço ainda não consultado'}</span>`;
  const v = variacao(antes, agora);
  const sinal = v == null ? '' : v === 0 ? '<span class="fraco">= igual</span>' : v < 0 ? `<span class="queda">▼ caiu ${-v}%</span>` : `<span class="alta">▲ subiu ${v}%</span>`;
  return `${antes ? dinheiro(antes.v) + ' → ' : ''}<strong>${dinheiro(agora.v)}</strong> ${sinal}`;
}
function desejoHtml(d) {
  const agora = atualDe(d), mostrada = S.cartas[d.carta] || S.cartas[agora?.carta];
  const barata = d.versao !== 'arte' && agora ? S.cartas[agora.carta] : null;
  const tenho = jaTenho(d.nome), dados = `data-id="${d.id}"`;
  return deslizavel(d.id, 'remover-desejo', `<div class="desejo">
    <button class="item" data-a="${mostrada ? 'carta' : 'detalhes'}" data-id="${mostrada ? mostrada.id : d.id}">${arte(mostrada || { n: d.nome })}<div><div>${esc(d.nome)}</div>
      <div class="fraco">${VERSAO[d.versao]}${d.versao === 'arte' && mostrada ? ' · ' + esc(edicaoNum(mostrada)) : ''}</div></div></button>
    <div class="num">${precoHtml(d)}</div>
    <div class="fraco num">${noAlvo(d, agora) ? '<strong class="alvo-ok">★ No alvo</strong> · ' : ''}Alvo: ${d.alvo == null ? 'não definido' : dinheiro(d.alvo)} · desde ${dataBR(d.data)}${d.fotoDe && d.fotoDe !== d.data ? ` (preço inicial de ${dataBR(d.fotoDe)})` : ''}
      ${barata ? `<br>Mais barata: ${esc(edicaoNum(barata))}${agora.fin === 'nonfoil' ? '' : ' ' + nomeFin(barata, agora.fin)}` : ''}${d.motivo ? '<br>Motivo: ' + esc(d.motivo) : ''}${d.deck ? '<br>Deck: ' + esc(d.deck) : ''}</div>
    ${tenho ? `<p class="nota">ⓘ ${esc(tenho)}</p>` : ''}
    ${parado(d) ? `<p class="nota">⏳ Parada há mais de 6 meses. Ainda quer? ${botao('ainda', 'Sim, ainda quero', dados)}</p>` : ''}
    <div class="linha">${botao('comprei', 'Comprei', dados, 'principal')}${botao('detalhes', 'Detalhes', dados)}${botao('desejo-edicoes', 'Trocar edição', dados)}
      ${botao('nivel', d.nivel === 'prioridade' ? '↓ Um dia' : '↑ Prioridade', dados)}${botao('remover-desejo', 'Remover', dados)}</div></div>`);
}

// Busca as impressões de um desejo e guarda os preços. No dia da inclusão (ou na primeira vez), tira a foto.
async function consultar(d) {
  const arte = d.versao === 'arte' && d.carta && d.consultado;
  const cartas = arte ? (await api.porIdentificadores([{ id: d.carta }])).achadas : await api.impressoes(d.nome);
  if (!cartas.length || !S.desejos.includes(d)) return;
  await salvar({ cartas });
  d.consultado = hoje();
  if (!d.foto) { d.foto = fotografar(cartas); d.fotoDe = hoje(); }
  d.carta ||= (precoDesejo(d, cartas) || { carta: cartas[0].id }).carta;
  await salvarDesejos();
}
let consultando = false;
async function atualizarDesejos(forcar = false) {
  if (consultando || !navigator.onLine) return;
  consultando = true;
  try {
    // Também pega os desejos incluídos enquanto a consulta anda
    const feitos = new Set();
    let d;
    while ((d = S.desejos.find(x => !feitos.has(x) && (forcar || x.consultado !== hoje())))) {
      feitos.add(d);
      try { await consultar(d); } catch (e) { console.error(e); }
    }
  } finally { consultando = false; }
}
// Redesenha sem tirar a pessoa do lugar nem apagar o que ela está digitando.
function redesenhar() {
  rotuloDesejos();
  if (folha.open || !['inicio', 'colecao', 'desejos', 'decks', 'deck'].includes(ui.tela) || ui.carregando) return;
  const y = scrollY; desenhar(); scrollTo(0, y);
}
function rotuloDesejos() {
  const n = chegaram().length;
  $('.abas [data-tela="desejos"]').textContent = n ? `Desejos ★${n}` : 'Desejos';
}

async function desejar(nome, carta = null) {
  const repetido = desejoRepetido(S.desejos, nome, carta);
  if (repetido) { avisar(nome + ' já está nos desejos'); return repetido; }
  const d = { id: novoId(), nome, carta, nivel: 'dia', versao: 'qualquer', alvo: null, motivo: '', deck: '', data: hoje() };
  S.desejos.push(d);
  if (!S.comecou) { S.comecou = true; await salvarMeta('comecou'); }
  if (carta) await db.gravar({ cartas: [S.cartas[carta]] });
  await salvarDesejos();
  const tenho = jaTenho(nome);
  avisar(tenho ? `Nos desejos. ${tenho}` : `${nome} nos desejos`);
  consultar(d).then(redesenhar).catch(console.error);
  return d;
}

const desejoPor = id => S.desejos.find(d => d.id === id);
const cabecaFolha = (titulo, d) => `<div class="fechar">${botao('fechar', 'Cancelar')}</div><h2 id="folha-titulo">${titulo} ${esc(d.nome)}</h2>`;
const rotuloImpressao = c => `${edicaoNum(c)} · ${c.sn}`;

function detalhesFolha(id) {
  const d = desejoPor(id);
  const cartas = impressoesDe(d.nome).sort((a, b) => a.sn.localeCompare(b.sn) || a.num.localeCompare(b.num, 'en', { numeric: true }));
  folha.innerHTML = `${cabecaFolha('Detalhes de', d)}
    ${seletor('d-nivel', 'Nível', { dia: 'Um dia', prioridade: 'Prioridade' }, d.nivel)}
    ${seletor('d-versao', 'Versão aceita', cartas.length ? VERSAO : { qualquer: VERSAO.qualquer, foil: VERSAO.foil }, d.versao)}
    ${cartas.length ? seletor('d-carta', 'Edição (escolher uma passa para “Só esta arte”)', Object.fromEntries(cartas.map(c => [c.id, rotuloImpressao(c)])), d.carta) : ''}
    ${entrada('d-alvo', 'Preço-alvo em US$ (opcional)', d.alvo == null ? '' : String(d.alvo).replace('.', ','), 'inputmode="decimal"')}
    ${entrada('d-motivo', 'Motivo (opcional)', d.motivo)}
    ${entrada('d-deck', 'Deck relacionado (opcional)', d.deck, 'list="d-decks"')}<datalist id="d-decks">${locaisDo('deck').map(k => `<option value="${esc(k.nome)}">`).join('')}</datalist>
    <p class="linha">${botao('salvar-desejo', 'Salvar', `data-id="${id}"`, 'principal')}</p>`;
  abrirFolha(); folha.scrollTop = 0;
}

function compreiFolha(id) {
  const d = desejoPor(id);
  const cartas = impressoesDe(d.nome).filter(c => d.versao !== 'arte' || c.id === d.carta).sort((a, b) => a.sn.localeCompare(b.sn));
  if (!cartas.length) return avisar('Conecte à internet uma vez para carregar as edições desta carta.');
  const op = {};
  for (const c of cartas) for (const f of c.fin) if (d.versao !== 'foil' || f !== 'nonfoil') op[c.id + '|' + f] = `${rotuloImpressao(c)} · ${nomeFin(c, f)} · ${dinheiro(precoDe(c, f))}`;
  const sugerida = precoDesejo(d, cartas);
  const atual = d.carta && S.cartas[d.carta] ? d.carta : sugerida?.carta;
  folha.innerHTML = `${cabecaFolha('Comprei', d)}
    ${seletor('c-versao', 'Qual você comprou', op, Object.keys(op).find(k => k.startsWith(atual + '|')))}
    ${entrada('c-pago', 'Valor pago por cópia (vazio = não sei; 0 = ganhei)', '', 'inputmode="decimal"')}
    ${seletor('c-moeda', 'Moeda', { BRL: 'Real (R$)', USD: 'Dólar (US$)' }, S.ajustes.moeda)}
    ${entrada('c-q', 'Quantidade', 1, 'type="number" min="1" inputmode="numeric"')}
    ${seletor('c-cond', 'Condição', COND, S.ajustes.cond)}${seletor('c-idioma', 'Idioma', IDIOMA, S.ajustes.idioma)}
    ${destinoHtml('c-local')}
    <p class="linha">${botao('confirmar-compra', 'Pôr na coleção', `data-id="${id}"`, 'principal')}</p>`;
  abrirFolha(); folha.scrollTop = 0;
}

async function confirmarCompra(id) {
  const d = desejoPor(id);
  if (!d) return;
  const [carta, fin] = $('#c-versao').value.split('|');
  const v = numeroDecimal($('#c-pago').value), moeda = $('#c-moeda').value;
  const q = Math.max(1, parseInt($('#c-q').value, 10) || 1);
  const cond = $('#c-cond').value, idioma = $('#c-idioma').value;
  // Tira o desejo antes de qualquer espera, para um toque duplo não lançar duas vezes
  S.desejos = S.desejos.filter(x => x !== d);
  const local = await destino($('#c-local').value);
  const p = precoDe(S.cartas[carta], fin);
  const novo = { carta, fin, idioma, cond, local, precoInc: p == null ? null : { v: p, moeda: 'USD' }, pago: v == null ? null : { v, moeda }, q, data: hoje() };
  S.comecou = true;
  await salvar({ gravarLotes: juntar(S.lotes, [novo]), cartas: [S.cartas[carta]], movimentos: [mov('entrada', novo, q)], meta: { desejos: S.desejos, comecou: true } });
  folha.close(); desenhar(); avisar(`${d.nome} foi para a coleção`);
}

/* ---------- desenho e navegação ---------- */
function desenhar() {
  const secao = ui.daColecao && ['precons', 'deck', 'revisao', 'precos'].includes(ui.tela) ? 'colecao' : ui.tela === 'selados' ? 'desejos' : ui.tela === 'precons' || (ui.tela === 'revisao' && revisao?.deDeck) ? 'decks' : ['busca', 'edicoes', 'edicao', 'produtos', 'revisao'].includes(ui.tela) ? 'busca' : ui.tela === 'desejos' ? 'desejos' : ['decks', 'deck'].includes(ui.tela) ? 'decks' : ui.tela === 'inicio' ? 'inicio' : 'colecao';
  for (const b of document.querySelectorAll('.abas button')) b.dataset.tela === secao ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  if (ui.carregando) tela.innerHTML = `<div aria-busy="true"><p class="centro" id="andamento">${esc(ui.carregando)}</p><div class="grade">${'<div class="osso arte"></div>'.repeat(9)}</div></div>`;
  else if (ui.erro) tela.innerHTML = vazio('Não deu certo', esc(ui.erro.msg), botao('tentar', 'Tentar de novo', '', 'principal') + botao('ir', 'Voltar à coleção', 'data-tela="colecao"'));
  else tela.innerHTML = TELAS[ui.tela]();
  rotuloDesejos();
}
function ir(nome, arg = null) {
  // Lembra se o deck ou o catálogo foi aberto pela Coleção, para o voltar levar de volta para lá
  if ((nome === 'deck' || nome === 'precons') && ui.tela === 'colecao') ui.daColecao = true;
  else if (nome === 'decks' || nome === 'colecao') ui.daColecao = false;
  if (nome === 'precos') { ui.precosTodas = false; ui.filaDe = null; }
  if (nome === 'deck' && arg !== ui.arg) { ui.curva = null; ui.destaque = semDestaque(); }
  if (nome !== ui.tela || arg !== ui.arg) { ui.limite = 60; if (nome === 'fichario') ui.f = semFiltro(); }
  Object.assign(ui, { tela: nome, arg, erro: null });
  if (folha.open) folha.close();
  scrollTo(0, 0);
  // Estas telas só podem ser desenhadas depois de a lista chegar
  if ((nome === 'produtos' || nome === 'precons') && !cache.produtos) return abrirProdutos();
  if (nome === 'edicoes' && !cache.edicoes) return abrirEdicoes();
  desenhar();
  if (nome === 'ajustes') { conferirArmazenamento(); conferirImagens().catch(console.error); }
  if (nome === 'deck') completarDeck(arg).catch(console.error);
}
// Executa algo que depende da internet, com carregando e erro.
async function tarefa(msg, fn) {
  ui.carregando = msg; ui.erro = null; desenhar();
  try { await fn(); ui.carregando = null; desenhar(); }
  catch (e) {
    console.error(e);
    ui.carregando = null;
    ui.erro = { msg: e instanceof TypeError && !navigator.onLine ? 'Sem internet. Essa parte precisa de conexão na primeira vez.' : e.message, fn: () => tarefa(msg, fn) };
    desenhar();
  }
}
const progressoTexto = t => (i, n) => { const a = $('#andamento'); if (a) a.textContent = `${t} ${i} de ${n}…`; };

async function guardado(chave, buscar) {
  let v = await db.meta(chave);
  if (!v || (navigator.onLine && Date.now() - v.em > 7 * 864e5)) {
    try { v = { em: Date.now(), dados: await buscar() }; await db.gravar({ meta: { [chave]: v } }); }
    catch (e) { if (!v) throw e; }
  }
  return v.dados;
}
const abrirEdicoes = () => tarefa('Baixando a lista de edições…', async () => { cache.edicoes = await guardado('edicoes', api.edicoes); });
const abrirProdutos = () => tarefa('Baixando a lista de produtos…', async () => { cache.produtos = await guardado('produtos', api.produtos); });

function abrirEdicao(codigo) {
  ui.tela = 'edicao'; ui.posse = 'todas'; ui.limite = 60;
  return tarefa('Baixando as cartas da edição…', async () => {
    cache.edicao = { codigo, cartas: await carregarEdicao(codigo) };
  });
}

/* ---------- carta ---------- */
/* ---------- preços em reais ---------- */
const diaCurto = d => d.slice(8, 10) + '/' + d.slice(5, 7);
// O último preço anotado, para aparecer nas listas
function reais(carta, fin, curto = false) {
  const n = notaDe(S.liga, carta, fin);
  return !n ? '' : `<div class="reais num">${dinheiro(n.v, 'BRL')}${curto ? '' : ' · ' + diaCurto(n.d)}${precoAntigo(n) ? ' · antigo' : ''}</div>`;
}
function textoReais(itens) {
  const x = somaReais(itens, S.liga, S.cartas);
  return `${x.com ? dinheiro(x.total, 'BRL') : 'R$ —'} · ${x.com} de ${x.n} com preço${x.antigas ? ` · ${x.antigas} antigo${x.antigas > 1 ? 's' : ''}` : ''}`;
}
const resumoReais = (itens, alvo) => `<p class="num resumo-reais"><span>No Brasil: ${textoReais(itens)}</span> ${botao('ir', 'Preencher preços', `data-tela="precos" data-arg="${alvo}"`)}</p>`;
// A carta do deck não tem acabamento: usa o das cópias guardadas nele, se houver
const itensDoDeck = d => d.itens.map(i => ({ carta: i.carta, q: i.q, fin: S.lotes.find(l => l.local === d.id && l.carta === i.carta)?.fin }));
function fechadoHtml(d) {
  const f = d.fechado, soma = somaReais(itensDoDeck(d), S.liga, S.cartas), faltam = soma.n - soma.com;
  const texto = !f ? '' : {
    fechado: `✓ As cartas com preço já somam ${dinheiro(soma.total - f.v, 'BRL')} a mais que o fechado. Comprar fechado sai mais em conta.`,
    separadas: `✗ Carta por carta sai ${dinheiro(f.v - soma.total, 'BRL')} mais barato que o fechado.`,
    igual: '= Dá no mesmo.',
    incompleto: `Ainda não dá para concluir: ${faltam} ${faltam === 1 ? 'carta' : 'cartas'} sem preço.`,
  }[valeFechado(soma, f.v)];
  return `<div class="quadro num"><strong>Vale a pena?</strong>
    <label class="campo-rotulo">Preço do produto fechado, em R$<input class="campo" id="k-fechado" inputmode="decimal" placeholder="R$" value="${f ? f.v.toFixed(2).replace('.', ',') : ''}"></label>
    ${f ? `<p class="fraco">visto em ${dataBR(f.d)}${precoAntigo(f) ? ' · antigo' : ''}</p><p>${texto}</p>` : '<p class="fraco">Digite para comparar com a soma das cartas separadas.</p>'}</div>`;
}
const linkLiga = c => 'https://www.ligamagic.com.br/?view=cards/card&card=' + encodeURIComponent(c.n) + '&ed=' + c.s.toUpperCase() + '&num=' + encodeURIComponent(c.num);
async function anotarLiga(id, fin, v) {
  const notas = { ...notasDe(S.liga, S.cartas[id]) };
  if (v == null) delete notas[fin]; else notas[fin] = { v, d: hoje() };
  if (Object.keys(notas).length) S.liga[id] = notas; else delete S.liga[id];
  await salvarMeta('liga');
}
// Cartas de uma seleção (um deck, um fichário ou tudo), das mais caras em dólar para as mais baratas
function paraPreencher(alvo) {
  const local = S.locais[alvo];
  const itens = local?.tipo === 'deck' ? itensDoDeck(local) : S.lotes.filter(l => alvo === '*' || l.local === alvo);
  const m = new Map();
  for (const i of itens) {
    const c = S.cartas[i.carta];
    if (!c || basico(c)) continue;
    const fin = i.fin || [...c.fin].sort((a, b) => (precoDe(c, a) ?? Infinity) - (precoDe(c, b) ?? Infinity))[0];
    const k = c.id + '|' + fin, x = m.get(k) || { c, fin, q: 0, usd: precoDe(c, fin) };
    x.q += i.q; m.set(k, x);
  }
  return [...m.values()].sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1));
}
const faltaPreco = x => { const n = notaDe(S.liga, x.c, x.fin); return !n || precoAntigo(n); };
const contagemPrecos = todos => { const n = todos.filter(faltaPreco).length; return n ? `${n} de ${todos.length} sem preço ou com preço antigo` : '✓ Todas com preço em dia'; };
// Os dois mercados lado a lado, sem converter um no outro
function precosHtml(c) {
  const notas = notasDe(S.liga, c);
  return `<h2>Preços</h2>
    <table class="mercados num">
      <thead><tr><th scope="col">Acabamento</th><th scope="col">EUA<span>US$, Scryfall</span></th><th scope="col">Brasil<span>R$</span></th></tr></thead>
      <tbody>${c.fin.map(f => {
        const n = notas[f];
        return `<tr><th scope="row">${nomeFin(c, f)}</th><td>${dinheiro(precoDe(c, f))}</td>
          <td><input class="campo" id="liga-${f}" data-liga="${f}" value="${n ? esc(n.v.toFixed(2).replace('.', ',')) : ''}" inputmode="decimal" placeholder="R$" aria-label="Preço no Brasil, ${nomeFin(c, f)}">${n ? `<span class="fraco">visto em ${dataBR(n.d)}</span>` : ''}</td></tr>`;
      }).join('')}</tbody>
    </table>`;
}
function escolherDeOnde(id, fin, lotes) {
  const c = S.cartas[id];
  folha.innerHTML = `<div class="fechar">${botao('carta', '‹ Voltar', `data-id="${id}"`)}</div><h2 id="folha-titulo">De onde tirar 1 ${esc(c.n)}?</h2>
    <p class="fraco">${nomeFin(c, fin)}</p><div class="pilha">${lotes.map(l => `<button class="bloco" data-a="menos-de" data-lote="${l.id}"><span><strong>${esc(S.locais[l.local]?.nome || '')}${l.pagina ? ', pág. ' + esc(l.pagina) : ''}</strong>
      <span class="fraco num">${l.q}× · ${IDIOMA[l.idioma] || esc(l.idioma)} · ${COND[l.cond]}</span></span></button>`).join('')}</div>`;
  folha.scrollTop = 0;
}
function abrirCarta(id) {
  const c = S.cartas[id];
  const lotes = S.lotes.filter(l => l.carta === id);
  const link = linkLiga(c);
  folha.innerHTML = `<div class="fechar">${botao('fechar', 'Fechar')}</div>
    ${arte(c, 'grande', 'img')}
    <h2 id="folha-titulo">${esc(c.n)}</h2><div class="fraco">${esc(c.sn)} · ${c.s.toUpperCase()} ${esc(c.num)}<br>${esc(c.t)}</div>
    ${precosHtml(c)}
    <div class="linha">${botao('salvar-liga', 'Salvar preço em R$', `data-id="${id}"`)}<a class="botao" href="${esc(link)}" target="_blank" rel="noopener">Ver na LigaMagic ↗</a></div>
    <h2>Minhas cópias</h2>
    ${Object.keys(FIN).filter(f => f !== 'etched' || c.fin.includes(f)).map(f => {
      const q = lotes.filter(l => l.fin === f).reduce((a, l) => a + l.q, 0), existe = c.fin.includes(f);
      return `<div class="quant"><div><div>${nomeFin(c, f)}</div>${existe ? '' : '<div class="fraco">não existe</div>'}</div>
        ${botao('menos', '−', `data-id="${id}" data-fin="${f}" aria-label="Tirar ${nomeFin(c, f)}" ${q ? '' : 'disabled'}`)}<span class="num">${q}</span>
        ${botao('um', '+', `data-id="${id}" data-fin="${f}" aria-label="Adicionar ${nomeFin(c, f)}" ${existe ? '' : 'disabled'}`)}</div>`;
    }).join('')}
    <h2>Onde está</h2>
    <ul class="lista">${lotes.map(l => `<li><div class="desliza"><div class="par"><div class="item num"><div>${l.q}× em ${esc(S.locais[l.local]?.nome)}${l.pagina ? ', pág. ' + esc(l.pagina) : ''}<div class="fraco">${nomeFin(c, l.fin)} · ${IDIOMA[l.idioma] || esc(l.idioma)} · ${COND[l.cond]}<br>
      ${l.precoInc ? 'Ao adicionar: ' + dinheiro(l.precoInc.v, l.precoInc.moeda) : 'Sem preço ao adicionar'} · ${l.pago ? 'Pago: ' + dinheiro(l.pago.v, l.pago.moeda) : 'valor pago não informado'}</div></div></div><div class="pilha">${botao('editar', 'Editar', `data-id="${l.id}"`)}${botao('lote-edicoes', 'Trocar edição', `data-id="${l.id}"`)}</div></div>${botao('apagar-lote', LIXEIRA, `data-id="${l.id}" aria-label="Apagar"`, 'apagar-lado')}</div></li>`).join('') || '<li class="item">Nenhuma cópia desta impressão</li>'}</ul>
    <div class="linha">${desejoRepetido(S.desejos, c.n, id) ? botao('detalhes', '♥ Nos desejos', `data-id="${desejoRepetido(S.desejos, c.n, id).id}"`, 'principal desejada') : botao('desejar', '♡ Desejar', `data-nome="${esc(c.n)}" data-id="${id}"`, 'principal')}${botao('estrela', S.estrelas.has(id) ? '★ Destacada' : '☆ Destacar', `data-id="${id}" aria-pressed="${S.estrelas.has(id)}"`)}${botao('por-deck', 'Pôr num deck', `data-id="${id}"`)}${botao('por-lista', 'Pôr numa lista', `data-id="${id}"`)}${botao('impressoes', 'Todas as impressões', `data-nome="${esc(c.n)}"`)}</div>`;
  abrirFolha();
}
function abrirFolha() { if (!folha.open) { folha.showModal(); folha.scrollTop = 0; } }

async function abrirImpressoes(nome) {
  folha.innerHTML = `<div class="fechar">${botao('fechar', 'Fechar')}</div><h2 id="folha-titulo">${esc(nome)}</h2><p>Procurando impressões…</p>`;
  abrirFolha();
  try {
    let cartas, semRede = false;
    try { cartas = await api.impressoes(nome); await salvar({ cartas }); }
    catch (e) {
      cartas = Object.values(S.cartas).filter(c => c.n === nome);
      if (!cartas.length) throw e;
      semRede = true;
    }
    folha.innerHTML = `<div class="fechar">${botao('fechar', 'Fechar')}</div><h2 id="folha-titulo">${esc(nome)}</h2>
      <p class="fraco">${semRede ? `Sem internet: ${cartas.length} ${cartas.length === 1 ? 'impressão guardada' : 'impressões guardadas'} no aparelho.` : `${cartas.length} impressões`}</p><ul class="lista">${cartas.map(c => {
        const q = S.lotes.filter(l => l.carta === c.id).reduce((a, l) => a + l.q, 0);
        return `<li class="par"><button class="item" data-a="carta" data-id="${c.id}">${arte(c)}<div><div>${esc(c.sn)}</div><div class="fraco num">${c.s.toUpperCase()} ${esc(c.num)} · ${dinheiro(c.usd ?? c.usdf ?? c.usde)}</div>${q ? `<div class="tenho">✓ ${q}×</div>` : ''}</div></button>${botao('mais-um', '+', `data-id="${c.id}" aria-label="Adicionar"`)}</li>`;
      }).join('')}</ul>`;
  } catch (e) {
    folha.innerHTML = `<div class="fechar">${botao('fechar', 'Fechar')}</div>${vazio('Não deu para procurar', esc(navigator.onLine ? e.message : 'Sem internet.'), botao('impressoes', 'Tentar de novo', `data-nome="${esc(nome)}"`))}`;
  }
}

function editarFolha(loteId) {
  const l = S.lotes.find(x => x.id === loteId), c = S.cartas[l.carta];
  const fin = Object.fromEntries(c.fin.map(f => [f, nomeFin(c, f)]));
  folha.innerHTML = `<div class="fechar">${botao('carta', 'Cancelar', `data-id="${l.carta}"`)}</div>
    <h2 id="folha-titulo">Editar ${esc(c.n)}</h2>
    ${l.q > 1 ? entrada('e-n', `Quantas das ${l.q} cópias mudar`, l.q, `type="number" min="1" max="${l.q}" inputmode="numeric"`) : ''}
    ${entrada('e-q', 'Quantidade do grupo editado', l.q, 'type="number" min="1" inputmode="numeric"')}
    <p class="fraco">Edição: ${esc(c.sn)} · ${esc(edicaoNum(c))}</p>
    <p>${botao('lote-edicoes', 'Trocar edição', `data-id="${l.id}"`)}</p>
    ${seletor('e-fin', 'Acabamento', fin, l.fin)}${seletor('e-idioma', 'Idioma', IDIOMA, l.idioma)}${seletor('e-cond', 'Condição', COND, l.cond)}
    ${seletor('e-local', 'Onde está', Object.fromEntries([...locaisDo('fichario').map(x => [x.id, x.nome]), ...locaisDo('deck').map(x => [x.id, 'Deck: ' + x.nome])]), l.local)}
    ${entrada('e-pagina', 'Página (opcional)', l.pagina || '', 'inputmode="numeric"')}
    ${entrada('e-pago', 'Valor pago por cópia (vazio = não sei; 0 = ganhei)', l.pago ? String(l.pago.v).replace('.', ',') : '', 'inputmode="decimal"')}
    ${seletor('e-moeda', 'Moeda do valor pago', { BRL: 'Real (R$)', USD: 'Dólar (US$)' }, l.pago?.moeda || S.ajustes.moeda)}
    <p class="linha">${botao('salvar-lote', 'Salvar', `data-id="${l.id}"`, 'principal')}${botao('apagar-lote', 'Remover este grupo', `data-id="${l.id}"`)}</p>`;
  abrirFolha(); folha.scrollTop = 0;
}

async function salvarLote(id) {
  const l = S.lotes.find(x => x.id === id), c = S.cartas[l.carta];
  const v = numeroDecimal($('#e-pago').value);
  const n = $('#e-n') ? Math.min(l.q, Math.max(1, parseInt($('#e-n').value, 10) || l.q)) : l.q;
  const q = Math.max(1, parseInt($('#e-q').value, 10) || l.q);
  const mudancas = { fin: $('#e-fin').value, idioma: $('#e-idioma').value, cond: $('#e-cond').value, local: $('#e-local').value, pagina: $('#e-pagina').value.trim(), pago: v == null ? null : { v, moeda: $('#e-moeda').value } };
  const gravar = async () => {
  // A quantidade só muda quando o grupo inteiro é editado
  const lote = q !== l.q && n === l.q ? { ...l, q } : l;
  const base = S.lotes.map(x => x.id === id ? lote : x);
  const r = editarLote(base, id, mudancas, q !== l.q && n === l.q ? q : n);
  const movimentos = [mov('edicao', { ...l, ...mudancas }, n)];
  if (lote.q !== l.q) movimentos.push(mov(lote.q > l.q ? 'entrada' : 'saida', lote, Math.abs(lote.q - l.q)));
  await salvar({ gravarLotes: r.gravar, apagar: r.apagar, movimentos });
  desenhar(); abrirCarta(l.carta);
  };
  // Outro acabamento tem outro preço: o "ao adicionar" antigo não vale mais
  const antes = l.precoInc;
  if (mudancas.fin !== l.fin && antes) {
    const p = l.data === hoje() ? precoDe(c, mudancas.fin) : null;
    mudancas.precoInc = p == null ? null : { v: p, moeda: 'USD' };
    if (p == null || p !== antes.v || antes.moeda !== 'USD') {
      const rotulo = f => nomeFin(c, f);
      return avisoPreco({
        nome: c.n, de: rotulo(l.fin), para: rotulo(mudancas.fin), antes, depois: mudancas.precoInc,
        motivo: p != null ? `Passa a valer o preço de hoje do acabamento ${esc(rotulo(mudancas.fin))}, porque ${n > 1 ? 'essas cópias entraram' : 'essa cópia entrou'} hoje.`
          : `Esse preço é do acabamento ${esc(nomeFin(l.fin))} e ficaria errado em ${esc(nomeFin(mudancas.fin))}. O app não sabe quanto o novo acabamento valia quando a carta entrou.`,
        extras: [n > 1 ? `Vale para ${copias(n)}.` : '', mudancas.pago ? `O valor pago (${dinheiro(mudancas.pago.v, mudancas.pago.moeda)}) fica como você preencheu.` : ''].filter(Boolean),
        cancelar: botao('editar', 'Voltar', `data-id="${id}"`), confirmar: gravar,
      });
    }
  }
  await gravar();
}

/* ---------- importar, exportar, backup ---------- */
function escolherArquivo(tipo) {
  const i = $('#arquivo');
  i.value = ''; i.accept = tipo === 'json' ? '.json,application/json' : '.csv,text/csv';
  i.onchange = async () => {
    const f = i.files[0];
    if (!f) return;
    try { tipo === 'json' ? await restaurar(await f.text()) : revisarArquivo(f.name, await f.text()); }
    catch (e) { console.error(e); avisar(e.message); }
  };
  i.click();
}
const assinatura = t => { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return t.length + ':' + h; };

function revisarArquivo(nome, texto) {
  const { cabecalho: cab, linhas } = lerCsv(texto);
  if (!linhas.length) throw new Error('O arquivo está vazio ou não é um CSV.');
  const mapa = mapear(cab), sig = assinatura(texto);
  importacao = { nome, cab, linhas, mapa, sig, repetido: S.adicoes.some(a => a.sig === sig), resultado: interpretar(linhas, mapa, S.ajustes.moeda) };
  ir('revisarCsv');
}

async function destino(valor) {
  if (!valor.startsWith('novo:')) return valor;
  const nome = valor.slice(5);
  return (locaisDo('fichario').find(l => l.nome === nome) || await criarLocal(nome, 'fichario')).id;
}

async function confirmarCsv() {
  const { nome, sig, resultado: { entradas } } = importacao;
  const padrao = $('#i-local').value;
  ui.tela = 'dados';
  await tarefa('Procurando as cartas…', async () => {
    const porNome = entradas.some(e => !e.edicao && e.edicaoNome)
      ? Object.fromEntries((await guardado('edicoes', api.edicoes)).map(e => [e.n.toLowerCase(), e.s])) : {};
    const ident = e => {
      const s = e.edicao || porNome[e.edicaoNome.toLowerCase()];
      return e.scryfallId ? { id: e.scryfallId } : s && e.numero ? { set: s, collector_number: e.numero } : { name: e.nome, set: s };
    };
    const chaveId = i => i.id || (i.collector_number ? i.set + '#' + i.collector_number : (i.name || '').toLowerCase() + '@' + i.set);
    const unicos = [...new Map(entradas.map(e => [chaveId(ident(e)), ident(e)])).values()];
    const { achadas } = await api.porIdentificadores(unicos, progressoTexto('Procurando as cartas:'));
    const indice = new Map();
    for (const c of achadas) for (const k of [c.id, c.s + '#' + c.num, c.n.toLowerCase() + '@' + c.s, c.n.split(' // ')[0].toLowerCase() + '@' + c.s]) indice.set(k, c);

    const idAdicao = novoId(), novos = [], usadas = new Map(), semCarta = [];
    const locaisNovos = {};
    const localPor = async (n, tipo) => locaisNovos[tipo + n] ||= locaisDo(tipo).find(l => l.nome === n) || await criarLocal(n, tipo);
    let listas = false;
    for (const e of entradas) {
      const c = indice.get(chaveId(ident(e)));
      if (!c) { semCarta.push(e); continue; }
      usadas.set(c.id, c);
      if (e.local && e.lista) {
        const l = await localPor(e.local, 'lista');
        l.itens[c.id] = (l.itens[c.id] || 0) + e.q; listas = true;
        continue;
      }
      const local = e.local ? (await localPor(e.local, 'fichario')).id : await destino(padrao);
      novos.push({ carta: c.id, fin: e.fin, idioma: e.idioma, cond: e.cond, local, precoInc: e.preco, pago: null, q: e.q, data: e.adicionado || hoje(), origem: idAdicao, marcas: e.marcas });
    }
    if (!usadas.size) throw new Error('Nenhuma carta do arquivo foi encontrada no Scryfall.');
    const total = novos.reduce((a, l) => a + l.q, 0);
    S.adicoes = [...S.adicoes, { id: idAdicao, nome: 'Importação: ' + nome, data: hoje(), copias: total, sig }];
    S.comecou = true; S.precosDe = hoje();
    await salvar({ gravarLotes: juntar(S.lotes, novos), cartas: [...usadas.values()], movimentos: novos.map(l => mov('entrada', l, l.q)), meta: { adicoes: S.adicoes, comecou: true, precosDe: S.precosDe, ...(listas ? { locais: S.locais } : {}) } });
    await registrarPrecos();
    importacao = null;
    ui.tela = 'colecao';
    avisar(`${copias(total)} importadas${semCarta.length ? `; ${semCarta.length} linhas sem carta no Scryfall` : ''}.`);
    if (semCarta.length) alert('Sem correspondência no Scryfall:\n' + semCarta.slice(0, 30).map(e => `Linha ${e.linha}: ${e.nome}`).join('\n'));
  });
}

async function baixar(nome, texto, tipo) {
  const arquivo = new File([texto], nome, { type: tipo });
  // No iPhone, a folha de compartilhar permite salvar em Arquivos
  if (navigator.canShare?.({ files: [arquivo] })) {
    try { await navigator.share({ files: [arquivo] }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(arquivo); a.download = nome;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}

function paraExportar() {
  const deListas = locaisDo('lista').flatMap(l => Object.entries(l.itens).map(([carta, q]) => ({ carta, q, fin: 'nonfoil', idioma: 'en', cond: 'near_mint', local: l.id, data: hoje() })));
  return [...S.lotes, ...deListas];
}

async function montarBackup() {
  const metas = (await db.tudo('meta')).filter(m => !/^(edicoes|produtos|nomes|edicao:)/.test(m.k));
  const usadas = new Set([...S.lotes.map(l => l.carta), ...locaisDo('lista').flatMap(l => Object.keys(l.itens)), ...locaisDo('deck').flatMap(l => l.itens.map(i => i.carta)), ...S.estrelas, ...Object.keys(S.liga), ...S.desejos.flatMap(d => [...Object.keys(d.foto || {}), ...impressoesDe(d.nome).map(c => c.id)])]);
  return JSON.stringify({ app: 'colecao-mtg', versao: 1, criado: new Date().toISOString(), lotes: S.lotes, cartas: [...usadas].map(id => S.cartas[id]).filter(Boolean), meta: Object.fromEntries(metas.map(m => [m.k, m.v])), movimentos: await db.tudo('movimentos') });
}

async function restaurar(texto) {
  let d;
  try { d = JSON.parse(texto); } catch { throw new Error('Este arquivo não é um backup válido.'); }
  const b = validarBackup(d);
  if ((S.lotes.length || S.desejos.length || Object.keys(S.locais).length) && !confirm(`Restaurar substitui tudo o que está no app (${copias(resumo(S.lotes, S.cartas).n)}, desejos e decks) pelo backup. Continuar?`)) return;
  await db.gravar({ lotes: b.lotes, cartas: b.cartas, meta: { ...b.meta, comecou: true }, movimentos: b.movimentos }, true);
  location.reload();
}

/* ---------- preços ---------- */
async function registrarPrecos() {
  // Só vale como foto do dia se os preços forem de hoje
  if (!S.lotes.length || S.precosDe !== hoje()) return;
  const precos = {};
  for (const l of S.lotes) { const c = S.cartas[l.carta]; precos[c.id] = [c.usd, c.usdf, c.usde]; }
  const foto = { total: resumo(S.lotes, S.cartas).usd, precos };
  const meta = { ['precos:' + hoje()]: foto };
  // Depois de 100 dias fica só o total, para o histórico não crescer sem limite
  const corte = diasAntes(hoje(), 100);
  S.historico = [...S.historico.filter(h => h.data !== hoje()).map(h => {
    if (h.data >= corte || !h.precos) return h;
    meta['precos:' + h.data] = { total: h.total };
    return { data: h.data, total: h.total };
  }), { data: hoje(), ...foto }];
  await db.gravar({ meta });
}
async function atualizarPrecos() {
  const ids = [...new Set([...S.lotes.map(l => l.carta), ...locaisDo('lista').flatMap(l => Object.keys(l.itens)), ...locaisDo('deck').flatMap(l => l.itens.map(i => i.carta))])];
  if (!ids.length) return;
  const { achadas } = await api.porIdentificadores(ids.map(id => ({ id })), progressoTexto('Atualizando preços:'));
  S.precosDe = hoje();
  await salvar({ cartas: achadas, meta: { precosDe: S.precosDe } });
  await registrarPrecos();
}

async function conferirArmazenamento() {
  let texto = 'Este endereço não permite pedir armazenamento persistente (precisa de https).';
  if (navigator.storage?.persist) texto = await navigator.storage.persist() ? 'Armazenamento persistente concedido pelo navegador.' : 'O navegador não garantiu o armazenamento persistente. Faça backups.';
  cache.persist = texto;
  if ($('#persist')) $('#persist').textContent = texto;
}

/* ---------- imagens sem internet ---------- */
const IMAGENS = 'imagens-v2'; // o mesmo nome usado em sw.js
let baixandoImagens = false;
function urlsImagens() {
  const ids = [...S.lotes.map(l => l.carta), ...locaisDo('lista').flatMap(l => Object.keys(l.itens)), ...locaisDo('deck').flatMap(l => l.itens.map(i => i.carta)), ...S.desejos.map(d => d.carta)];
  return [...new Set(ids.map(id => S.cartas[id]?.sm).filter(Boolean))];
}
async function imagensQueFaltam() {
  const guardadas = new Set((await (await caches.open(IMAGENS)).keys()).map(r => r.url));
  const todas = urlsImagens();
  return { todas, faltam: todas.filter(u => !guardadas.has(u)) };
}
function avisoImagens(texto) {
  cache.imagens = texto;
  if ($('#imagens')) $('#imagens').textContent = texto;
}
async function conferirImagens() {
  if (baixandoImagens) return;
  if (!window.caches) return avisoImagens('Este endereço não permite guardar imagens (precisa de https).');
  const { todas, faltam } = await imagensQueFaltam();
  avisoImagens(!todas.length ? 'Nenhuma carta com imagem ainda.' : `${todas.length - faltam.length} de ${todas.length} guardadas neste aparelho.`);
}
// Guarda as imagens que ainda faltam e devolve quantas falharam.
async function guardarImagens(urls, andamento) {
  const c = await caches.open(IMAGENS);
  const guardadas = new Set((await c.keys()).map(r => r.url));
  const faltam = urls.filter(u => !guardadas.has(u));
  let prox = 0, feitas = 0, erros = 0, seguidos = 0;
  // 6 de cada vez; desiste se a rede cair, em vez de tentar milhares de vezes
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (prox < faltam.length && seguidos < 12) {
      const u = faltam[prox++];
      try {
        const r = await fetch(u, { mode: 'cors' });
        if (!r.ok) throw new Error(r.status);
        await c.put(u, r);
        seguidos = 0;
      } catch { erros++; seguidos++; }
      andamento(++feitas, faltam.length);
    }
  }));
  return erros + faltam.length - feitas;
}
async function baixarImagens() {
  if (baixandoImagens || !window.caches) return;
  baixandoImagens = true;
  try {
    const erros = await guardarImagens(urlsImagens(), (i, n) => avisoImagens(`Baixando ${i} de ${n}… deixe o app aberto.`));
    baixandoImagens = false;
    await conferirImagens();
    if (erros) avisoImagens(`${cache.imagens} Algumas falharam: confira a internet e toque de novo.`);
  } finally { baixandoImagens = false; }
}
// Dados, preços de hoje e miniaturas de uma edição inteira
async function baixarEdicao(codigo) {
  if (!window.caches) return avisar('Este endereço não permite guardar imagens (precisa de https).');
  if (baixandoImagens) return avisar('Já há um download em andamento.');
  if (!navigator.onLine) return avisar('Precisa de internet para baixar.');
  baixandoImagens = true;
  const dizer = texto => { if (ui.tela === 'edicao' && cache.edicao?.codigo === codigo && $('#baixada')) $('#baixada').textContent = texto; };
  try {
    dizer('Baixando as cartas e os preços…');
    const cartas = await api.daEdicao(codigo);
    if (!cartas.length) throw new Error('O Scryfall não respondeu com as cartas desta edição.');
    await salvar({ cartas, meta: { ['edicao:' + codigo]: cartas.map(c => c.id) } });
    const erros = await guardarImagens([...new Set(cartas.map(c => c.sm).filter(Boolean))], (i, n) => dizer(`Baixando ${i} de ${n} imagens… deixe o app aberto.`));
    if (erros) return dizer(`Faltaram ${erros} imagens. Confira a internet e toque de novo.`);
    cache.offline[codigo] = hoje();
    await db.gravar({ meta: { ['offline:' + codigo]: hoje() } });
    if (cache.edicao?.codigo === codigo) cache.edicao.cartas = cartas;
    if (ui.tela === 'edicao' && !folha.open) { const y = scrollY; desenhar(); scrollTo(0, y); }
    avisar('Coleção disponível sem internet');
  } finally { baixandoImagens = false; }
}

/* ---------- ações ---------- */
const ACOES = {
  ir: d => ir(d.tela, d.arg || null),
  'baixar-edicao': d => baixarEdicao(d.id),
  'baixar-imagens': () => baixarImagens().catch(e => { console.error(e); avisoImagens('Não deu para baixar: pode faltar espaço no aparelho.'); }),
  periodo: d => { ui.periodo = d.k; atrasDaFolha(); },
  grafico: () => { graf.showModal(); desenharGrafico(); },
  'grafico-fechar': () => graf.close(),
  'grafico-periodo': d => { ui.grafico = d.k; desenharGrafico(); },
  async comecar() { S.comecou = true; await salvarMeta('comecou'); desenhar(); },
  vista: d => { ui.vista = d.v; desenhar(); },
  async 'novo-local'(d) {
    const nome = await perguntar(d.tipo === 'lista' ? 'Nome da lista' : 'Nome do fichário');
    if (nome) { await criarLocal(nome, d.tipo); desenhar(); }
  },
  async renomear(d) {
    const nome = await perguntar('Novo nome', S.locais[d.id].nome);
    if (!nome) return;
    const local = S.locais[d.id];
    if (local.tipo === 'deck') { for (const x of S.desejos) if (x.deck === local.nome) x.deck = nome; await salvarDesejos(); }
    local.nome = nome; await salvarMeta('locais'); desenhar();
  },
  async 'apagar-local'(d) {
    const local = S.locais[d.id];
    const dentro = S.lotes.filter(l => l.local === d.id);
    const n = resumo(dentro, S.cartas).n;
    if (!confirm(n ? `Apagar “${local.nome}” e ${copias(n)} dentro dele? As cartas saem da sua coleção. Não dá para desfazer.` : `Apagar “${local.nome}”?`)) return;
    delete S.locais[d.id];
    await salvar({ apagar: dentro.map(l => l.id), movimentos: dentro.map(l => mov('saida', l, l.q)), meta: { locais: S.locais } });
    ir('colecao');
  },
  filtro: d => { ui.f[d.k] = !ui.f[d.k]; ui.limite = 60; desenhar(); },
  cor: d => { ui.f.cor = ui.f.cor === d.k ? '' : d.k; ui.limite = 60; desenhar(); },
  limpar: () => { ui.f = semFiltro(); desenhar(); },
  ordem: d => { ui.ordem = d.k; desenhar(); },
  posse: d => { ui.posse = d.k; ui.limite = 60; desenhar(); },
  mais: () => { ui.limite += 60; const y = scrollY; desenhar(); scrollTo(0, y); },
  carta: d => abrirCarta(d.id),
  fechar: () => folha.close(),
  impressoes: d => abrirImpressoes(d.nome),
  edicao: d => abrirEdicao(d.id),
  async 'mais-um'(d) {
    await adicionar(S.cartas[d.id]);
    const y = scrollY, dentro = folha.scrollTop;
    desenhar(); scrollTo(0, y);
    if (folha.open) { const b = folha.querySelector(`[data-a="mais-um"][data-id="${d.id}"]`); if (b) b.textContent = '✓'; folha.scrollTop = dentro; }
  },
  async 'menos-de'(d) { const l = S.lotes.find(x => x.id === d.lote); if (!l) return; const { carta } = l; await retirar(l.id); atrasDaFolha(); abrirCarta(carta); },
  async um(d) { await adicionar(S.cartas[d.id], d.fin); desenhar(); abrirCarta(d.id); },
  async menos(d) {
    const lotes = S.lotes.filter(l => l.carta === d.id && l.fin === d.fin);
    if (lotes.length > 1) return escolherDeOnde(d.id, d.fin, lotes);
    await retirar(lotes[0].id); desenhar(); abrirCarta(d.id);
  },
  editar: d => editarFolha(d.id),
  'salvar-lote': d => salvarLote(d.id),
  async 'apagar-lote'(d) {
    const l = S.lotes.find(x => x.id === d.id);
    if (!confirm(`Remover ${copias(l.q)} de ${S.cartas[l.carta].n}?`)) return;
    await salvar({ apagar: [l.id], movimentos: [mov('saida', l, l.q)] });
    desenhar(); abrirCarta(l.carta);
  },
  async estrela(d) { S.estrelas.has(d.id) ? S.estrelas.delete(d.id) : S.estrelas.add(d.id); await salvarMeta('estrelas'); desenhar(); abrirCarta(d.id); },
  async 'por-lista'(d) {
    const listas = locaisDo('lista');
    folha.innerHTML = `<div class="fechar">${botao('carta', 'Cancelar', `data-id="${d.id}"`)}</div><h2 id="folha-titulo">Pôr numa lista</h2>
      <div class="pilha">${listas.map(l => botao('na-lista', esc(l.nome), `data-id="${d.id}" data-lista="${l.id}"`)).join('')}${botao('na-lista', '+ Nova lista', `data-id="${d.id}" data-lista=""`, 'principal')}</div>`;
    folha.scrollTop = 0;
  },
  async 'na-lista'(d) {
    let l = S.locais[d.lista];
    if (!l) { const nome = await perguntar('Nome da lista'); if (!nome) return; l = await criarLocal(nome, 'lista'); }
    l.itens[d.id] = (l.itens[d.id] || 0) + 1;
    await db.gravar({ meta: { locais: S.locais }, cartas: [S.cartas[d.id]] });
    desenhar(); abrirCarta(d.id); avisar('Na lista ' + l.nome);
  },
  async 'tirar-lista'(d) { delete S.locais[ui.arg].itens[d.id]; await salvarMeta('locais'); desenhar(); },
  async 'salvar-liga'(d) {
    const c = S.cartas[d.id], antigas = notasDe(S.liga, c), notas = {};
    for (const campo of folha.querySelectorAll('[data-liga]')) {
      const f = campo.dataset.liga, v = numeroDecimal(campo.value);
      // A data só muda quando o valor muda
      if (v != null) notas[f] = antigas[f]?.v === v ? antigas[f] : { v, d: hoje() };
    }
    if (Object.keys(notas).length) S.liga[d.id] = notas; else delete S.liga[d.id];
    const y = folha.scrollTop;
    await salvarMeta('liga'); atrasDaFolha(); abrirCarta(d.id); folha.scrollTop = y;
    avisar('Preço em R$ salvo');
  },
  'precos-ver': d => { ui.precosTodas = !!d.v; ui.limite = 60; desenhar(); },
  async 'preco-igual'(d) { await anotarLiga(d.id, d.fin, notaDe(S.liga, S.cartas[d.id], d.fin).v); redesenhar(); },
  'tipo-produto': d => { ui.tipoProduto = d.k; ui.limite = 60; desenhar(); },
  precon: d => ACOES.produto(d, true),
  produto(d, deDeck) {
    const p = cache.produtos.find(x => x.arquivo === d.id);
    const deck = deDeck === true;
    ui.tela = deck ? 'precons' : 'produtos';
    return tarefa('Abrindo o produto…', async () => {
      const itens = await api.produto(p.arquivo);
      const { achadas } = await api.porIdentificadores([...new Set(itens.map(i => i.id).filter(Boolean))].map(id => ({ id })), progressoTexto('Procurando as cartas:'));
      const cartas = Object.fromEntries(achadas.map(c => [c.id, c]));
      revisao = { nome: p.n, tipo: p.tipo, deDeck: deck, soLista: false, cartas, itens: itens.filter(i => cartas[i.id]), faltando: itens.filter(i => !cartas[i.id]).map(i => i.nome) };
      ui.tela = 'revisao'; scrollTo(0, 0);
    });
  },
  async 'confirmar-produto'() {
    const escolha = revisao.itens.filter(i => i.marcado);
    if (!escolha.length) return avisar('Marque ao menos uma carta.');
    const ehPrecon = revisao.tipo === 'Commander Deck';
    if (revisao.soLista) {
      const novo = await criarDeck(revisao.nome);
      for (const i of escolha.filter(i => !i.vitrine)) porNoDeck(novo, revisao.cartas[i.id], i.q, i.secao);
      await salvar({ cartas: escolha.map(i => revisao.cartas[i.id]), meta: { locais: S.locais } });
      revisao = null; ir('deck', novo.id); return avisar('Deck criado. Nada entrou na coleção.');
    }
    const idAdicao = novoId(), cond = $('#p-cond').value, idioma = $('#p-idioma').value, finGeral = $('#p-fin').value, preco = numeroDecimal($('#p-preco').value);
    const deck = revisao.deDeck || $('#p-deck').checked ? await criarDeck(revisao.nome, revisao.tipo === 'Commander Deck' ? 'commander' : 'casual') : null;
    if (deck && ehPrecon) deck.precon = true;
    // A carta de vitrine não faz parte do deck: vai para o fichário
    const local = !deck || escolha.some(i => i.vitrine) ? await destino($('#p-local').value) : null;
    const novos = escolha.map(i => {
      const c = revisao.cartas[i.id];
      const desejado = finGeral === 'produto' ? (i.foil ? 'foil' : 'nonfoil') : finGeral;
      const fin = c.fin.includes(desejado) ? desejado : c.fin[0];
      const p = precoDe(c, fin);
      if (deck && !i.vitrine) porNoDeck(deck, c, i.q, i.secao);
      return { carta: c.id, fin, idioma, cond, local: deck && !i.vitrine ? deck.id : local, precoInc: p == null ? null : { v: p, moeda: 'USD' }, pago: null, q: i.q, data: hoje(), origem: idAdicao };
    });
    const total = novos.reduce((a, l) => a + l.q, 0);
    S.adicoes = [...S.adicoes, { id: idAdicao, nome: revisao.nome, data: hoje(), copias: total, preco: preco == null ? null : { v: preco, moeda: 'BRL' }, ...(deck ? { deck: deck.id } : {}) }];
    S.comecou = true;
    await salvar({ gravarLotes: juntar(S.lotes, novos), cartas: escolha.map(i => revisao.cartas[i.id]), movimentos: novos.map(l => mov('entrada', l, l.q)), meta: { adicoes: S.adicoes, comecou: true, ...(deck ? { locais: S.locais } : {}) } });
    const abrir = revisao.deDeck; revisao = null; abrir ? ir('deck', deck.id) : ir('colecao'); avisar(`${copias(total)} adicionadas.`);
  },
  async desfazer(d) {
    const a = S.adicoes.find(x => x.id === d.id);
    const lotes = S.lotes.filter(l => l.origem === d.id);
    if (!confirm(`Desfazer “${a.nome}”? Saem ${copias(lotes.reduce((s, l) => s + l.q, 0))} da coleção.`)) return;
    S.adicoes = S.adicoes.filter(x => x.id !== d.id);
    await salvar({ apagar: lotes.map(l => l.id), movimentos: lotes.map(l => mov('saida', l, l.q)), meta: { adicoes: S.adicoes } });
    if (a.deck && S.locais[a.deck]) await apagarDeck(a.deck);
    desenhar();
  },
  arquivo: () => escolherArquivo('csv'),
  restaurar: () => escolherArquivo('json'),
  'confirmar-csv': confirmarCsv,
  async exportar(d) {
    if (!S.lotes.length) return avisar('Não há cartas para exportar.');
    const texto = d.f === 'manabox' ? exportarManaBox(paraExportar(), S.cartas, S.locais) : exportarMoxfield(S.lotes, S.cartas);
    await baixar(`colecao-${d.f}-${hoje()}.csv`, texto, 'text/csv');
  },
  async backup() {
    if (await baixar(ARQUIVO_BACKUP, await montarBackup(), 'application/json')) {
      S.ultimoBackup = hoje(); await salvarMeta('ultimoBackup'); desenhar(); avisar('Backup gerado. Confira se o arquivo foi salvo.');
    }
  },
  'atualizar-precos': () => tarefa('Atualizando preços…', async () => { await atualizarPrecos(); await atualizarDesejos(true); await selados.atualizar(); }),
  'novo-deck'() {
    folha.innerHTML = `<div class="fechar">${botao('fechar', 'Fechar')}</div><h2 id="folha-titulo">Novo deck</h2>
      <div class="pilha">${botao('deck-branco', 'Deck em branco')}${botao('ir', 'Precon de Commander', 'data-tela="precons"', 'principal')}</div>`;
    abrirFolha();
  },
  async 'deck-branco'() {
    const nome = await perguntar('Nome do deck');
    if (nome) ir('deck', (await criarDeck(nome)).id);
  },
  'apagar-precon'(d) {
    const nome = S.locais[d.id].nome, n = resumo(S.lotes.filter(l => l.local === d.id), S.cartas).n;
    folha.innerHTML = `<div class="fechar">${botao('fechar', 'Cancelar')}</div><h2 id="folha-titulo">Apagar ${esc(nome)}</h2>
      <div class="pilha">${n ? botao('precon-apagar-tudo', `Apagar o precon e ${copias(n)}`, `data-id="${d.id}"`, 'principal') : ''}
      ${botao('precon-apagar-deck', n ? 'Apagar só o deck e guardar as cartas' : 'Apagar o deck', `data-id="${d.id}"`)}</div>
      ${n ? '<p class="fraco">Apagando as cartas, elas saem da sua coleção e não dá para desfazer. Guardando, vão para o fichário.</p>' : ''}`;
    abrirFolha(); folha.scrollTop = 0;
  },
  async 'precon-apagar-deck'(d) { if (!S.locais[d.id]) return; folha.close(); await apagarDeck(d.id); desenhar(); avisar('Deck apagado'); },
  async 'precon-apagar-tudo'(d) {
    if (!S.locais[d.id]) return;
    folha.close();
    const dentro = S.lotes.filter(l => l.local === d.id), saem = new Set(dentro.map(l => l.id));
    // O registro em “Adições em bloco” só fica se ainda sobrar carta dele em outro lugar
    S.adicoes = S.adicoes.filter(a => a.deck !== d.id || S.lotes.some(l => l.origem === a.id && !saem.has(l.id)));
    delete S.locais[d.id];
    await salvar({ apagar: [...saem], movimentos: dentro.map(l => mov('saida', l, l.q)), meta: { locais: S.locais, adicoes: S.adicoes } });
    desenhar(); avisar('Precon apagado');
  },
  async 'apagar-deck'(d) {
    if (!confirm(`Apagar o deck “${S.locais[d.id].nome}”? As cópias guardadas nele voltam para o fichário.`)) return;
    await apagarDeck(d.id); ir('decks');
  },
  async 'deck-mais'(d) { itemDoDeck(d.item).q++; await salvarDecks(); atrasDaFolha(); menuDeck(d.item); },
  async 'deck-menos'(d) {
    const deck = S.locais[ui.arg], i = deck.itens.find(x => x.id === d.item);
    if (i.q === 1 && !confirm(`Tirar ${i.nome} do deck?`)) return;
    if (--i.q < 1) deck.itens = deck.itens.filter(x => x !== i);
    await salvarDecks(); atrasDaFolha();
    itemDoDeck(d.item) ? menuDeck(d.item) : folha.close();
  },
  'deck-menu': d => menuDeck(d.item),
  'deck-edicoes': d => edicoesDoDeck(d.item),
  async 'deck-trocar'(d) {
    itemDoDeck(d.item).carta = d.id;
    await salvarDecks([S.cartas[d.id]]);
    await completarDeck(ui.arg).catch(console.error);
    atrasDaFolha(); menuDeck(d.item);
  },
  async 'deck-secao'(d) {
    const deck = S.locais[ui.arg], i = itemDoDeck(d.item);
    const igual = deck.itens.find(x => x !== i && x.nome === i.nome && x.secao === d.secao);
    if (igual) { igual.q += i.q; deck.itens = deck.itens.filter(x => x !== i); } else i.secao = d.secao;
    await salvarDecks(); folha.close(); atrasDaFolha(); avisar(`${i.nome}: ${SECOES[d.secao]}`);
  },
  async 'deck-tirar'(d) {
    const deck = S.locais[ui.arg], i = itemDoDeck(d.item);
    if (!confirm(`Tirar ${i.nome} do deck?`)) return;
    deck.itens = deck.itens.filter(x => x !== i);
    await salvarDecks(); folha.close(); atrasDaFolha();
  },
  curva(d) { ui.curva = ui.curva === +d.i ? null : +d.i; atrasDaFolha(); },
  'deck-exibir': exibirFolha,
  'deck-destacar': destaqueFolha,
  destaque(d) {
    const lista = ui.destaque[d.k], v = d.k === 'custos' ? +d.v : d.v;
    ui.destaque[d.k] = lista.includes(v) ? lista.filter(x => x !== v) : [...lista, v];
    atrasDaFolha(); destaqueFolha();
  },
  'destaque-limpar'() { ui.destaque = semDestaque(); atrasDaFolha(); if (folha.open) destaqueFolha(); },
  'deck-buscar'() {
    ui.textoDeck = '';
    folha.innerHTML = `<div class="fechar">${botao('fechar', 'Pronto')}</div><h2 id="folha-titulo">Pôr no deck</h2>
      ${seletor('q-secao', 'Seção', SECOES, 'principal')}
      <input class="campo" type="search" id="q-deck" placeholder="Nome da carta (em inglês)" aria-label="Nome da carta" autocomplete="off"><div id="res-deck">${buscaDeckHtml()}</div>`;
    abrirFolha(); folha.scrollTop = 0;
  },
  async 'deck-por'(d) {
    let carta = conhecida(d.nome);
    if (!carta) {
      if (!navigator.onLine) return avisar('Sem internet: essa carta ainda não está no aparelho.');
      carta = (await api.porIdentificadores([{ name: d.nome }])).achadas[0];
      if (!carta) return avisar('Não encontrei essa carta no Scryfall.');
    }
    porNoDeck(S.locais[ui.arg], carta, 1, $('#q-secao').value);
    await salvarDecks([carta]);
    await completarDeck(ui.arg).catch(console.error);
    const y = scrollY, dentro = folha.scrollTop;
    desenhar(); scrollTo(0, y);
    $('#res-deck').innerHTML = buscaDeckHtml(); folha.scrollTop = dentro;
  },
  'deck-colar'() {
    folha.innerHTML = `<div class="fechar">${botao('fechar', 'Cancelar')}</div><h2 id="folha-titulo">Colar lista</h2>
      <p class="fraco">Uma carta por linha, como “4 Lightning Bolt”. As cartas são somadas às que já estão no deck.</p>
      <textarea class="campo area" id="l-texto" rows="10" aria-label="Lista de cartas"></textarea><p class="nota" id="l-erro" role="alert"></p>
      <p class="linha">${botao('deck-ler', 'Adicionar ao deck', '', 'principal')}</p>`;
    abrirFolha(); folha.scrollTop = 0;
  },
  'deck-ler': importarLista,
  async 'deck-desejar'() {
    const deck = S.locais[ui.arg];
    let novos = 0;
    for (const x of conferirDeck(deck, S.lotes, S.cartas, S.locais).values()) {
      if (!x.falta) continue;
      const ja = S.desejos.find(d => d.nome === x.nome);
      if (ja) { ja.deck ||= deck.nome; continue; }
      S.desejos.push({ id: novoId(), nome: x.nome, carta: x.carta, nivel: 'dia', versao: 'qualquer', alvo: null, motivo: '', deck: deck.nome, data: hoje() });
      novos++;
    }
    await salvarDesejos();
    rotuloDesejos();
    avisar(novos ? `${novos} ${novos === 1 ? 'carta foi' : 'cartas foram'} para os desejos` : 'Já estavam todas nos desejos');
    atualizarDesejos().then(redesenhar).catch(console.error);
  },
  async 'deck-guardar'() {
    const deck = S.locais[ui.arg], mover = separarParaDeck(deck, S.lotes, S.cartas, S.locais);
    const n = mover.reduce((a, x) => a + x.n, 0);
    if (!confirm(`Marcar ${copias(n)} como guardadas no deck “${deck.nome}”? Elas saem dos fichários.`)) return;
    await moverCopias(mover, deck.id); desenhar();
  },
  async 'deck-devolver'() {
    if (!confirm('Devolver as cópias deste deck aos fichários de onde saíram?')) return;
    await moverCopias(copiasDoDeck(ui.arg)); desenhar();
  },
  async 'por-deck'(d) {
    folha.innerHTML = `<div class="fechar">${botao('carta', 'Cancelar', `data-id="${d.id}"`)}</div><h2 id="folha-titulo">Pôr num deck</h2>
      <div class="pilha">${locaisDo('deck').map(k => botao('no-deck', esc(k.nome), `data-id="${d.id}" data-deck="${k.id}"`)).join('')}${botao('no-deck', '+ Novo deck', `data-id="${d.id}" data-deck=""`, 'principal')}</div>`;
    folha.scrollTop = 0;
  },
  async 'no-deck'(d) {
    let deck = S.locais[d.deck];
    if (!deck) { const nome = await perguntar('Nome do deck'); if (!nome) return; deck = await criarDeck(nome); }
    porNoDeck(deck, S.cartas[d.id]);
    await salvarDecks([S.cartas[d.id]]);
    desenhar(); abrirCarta(d.id); avisar('No deck ' + deck.nome);
  },
  async desejar(d) {
    if (!d.id && desejada(d.nome)) return tirarDosDesejos(d.nome);
    await desejar(d.nome, d.id || null);
    if (folha.open && d.id) return abrirCarta(d.id);
    // Na busca, redesenha só os resultados, para o teclado não fechar
    const res = ui.tela === 'busca' && $('#res');
    if (res) res.innerHTML = resultadosBusca(); else redesenhar();
  },
  detalhes: d => detalhesFolha(d.id),
  async 'salvar-desejo'(dados) {
    const d = desejoPor(dados.id);
    const nivel = $('#d-nivel').value;
    if (nivel === 'prioridade' && !cabeNaPrioridade([...S.desejos, ...selados.desejados()], d)) return avisar(`A prioridade já tem ${MAX_PRIORIDADE} cartas. Passe uma para “Um dia”.`);
    const mudancas = { nivel, versao: $('#d-versao').value, alvo: numeroDecimal($('#d-alvo').value), motivo: $('#d-motivo').value.trim(), deck: $('#d-deck').value.trim(), confirmado: hoje() };
    if ($('#d-carta')) mudancas.carta = $('#d-carta').value;
    const salvarDetalhes = async () => { Object.assign(d, mudancas); await salvarDesejos(); folha.close(); desenhar(); };
    if (!avisoDesejo(d, mudancas, botao('detalhes', 'Voltar', `data-id="${d.id}"`), salvarDetalhes)) await salvarDetalhes();
  },
  async nivel(dados) {
    const d = desejoPor(dados.id);
    if (d.nivel === 'dia' && !cabeNaPrioridade([...S.desejos, ...selados.desejados()], d)) return avisar(`A prioridade já tem ${MAX_PRIORIDADE} cartas. Passe uma para “Um dia”.`);
    d.nivel = d.nivel === 'dia' ? 'prioridade' : 'dia'; d.confirmado = hoje();
    await salvarDesejos(); redesenhar();
  },
  async ainda(dados) { desejoPor(dados.id).confirmado = hoje(); await salvarDesejos(); redesenhar(); },
  async 'remover-desejo'(dados) {
    const d = desejoPor(dados.id);
    if (!confirm(`Remover ${d.nome} dos desejos?`)) return;
    S.desejos = S.desejos.filter(x => x !== d); await salvarDesejos(); redesenhar();
  },
  comprei: d => compreiFolha(d.id),
  'confirmar-compra': d => confirmarCompra(d.id),
  'troca-confirmar': () => { const f = trocaPendente; trocaPendente = null; return f?.(); },
  'lote-edicoes': d => edicoesDoLote(d.id),
  'lote-trocar': d => trocarEdicaoDoLote(d.lote, d.id),
  'desejo-edicoes': d => edicoesDoDesejo(d.id),
  'desejo-trocar': d => mudarArteDoDesejo(d.desejo, { carta: d.id, versao: 'arte' }),
  'desejo-qualquer': d => mudarArteDoDesejo(d.id, { versao: 'qualquer' }),
  tentar: () => ui.erro?.fn(),
};

// Cartas de uma edição, do aparelho ou do Scryfall
async function carregarEdicao(codigo) {
  const salvas = await db.meta('edicao:' + codigo);
  let cartas = salvas?.map(id => S.cartas[id]).filter(Boolean);
  const antigas = cartas?.some(c => c.surge === undefined);
  if (cartas?.length && !(antigas && navigator.onLine)) return cartas;
  try {
    const novas = await api.daEdicao(codigo);
    if (!novas.length) throw new Error('O Scryfall não tem cartas em papel desta edição.');
    await salvar({ cartas: novas, meta: { ['edicao:' + codigo]: novas.map(c => c.id) } });
    return novas;
  } catch (e) {
    if (cartas?.length) return cartas;
    throw e;
  }
}
const selados = criarSelados({ deslizavel, S, ui, folha, db, api, salvarMeta, botao, seletor, entrada, esc, dinheiro, dataBR, vazio, cabecalho, mais, avisar, abrirFolha, redesenhar: () => redesenhar(), desenhar: () => desenhar(), ir, tarefa });
TELAS.selados = selados.tela;
Object.assign(ACOES, selados.acoes);
Object.assign(ACOES, criarScanner({
  S, db, salvar, salvarMeta, botao, chip, seletor, entrada, esc, dinheiro, arte, avisar, redesenhar: () => desenhar(), edicaoNum, FIN, nomeFin, COND, IDIOMA, locaisDo, localPadrao, mov,
  carregarEdicao, listaDeEdicoes: () => guardado('edicoes', api.edicoes),
}).acoes);

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]');
  if (!b || b.disabled) return;
  try { await ACOES[b.dataset.a](b.dataset); }
  catch (erro) { console.error(erro); avisar('Não deu certo: ' + erro.message); }
});

let digitando;
document.addEventListener('input', e => {
  if (e.target.id === 'h-texto') { ui.destaque.texto = e.target.value; return atrasDaFolha(); }
  const alvo = { q: ['texto', resultadosBusca], 'q-edicao': ['textoEdicao', listaEdicoes], 'q-produto': ['textoProduto', listaProdutos], 'q-precon': ['textoPrecon', listaPrecons], 'q-selado': ['textoSelado', () => selados.resultados()], 'filtro-texto': ['f', null], 'q-deck': ['textoDeck', buscaDeckHtml, '#res-deck'] }[e.target.id];
  if (!alvo) return;
  if (alvo[0] === 'f') ui.f.texto = e.target.value; else ui[alvo[0]] = e.target.value;
  clearTimeout(digitando);
  digitando = setTimeout(() => {
    ui.limite = 60;
    const res = $(alvo[2] || '#res');
    if (res) res.innerHTML = alvo[1] ? alvo[1]() : gradeFichario(ui.arg === '*' ? S.lotes : S.lotes.filter(l => l.local === ui.arg));
  }, 120);
});

document.addEventListener('change', async e => {
  const { id, value } = e.target;
  if (e.target.dataset.preco) {
    const v = numeroDecimal(value), c = e.target.dataset;
    // Texto que não é número não apaga o que já estava anotado
    if (value.trim() && v == null) return avisar('Digite só o valor, como 12,50.');
    await anotarLiga(c.preco, c.fin, v);
    const todos = paraPreencher(ui.arg);
    if ($('#contagem')) $('#contagem').textContent = contagemPrecos(todos);
  }
  else if (id === 'k-fechado') {
    const v = numeroDecimal(value), d = S.locais[ui.arg];
    if (value.trim() && v == null) return avisar('Digite só o valor, como 250,00.');
    if (v == null) delete d.fechado; else d.fechado = { v, d: hoje() };
    await salvarMeta('locais'); atrasDaFolha();
  }
  else if (id.startsWith('a-')) { S.ajustes[id.slice(2)] = value; await salvarMeta('ajustes'); }
  else if (id.startsWith('v-')) { S.ajustes.vista = { ...S.ajustes.vista, [id.slice(2)]: value }; await salvarMeta('ajustes'); atrasDaFolha(); }
  else if (id === 'd-carta') { $('#d-versao').value = 'arte'; }
  else if (id === 'p-modo') { revisao.soLista = value === 'lista'; desenhar(); }
  else if (id === 'h-tipo') { ui.destaque.tipo = value; atrasDaFolha(); }
  else if (id === 'h-esconder' || id === 'h-todos') { ui.destaque[id.slice(2)] = e.target.checked; atrasDaFolha(); }
  else if (id === 'k-formato') { S.locais[ui.arg].formato = value; await salvarMeta('locais'); redesenhar(); }
  else if (id.startsWith('f-')) { ui.f[id.slice(2)] = value; ui.limite = 60; desenhar(); }
  else if (id.startsWith('mapa-')) {
    value === '' ? delete importacao.mapa[id.slice(5)] : (importacao.mapa[id.slice(5)] = +value);
    importacao.resultado = interpretar(importacao.linhas, importacao.mapa, S.ajustes.moeda);
    desenhar(); $('details:last-of-type').open = true;
  } else if (e.target.dataset.item !== undefined) {
    revisao.itens[e.target.dataset.item].marcado = e.target.checked;
    $('[data-a="confirmar-produto"]').textContent = rotuloConfirmar();
  }
});
// Lembra o que estava aberto quando a tela é redesenhada
document.addEventListener('toggle', e => { const k = e.target.dataset?.gaveta; if (k) e.target.open ? ui.abertas.add(k) : ui.abertas.delete(k); }, true);
// Imagem que não carregou deixa o nome à mostra
document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);

async function verificarPrecos() {
  if (!navigator.onLine) return redesenhar();
  try { if (S.lotes.length && (S.precosDe !== hoje() || S.lotes.some(l => S.cartas[l.carta]?.surge === undefined))) await atualizarPrecos(); }
  catch (e) { console.error(e); }
  await registrarPrecos().catch(console.error);
  await selados.atualizar().catch(console.error);
  redesenhar();
  await atualizarDesejos();
  redesenhar();
}

/* ---------- início ---------- */
try {
  await carregar();
  desenhar();
  cache.nomes = await guardado('nomes', api.nomes).catch(() => null);
  if (ui.tela === 'busca' && $('#res')) $('#res').innerHTML = resultadosBusca();
  verificarPrecos();
  // No celular o app fica aberto por dias: confere de novo quando volta à frente
  document.addEventListener('visibilitychange', () => { document.hidden ? registrarPrecos().catch(console.error) : verificarPrecos(); });
} catch (e) {
  console.error(e);
  tela.innerHTML = vazio('Não deu para abrir a coleção', 'O navegador não liberou o armazenamento. Feche o modo privado e abra de novo.');
}
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(console.error);
