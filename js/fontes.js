// Scryfall (cartas e preços em US$) e MTGJSON (produtos de lista fixa).
const SF = 'https://api.scryfall.com', MJ = 'https://mtgjson.com/api/v5';
let fila = Promise.resolve();
const espera = ms => new Promise(r => setTimeout(r, ms));

// Um pedido por vez, com 500 ms entre eles.
function scryfall(caminho, corpo) {
  const p = fila.then(async () => {
    const r = await fetch(caminho.startsWith('http') ? caminho : SF + caminho, corpo
      ? { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(corpo) }
      : { headers: { Accept: 'application/json' } });
    if (r.status === 404) return { data: [], not_found: [] };
    if (!r.ok) throw new Error(r.status === 429 ? 'O Scryfall pediu uma pausa. Tente daqui a um minuto.' : 'O Scryfall respondeu ' + r.status + '.');
    return r.json();
  });
  fila = p.catch(() => {}).then(() => espera(500));
  return p;
}

export function compactar(c) {
  const face = c.card_faces?.[0] || {};
  const img = c.image_uris || face.image_uris || {};
  const n = v => (v == null ? null : +v);
  return {
    id: c.id, n: c.name, s: c.set, sn: c.set_name, num: c.collector_number, r: c.rarity,
    c: c.colors || face.colors || [], t: c.type_line || '', cmc: c.cmc ?? face.cmc ?? null, mc: c.mana_cost ?? (c.card_faces || []).map(f => f.mana_cost).filter(Boolean).join(' // '),
    x: c.oracle_text ?? (c.card_faces || []).map(f => f.oracle_text).join(' // '),
    img: img.normal || '', sm: img.small || '',
    usd: n(c.prices?.usd), usdf: n(c.prices?.usd_foil), usde: n(c.prices?.usd_etched),
    fin: c.finishes || ['nonfoil'],
    // O foil desta impressão é surge foil
    surge: !!c.promo_types?.includes('surgefoil'),
    // Fora da conta de menor preço: arte, tamanho grande, borda dourada
    extra: c.layout === 'art_series' || !!c.oversized || c.set_type === 'memorabilia' || c.border_color === 'gold',
  };
}

export async function porIdentificadores(ids, andamento = () => {}) {
  const achadas = [], faltando = [];
  for (let i = 0; i < ids.length; i += 75) {
    andamento(i, ids.length);
    const r = await scryfall('/cards/collection', { identifiers: ids.slice(i, i + 75) });
    achadas.push(...r.data.map(compactar));
    faltando.push(...(r.not_found || []));
  }
  return { achadas, faltando };
}

async function buscar(q) {
  const cartas = [];
  let url = '/cards/search?unique=prints&order=set&include_extras=true&q=' + encodeURIComponent(q);
  while (url) {
    const r = await scryfall(url);
    cartas.push(...r.data.filter(c => !c.digital).map(compactar));
    url = r.has_more ? r.next_page : null;
  }
  return cartas;
}
export const daEdicao = codigo => buscar('e:' + codigo);
export const impressoes = nome => buscar(`!"${nome.replace(/"/g, '')}"`);

export const edicoes = async () => (await scryfall('/sets')).data
  .filter(s => !s.digital && s.card_count > 0)
  .map(s => ({ s: s.code, n: s.name, data: s.released_at || '', total: s.card_count }));

export const nomes = async () => (await scryfall('/catalog/card-names')).data;

async function mtgjson(caminho) {
  const r = await fetch(MJ + caminho);
  if (!r.ok) throw new Error('O MTGJSON respondeu ' + r.status + '.');
  return (await r.json()).data;
}
export const produtos = async () => (await mtgjson('/DeckList.json')).map(d => ({ arquivo: d.fileName, n: d.name, s: d.code.toLowerCase(), data: d.releaseDate || '', tipo: d.type }));

// Gerado uma vez por dia pela rotina do repositório (rotina/selados.mjs).
export async function selados() {
  const r = await fetch('https://raw.githubusercontent.com/Caiozeraa/colecao-mtg/dados/selados.json', { cache: 'no-store' });
  if (!r.ok) throw new Error('O arquivo de selados respondeu ' + r.status + '.');
  return r.json();
}

// Junta as partes do produto (sem tokens). A carta de comandante de vitrine vem desmarcada.
export async function produto(arquivo) {
  const d = await mtgjson('/decks/' + encodeURIComponent(arquivo) + '.json');
  const itens = new Map();
  for (const [parte, marcado] of [['commander', true], ['mainBoard', true], ['sideBoard', true], ['displayCommander', false]]) {
    for (const c of d[parte] || []) {
      const id = c.identifiers?.scryfallId;
      const secao = parte === 'commander' ? 'comandante' : parte === 'sideBoard' ? 'reserva' : 'principal';
      const k = `${id || c.name}|${c.isFoil ? 1 : 0}|${marcado}|${secao}`;
      const atual = itens.get(k) || { id, nome: c.name, foil: !!c.isFoil, q: 0, marcado, vitrine: !marcado, secao };
      atual.q += c.count || 1;
      itens.set(k, atual);
    }
  }
  return [...itens.values()];
}
