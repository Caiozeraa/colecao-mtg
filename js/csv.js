// Leitura e escrita de CSV (ManaBox e Moxfield). Sem dependências do navegador.

export function lerCsv(texto) {
  if (texto.charCodeAt(0) === 0xfeff) texto = texto.slice(1);
  const primeira = texto.slice(0, texto.indexOf('\n') + 1 || texto.length);
  const sep = (primeira.match(/;/g) || []).length > (primeira.match(/,/g) || []).length ? ';' : ',';
  const linhas = [];
  let linha = [], campo = '', aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"' && campo === '') aspas = true;
    else if (c === sep) { linha.push(campo); campo = ''; }
    else if (c === '\n') { linha.push(campo); linhas.push(linha); linha = []; campo = ''; }
    else if (c !== '\r') campo += c;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  const [cabecalho = [], ...corpo] = linhas.filter(l => l.some(v => v !== ''));
  return { cabecalho: cabecalho.map(h => h.trim()), linhas: corpo };
}

export function escreverCsv(cabecalho, linhas) {
  const q = v => {
    const s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return [cabecalho, ...linhas].map(l => l.map(q).join(',')).join('\r\n') + '\r\n';
}

// Campo do app -> nomes de coluna aceitos (sem diferenciar maiúsculas)
export const CAMPOS = {
  nome: ['Name', 'Card name'],
  quantidade: ['Quantity', 'Count', 'Qty'],
  edicao: ['Set code', 'Edition', 'Set'],
  edicaoNome: ['Set name'],
  numero: ['Collector number', 'Card number'],
  scryfallId: ['Scryfall ID'],
  foil: ['Foil'],
  idioma: ['Language'],
  condicao: ['Condition'],
  preco: ['Purchase price'],
  moeda: ['Purchase price currency', 'Purchase currency'],
  local: ['Binder Name', 'Binder', 'List name'],
  tipoLocal: ['Binder Type'],
  adicionado: ['Added', 'Last Modified'],
  misprint: ['Misprint'],
  alterada: ['Altered', 'Alter'],
  assinada: ['Signed'],
  proxy: ['Proxy'],
};

export function mapear(cabecalho) {
  const baixo = cabecalho.map(h => h.toLowerCase());
  const mapa = {};
  for (const [campo, nomes] of Object.entries(CAMPOS)) {
    const i = nomes.map(n => baixo.indexOf(n.toLowerCase())).find(i => i >= 0);
    if (i !== undefined) mapa[campo] = i;
  }
  return mapa;
}

export function formato(cabecalho) {
  const h = cabecalho.map(x => x.toLowerCase());
  if (h.includes('scryfall id') || h.includes('manabox id')) return 'ManaBox';
  if (h.includes('count') && h.includes('edition')) return 'Moxfield';
  return 'outro';
}

const IDIOMAS = { english: 'en', portuguese: 'pt', 'portuguese (brazil)': 'pt', spanish: 'es', french: 'fr', german: 'de', italian: 'it', japanese: 'ja', korean: 'ko', russian: 'ru', 'chinese simplified': 'zhs', 'simplified chinese': 'zhs', 'chinese traditional': 'zht', 'traditional chinese': 'zht', phyrexian: 'ph' };
const CONDICOES = { m: 'mint', mint: 'mint', nm: 'near_mint', near_mint: 'near_mint', excellent: 'excellent', lp: 'light_played', lightly_played: 'light_played', light_played: 'light_played', good: 'good', good_lightly_played: 'light_played', mp: 'played', moderately_played: 'played', played: 'played', hp: 'poor', heavily_played: 'poor', poor: 'poor', d: 'damaged', damaged: 'damaged' };
const MOEDAS = /^[A-Z]{3}$/;

export function numeroDecimal(s) {
  let t = String(s ?? '').trim().replace(/[^\d.,-]/g, '');
  if (!t) return null;
  // O último separador é o decimal
  const v = t.lastIndexOf(','), p = t.lastIndexOf('.');
  t = v > p ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  const n = parseFloat(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// Transforma as linhas do CSV em entradas; devolve também as recusadas.
export function interpretar(linhas, mapa, moedaPadrao = 'BRL') {
  const entradas = [], recusadas = [];
  linhas.forEach((l, i) => {
    const v = campo => (mapa[campo] === undefined ? '' : String(l[mapa[campo]] ?? '').trim());
    const q = v('quantidade') === '' ? 1 : Number(v('quantidade'));
    const nome = v('nome'), numero = v('numero'), edicao = v('edicao').toLowerCase(), scryfallId = v('scryfallId');
    const motivo = !Number.isInteger(q) || q < 1 ? 'quantidade inválida'
      : !scryfallId && !(edicao && numero) && !(nome && (edicao || v('edicaoNome'))) ? 'falta identificar a edição'
      : '';
    if (motivo) return recusadas.push({ linha: i + 2, nome, motivo });
    const foil = v('foil').toLowerCase();
    const moeda = v('moeda').toUpperCase();
    const preco = numeroDecimal(v('preco'));
    const sim = c => /^(true|yes|1|proxy|altered|signed|misprint)$/i.test(v(c));
    entradas.push({
      linha: i + 2, q, nome, edicao, edicaoNome: v('edicaoNome'), numero, scryfallId,
      fin: foil === 'etched' ? 'etched' : ['foil', 'true', 'yes'].includes(foil) ? 'foil' : 'nonfoil',
      idioma: IDIOMAS[v('idioma').toLowerCase()] || v('idioma').toLowerCase() || 'en',
      cond: CONDICOES[v('condicao').toLowerCase().replace(/[ -]+/g, '_')] || 'near_mint',
      preco: preco == null ? null : { v: preco, moeda: MOEDAS.test(moeda) ? moeda : moedaPadrao },
      local: semMarca(v('local')),
      lista: v('tipoLocal').toLowerCase() === 'list',
      adicionado: /^\d{4}-\d{2}-\d{2}/.test(v('adicionado')) ? v('adicionado').slice(0, 10) : '',
      marcas: ['misprint', 'alterada', 'assinada', 'proxy'].filter(sim),
    });
  });
  return { entradas, recusadas };
}

const COND_MANABOX = { mint: 'mint', near_mint: 'near_mint', excellent: 'excellent', good: 'good', light_played: 'light_played', played: 'played', poor: 'poor', damaged: 'poor' };
const COND_MOXFIELD = { mint: 'Mint', near_mint: 'Near Mint', excellent: 'Near Mint', good: 'Good (Lightly Played)', light_played: 'Good (Lightly Played)', played: 'Played', poor: 'Heavily Played', damaged: 'Damaged' };
const NOME_IDIOMA = { en: 'English', pt: 'Portuguese', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', ja: 'Japanese', ko: 'Korean', ru: 'Russian', zhs: 'Chinese Simplified', zht: 'Chinese Traditional', ph: 'Phyrexian' };

const dinheiro = lote => lote.pago || lote.precoInc;

// Planilhas tratam como fórmula o que começa com = + - @. O apóstrofo faz o nome ser lido como texto.
const semFormula = s => (/^[=+\-@\t\r]/.test(s) ? "'" + s : s);
const semMarca = s => s.replace(/^'(?=[=+\-@])/, '');

export function exportarManaBox(lotes, cartas, locais) {
  const cab = ['Binder Name', 'Binder Type', 'Name', 'Set code', 'Set name', 'Collector number', 'Foil', 'Rarity', 'Quantity', 'ManaBox ID', 'Scryfall ID', 'Purchase price', 'Misprint', 'Altered', 'Signed', 'Condition', 'Language', 'Proxy', 'Purchase price currency', 'Added'];
  const linhas = lotes.map(l => {
    const c = cartas[l.carta], d = dinheiro(l), m = l.marcas || [];
    return [semFormula(locais[l.local]?.nome ?? ''), locais[l.local]?.tipo === 'lista' ? 'list' : 'binder', c.n, c.s.toUpperCase(), c.sn, c.num, l.fin === 'nonfoil' ? 'normal' : l.fin, c.r, l.q, '', l.carta, d ? d.v : '', m.includes('misprint'), m.includes('alterada'), m.includes('assinada'), COND_MANABOX[l.cond], l.idioma, m.includes('proxy'), d ? d.moeda : '', l.data];
  });
  return escreverCsv(cab, linhas);
}

export function exportarMoxfield(lotes, cartas) {
  const cab = ['Count', 'Tradelist Count', 'Name', 'Edition', 'Condition', 'Language', 'Foil', 'Tags', 'Last Modified', 'Collector Number', 'Alter', 'Proxy', 'Purchase Price'];
  const linhas = lotes.map(l => {
    const c = cartas[l.carta], d = dinheiro(l), m = l.marcas || [];
    return [l.q, 0, c.n, c.s, COND_MOXFIELD[l.cond], NOME_IDIOMA[l.idioma] || l.idioma, l.fin === 'nonfoil' ? '' : l.fin, '', l.data, c.num, m.includes('alterada') ? 'True' : 'False', m.includes('proxy') ? 'True' : 'False', d ? d.v : ''];
  });
  return escreverCsv(cab, linhas);
}
