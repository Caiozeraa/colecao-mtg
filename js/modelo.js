// Regras de lotes, somas e filtros. Sem dependências do navegador.

export const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const hoje = (agora = new Date()) => new Date(agora.getTime() - agora.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

const chave = l => [l.carta, l.fin, l.idioma, l.cond, l.local, l.pagina || '', l.precoInc?.v, l.precoInc?.moeda, l.pago?.v, l.pago?.moeda, l.data, l.origem || '', l.veioDe || '', (l.marcas || []).join('+')].join('|');

// Junta lotes idênticos. Devolve { gravar, apagar } em relação ao conjunto informado.
export function juntar(existentes, novos) {
  const porChave = new Map(existentes.map(l => [chave(l), l]));
  const gravar = new Map();
  for (const n of novos) {
    const k = chave(n);
    const atual = porChave.get(k);
    const junto = atual ? { ...atual, q: atual.q + n.q } : { ...n, id: n.id || novoId() };
    porChave.set(k, junto);
    gravar.set(junto.id, junto);
  }
  return [...gravar.values()];
}

// Aplica mudanças em n cópias de um lote; se n for menor que o lote, divide.
export function editarLote(lotes, id, mudancas, n) {
  const lote = lotes.find(l => l.id === id);
  if (!lote) return { gravar: [], apagar: [] };
  const qtd = Math.min(Math.max(1, n ?? lote.q), lote.q);
  const resto = lotes.filter(l => l.id !== id);
  if (qtd < lote.q) {
    const sobra = { ...lote, q: lote.q - qtd };
    const novo = { ...lote, ...mudancas, q: qtd, id: undefined };
    return { gravar: [sobra, ...juntar(resto, [novo])], apagar: [] };
  }
  const mudado = { ...lote, ...mudancas, q: qtd };
  const gemeo = resto.find(l => chave(l) === chave(mudado));
  return gemeo ? { gravar: [{ ...gemeo, q: gemeo.q + qtd }], apagar: [id] } : { gravar: [mudado], apagar: [] };
}

// Lê o rodapé da carta: número de colecionador e, se aparecer, o código de uma das edições escolhidas.
// Só vale número em um formato de rodapé, para não confundir com ano ou força/resistência.
export function lerRodape(texto, codigos = []) {
  const t = String(texto).toUpperCase();
  const m = /(?<!\d)(\d{1,4}) ?\/ ?\d{2,4}(?!\d)/.exec(t)          // 123/281
    || /(?:^|\s)[CURMLTSB] ?(\d{3,4})(?!\d)/.exec(t)                // R 0123
    || /(?<!\d)(\d{3,4}) ?[CURMLTSB](?=\s|$)/.exec(t)                // 0123 R
    || /(?<![\d\/])(0\d{2,3})(?![\d\/])/.exec(t);                    // 0123
  if (!m || !+m[1]) return null;
  const set = codigos.find(c => new RegExp(`(^|[^A-Z0-9])${c.toUpperCase()}( |EN|PT|[^A-Z0-9]|$)`, 'm').test(t)) || '';
  return { num: String(+m[1]), set };
}
export const candidatas = (lido, cartas) => cartas.filter(c => c.num === lido.num && (!lido.set || c.s === lido.set));

// Quanto o nome da carta aparece no texto lido (0 a 1), tolerando letras trocadas
export function parecenca(nome, texto) {
  const limpo = s => semAcento(s).replace(/[^a-z]/g, '');
  const n = limpo(nome.split(' // ')[0]), t = limpo(texto);
  if (!n || !t) return 0;
  // Menor distância do nome a qualquer trecho do texto
  let linha = Array.from({ length: n.length + 1 }, (_, i) => i), melhor = n.length;
  for (const letra of t) {
    const nova = [0];
    for (let i = 1; i <= n.length; i++) nova[i] = Math.min(linha[i] + 1, nova[i - 1] + 1, linha[i - 1] + (n[i - 1] === letra ? 0 : 1));
    linha = nova;
    melhor = Math.min(melhor, linha[n.length]);
  }
  return 1 - melhor / n.length;
}
// Só aceita sozinho quando não há dúvida; número que o nome não confirma vira pergunta
export function decidir(lido, titulo, cartas) {
  const notas = new Map(cartas.map(c => [c, parecenca(c.n, titulo)]));
  const porNumero = lido ? candidatas(lido, cartas) : [];
  const certas = porNumero.filter(c => notas.get(c) >= 0.6);
  if (certas.length) return certas.length === 1 ? { aceita: certas[0] } : { duvida: certas };
  const maior = Math.max(0, ...notas.values());
  const porNome = maior >= 0.8 ? cartas.filter(c => notas.get(c) === maior && c.n.length >= 4) : [];
  if (porNumero.length) return { duvida: [...porNumero, ...porNome] };
  if (!porNome.length) return null;
  return porNome.length === 1 ? { aceita: porNome[0] } : { duvida: porNome };
}

export const precoDe = (carta, fin) => (carta ? (fin === 'foil' ? carta.usdf : fin === 'etched' ? carta.usde : carta.usd) : null) ?? null;

export function resumo(lotes, cartas) {
  let n = 0, usd = 0, semPreco = 0, comPago = 0;
  const pago = {};
  for (const l of lotes) {
    const p = precoDe(cartas[l.carta], l.fin);
    n += l.q;
    if (p == null) semPreco += l.q; else usd += p * l.q;
    if (l.pago) { comPago += l.q; pago[l.pago.moeda] = (pago[l.pago.moeda] || 0) + l.pago.v * l.q; }
  }
  return { n, usd: Math.round(usd * 100) / 100, semPreco, comPago, pago };
}

export const semAcento = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const TIPOS = ['Creature', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Planeswalker', 'Land', 'Battle'];

export function filtrar(lotes, cartas, f, estrelas) {
  const q = semAcento(f.texto || '').trim();
  return lotes.filter(l => {
    const c = cartas[l.carta];
    return (!f.foil || l.fin !== 'nonfoil')
      && (!f.estrela || estrelas.has(l.carta))
      && (!f.cor || (f.cor === 'I' ? !c.c.length : c.c.includes(f.cor)))
      && (!f.raridade || c.r === f.raridade)
      && (!f.tipo || c.t.includes(f.tipo))
      && (!f.edicao || c.s === f.edicao)
      && (!q || semAcento(c.n + ' ' + c.t + ' ' + (c.x || '')).includes(q));
  });
}

// Agrupa lotes por impressão e acabamento
export function agrupar(lotes, cartas) {
  const m = new Map();
  for (const l of lotes) {
    const k = l.carta + ':' + l.fin;
    const g = m.get(k) || { carta: l.carta, fin: l.fin, c: cartas[l.carta], q: 0 };
    g.q += l.q; m.set(k, g);
  }
  return [...m.values()];
}

export function ordenar(grupos, ordem) {
  const por = {
    valor: (a, b) => (precoDe(b.c, b.fin) ?? -1) - (precoDe(a.c, a.fin) ?? -1),
    nome: (a, b) => a.c.n.localeCompare(b.c.n),
    numero: (a, b) => a.c.s.localeCompare(b.c.s) || a.c.num.localeCompare(b.c.num, 'en', { numeric: true }),
  };
  return grupos.sort(por[ordem] || por.valor);
}

// Progresso da edição: cada número de colecionador conta uma vez.
export function progresso(cartasDaEdicao, lotes) {
  const tenho = new Set(lotes.map(l => l.carta));
  const numeros = new Set(cartasDaEdicao.map(c => c.num));
  const meus = new Set(cartasDaEdicao.filter(c => tenho.has(c.id)).map(c => c.num));
  return { tenho: meus.size, total: numeros.size };
}

export const diasDesde = (iso, agora = Date.now()) => (agora - Date.parse(iso)) / 864e5;
export const lembrarBackup = (temCartas, ultimo, agora) => temCartas && (!ultimo || diasDesde(ultimo, agora) > 30);

/* ---------- lista de desejos ---------- */
// Produto selado: guarda o primeiro e o último preço visto, sempre na moeda do item.
export function anotarPreco(s, v, data) {
  s.inicial ||= { v, data };
  s.ultimo = { v, data };
}
export const precoSelado = s => s.ultimo || null;
export const seladoNoAlvo = s => s.alvo != null && s.ultimo != null && s.ultimo.v <= s.alvo;
export const MAX_PRIORIDADE = 50;

// Menor preço entre as impressões que o desejo aceita.
export function precoDesejo(d, impressoes) {
  let melhor = null;
  for (const c of impressoes) {
    if (!c || (d.versao === 'arte' ? c.id !== d.carta : c.n !== d.nome || c.extra)) continue;
    for (const fin of c.fin) {
      if (d.versao === 'foil' && fin === 'nonfoil') continue;
      const v = precoDe(c, fin);
      if (v != null && (!melhor || v < melhor.v)) melhor = { v, carta: c.id, fin };
    }
  }
  return melhor;
}
// A "foto" guarda os preços de todas as impressões no dia, para comparar mesmo se a versão aceita mudar.
export const fotografar = impressoes => Object.fromEntries(impressoes.map(c => [c.id, [c.usd, c.usdf, c.usde]]));
export const precoNaInclusao = (d, cartas) => precoDesejo(d, Object.entries(d.foto || {}).map(([id, [usd, usdf, usde]]) => cartas[id] && { ...cartas[id], usd, usdf, usde }));
export const noAlvo = (d, atual) => d.alvo != null && atual != null && atual.v <= d.alvo;
export const parado = (d, agora) => diasDesde(d.confirmado || d.data, agora) > 182;
// O limite conta cartas diferentes: o mesmo nome repetido (outra arte) vale uma vez só.
export const nomesNaPrioridade = (desejos, menos) => new Set(desejos.filter(d => d.nivel === 'prioridade' && d.id !== menos).map(d => d.nome));
export function cabeNaPrioridade(desejos, d) {
  const nomes = nomesNaPrioridade(desejos, d.id);
  return nomes.has(d.nome) || nomes.size < MAX_PRIORIDADE;
}
export const desejoRepetido = (desejos, nome, carta) => desejos.find(d => d.nome === nome && (d.versao !== 'arte' || d.carta === carta));
// Variação em relação ao preço da inclusão, em porcentagem inteira.
export const variacao = (antes, agora) => (antes && agora && antes.v > 0 ? Math.round((agora.v - antes.v) / antes.v * 100) : null);

/* ---------- decks ---------- */
export const FORMATOS = { commander: 'Commander', standard: 'Standard', pioneer: 'Pioneer', modern: 'Modern', legacy: 'Legacy', pauper: 'Pauper', casual: 'Casual' };
export const SECOES = { comandante: 'Comandante', principal: 'Principal', reserva: 'Reserva' };
export const basica = c => /\bBasic\b/.test(c?.t || '');
export const terreno = c => /\bLand\b/.test((c?.t || '').split(' // ')[0]);
const GRUPOS = [['Creature', 'Criaturas'], ['Planeswalker', 'Planeswalkers'], ['Instant', 'Mágicas instantâneas'], ['Sorcery', 'Feitiços'], ['Artifact', 'Artefatos'], ['Enchantment', 'Encantamentos'], ['Battle', 'Batalhas'], ['Land', 'Terrenos']];
export const grupoTipo = c => {
  const t = (c?.t || '').split(' // ')[0];
  return t.includes('Land') && !t.includes('Creature') ? 'Terrenos' : GRUPOS.find(([k]) => t.includes(k))?.[1] || 'Outras';
};

// Lê uma lista em texto ("4 Raio", "1x Sol Ring (C21) 263", cabeçalhos de seção).
export function lerListaDeck(texto) {
  const itens = [], recusadas = [];
  let secao = 'principal';
  texto.split(/\r?\n/).forEach((bruta, i) => {
    let l = bruta.trim();
    if (!l || l.startsWith('//') || l.startsWith('#')) return;
    const titulo = l.replace(/[:\s]*(\(\d+\))?:?$/, '').toLowerCase();
    if (/^(commander|comandante)$/.test(titulo)) return (secao = 'comandante');
    if (/^(deck|mainboard|main|principal)$/.test(titulo)) return (secao = 'principal');
    if (/^(sideboard|reserva|side)$/.test(titulo)) return (secao = 'reserva');
    if (/^(maybeboard|talvez|tokens|about)$/.test(titulo)) return (secao = null);
    if (!secao || /^name\s/i.test(l)) return;
    let aqui = secao;
    if (/^SB:\s*/i.test(l)) { l = l.replace(/^SB:\s*/i, ''); aqui = 'reserva'; }
    l = l.replace(/(\s+\*[A-Za-z]+\*)+$/, '').replace(/(\s+#\S+)+$/, '').trim();
    const m = l.match(/^(?:(\d+)\s*[xX]?\s+)?(.+?)(?:\s+[([]([A-Za-z0-9]{2,6})[)\]](?:\s+(\S+))?)?$/);
    const q = m?.[1] ? +m[1] : 1;
    if (!m || q < 1 || q > 999) return recusadas.push({ linha: i + 1, texto: bruta.trim() });
    itens.push({ q, nome: m[2].trim(), edicao: (m[3] || '').toLowerCase(), num: m[4] || '', secao: aqui });
  });
  return { itens, recusadas };
}

// Curva de mana: comandante e principal, sem terrenos. Última barra é 7 ou mais.
export function curva(itens, cartas) {
  const baldes = Array(8).fill(0), permanentes = Array(8).fill(0);
  let semDado = 0, terrenos = 0, soma = 0, n = 0;
  for (const i of itens) {
    if (i.secao === 'reserva') continue;
    const c = cartas[i.carta];
    if (terreno(c)) terrenos += i.q;
    else if (c?.cmc == null) semDado += i.q;
    else {
      const b = faixaDeCusto(c);
      baldes[b] += i.q; soma += c.cmc * i.q; n += i.q;
      if (!/Instant|Sorcery/.test((c.t || '').split(' // ')[0])) permanentes[b] += i.q;
    }
  }
  return { baldes, permanentes, terrenos, semDado, media: n ? soma / n : null };
}

// Para cada nome do deck: quantas cópias estão nele, livres, presas em outro deck e quantas faltam.
export function conferirDeck(deck, lotes, cartas, locais) {
  const m = new Map();
  for (const i of deck.itens) {
    const x = m.get(i.nome) || { nome: i.nome, carta: i.carta, precisa: 0, aqui: 0, livre: 0, emOutro: {}, basica: basica(cartas[i.carta]) };
    x.precisa += i.q; m.set(i.nome, x);
  }
  for (const l of lotes) {
    const x = m.get(cartas[l.carta]?.n);
    if (!x) continue;
    if (l.local === deck.id) x.aqui += l.q;
    else if (locais[l.local]?.tipo === 'deck') x.emOutro[locais[l.local].nome] = (x.emOutro[locais[l.local].nome] || 0) + l.q;
    else x.livre += l.q;
  }
  // Terreno básico não conta como falta
  for (const x of m.values()) x.falta = x.basica ? 0 : Math.max(0, x.precisa - x.aqui - x.livre);
  return m;
}

// Quais cópias livres mover para o deck, começando pela impressão escolhida na lista.
export function separarParaDeck(deck, lotes, cartas, locais) {
  const mover = [];
  for (const x of conferirDeck(deck, lotes, cartas, locais).values()) {
    let resta = x.precisa - x.aqui;
    const livres = lotes.filter(l => cartas[l.carta]?.n === x.nome && locais[l.local]?.tipo !== 'deck')
      .sort((a, b) => (b.carta === x.carta) - (a.carta === x.carta));
    for (const l of livres) {
      if (resta <= 0) break;
      const n = Math.min(resta, l.q);
      mover.push({ id: l.id, n }); resta -= n;
    }
  }
  return mover;
}

export function avisosDeck(deck, cartas) {
  const conta = s => deck.itens.filter(i => s.includes(i.secao)).reduce((a, i) => a + i.q, 0);
  const n = conta(['comandante', 'principal']), avisos = [];
  const porNome = new Map();
  for (const i of deck.itens) porNome.set(i.nome, (porNome.get(i.nome) || 0) + i.q);
  const livre = nome => deck.itens.some(i => i.nome === nome && (basica(cartas[i.carta]) || /any number of cards named/i.test(cartas[i.carta]?.x || '')));
  const commander = deck.formato === 'commander';
  if (commander) {
    if (n !== 100) avisos.push(`Commander usa 100 cartas; este tem ${n}.`);
    if (!conta(['comandante'])) avisos.push('Nenhum comandante marcado.');
  } else if (deck.formato !== 'casual') {
    if (n < 60) avisos.push(`O mínimo são 60 cartas; este tem ${n}.`);
    if (conta(['reserva']) > 15) avisos.push('A reserva passa de 15 cartas.');
  }
  const limite = commander ? 1 : 4;
  const demais = deck.formato === 'casual' ? [] : [...porNome].filter(([nome, q]) => q > limite && !livre(nome)).map(([nome]) => nome);
  if (demais.length) avisos.push(`Mais de ${limite} ${limite === 1 ? 'cópia' : 'cópias'}: ${demais.join(', ')}.`);
  return avisos;
}

export const faixaDeCusto = c => Math.min(7, Math.floor(c?.cmc ?? 0));
// "{2}{W/U}{R}" vira ['2', 'W/U', 'R']; cartas de duas faces mantêm o "//".
export const custoMana = mc => (mc || '').match(/\{[^}]+\}|\/\//g)?.map(s => s.replace(/[{}]/g, '')) || [];

export const GRUPOS_DECK = { tipo: 'Tipo', cor: 'Cor', custo: 'Custo', raridade: 'Raridade', edicao: 'Edição', nada: 'Sem agrupar' };
export const ORDENS_DECK = { custo: 'Custo', nome: 'Nome', preco: 'Preço (maior primeiro)' };
const NOME_COR = { W: 'Branco', U: 'Azul', B: 'Preto', R: 'Vermelho', G: 'Verde' };
const NOME_RARIDADE = { mythic: 'Mítica', rare: 'Rara', uncommon: 'Incomum', common: 'Comum' };
const ORDEM_GRUPOS = {
  tipo: ['Criaturas', 'Planeswalkers', 'Mágicas instantâneas', 'Feitiços', 'Artefatos', 'Encantamentos', 'Batalhas', 'Terrenos', 'Outras'],
  cor: ['Branco', 'Azul', 'Preto', 'Vermelho', 'Verde', 'Multicolorido', 'Incolor', 'Terrenos'],
  raridade: ['Mítica', 'Rara', 'Incomum', 'Comum', 'Outra'],
  custo: ['Custo 0', 'Custo 1', 'Custo 2', 'Custo 3', 'Custo 4', 'Custo 5', 'Custo 6', 'Custo 7+', 'Terrenos'],
};

function rotuloGrupo(c, grupo) {
  if (grupo === 'tipo') return grupoTipo(c);
  if (grupo === 'cor') return terreno(c) ? 'Terrenos' : c?.c?.length > 1 ? 'Multicolorido' : NOME_COR[c?.c?.[0]] || 'Incolor';
  if (grupo === 'custo') return terreno(c) ? 'Terrenos' : 'Custo ' + (faixaDeCusto(c) === 7 ? '7+' : faixaDeCusto(c));
  if (grupo === 'raridade') return NOME_RARIDADE[c?.r] || 'Outra';
  if (grupo === 'edicao') return c?.sn || 'Outra';
  return 'Cartas';
}

// Devolve [[rótulo, itens], ...] já ordenados.
export function agruparDeck(itens, cartas, grupo = 'tipo', ordem = 'custo') {
  const preco = c => c?.usd ?? c?.usdf ?? c?.usde ?? -1;
  const por = {
    nome: () => 0,
    custo: (a, b) => (cartas[a.carta]?.cmc ?? 0) - (cartas[b.carta]?.cmc ?? 0),
    preco: (a, b) => preco(cartas[b.carta]) - preco(cartas[a.carta]),
  }[ordem] || (() => 0);
  const m = new Map();
  for (const i of [...itens].sort((a, b) => por(a, b) || a.nome.localeCompare(b.nome))) {
    const k = rotuloGrupo(cartas[i.carta], grupo);
    m.set(k, [...(m.get(k) || []), i]);
  }
  const fila = ORDEM_GRUPOS[grupo];
  return [...m].sort((a, b) => (fila ? fila.indexOf(a[0]) - fila.indexOf(b[0]) : a[0].localeCompare(b[0])));
}

export const semDestaque = () => ({ cores: [], custos: [], tipo: '', texto: '', esconder: false, todos: false });
export const temDestaque = d => !!(d.cores.length || d.custos.length || d.tipo || d.texto.trim());
// Com "todos", a carta precisa bater cada critério preenchido; sem, basta um.
export function destaca(c, d) {
  if (!c || !temDestaque(d)) return false;
  const testes = [];
  if (d.cores.length) testes.push(d.cores.some(k => (k === 'I' ? !c.c?.length : c.c?.includes(k))));
  if (d.custos.length) testes.push(!terreno(c) && c.cmc != null && d.custos.includes(faixaDeCusto(c)));
  if (d.tipo) testes.push((c.t || '').includes(d.tipo));
  if (d.texto.trim()) testes.push(semAcento(c.x || '').includes(semAcento(d.texto.trim())));
  return d.todos ? testes.every(Boolean) : testes.some(Boolean);
}

/* ---------- histórico de valor ---------- */
export const PERIODOS = { ultima: null, 7: 7, 30: 30, 90: 90 };
export const diasAntes = (iso, n) => new Date(Date.parse(iso) - n * 864e5).toISOString().slice(0, 10);
// Foto com que comparar: a última antes de hoje, ou a mais recente com pelo menos "dias" de idade
export function referencia(historico, dias, dia = hoje()) {
  const passado = historico.filter(h => h.data < dia);
  if (!passado.length) return null;
  if (dias == null) return passado[passado.length - 1];
  const alvo = diasAntes(dia, dias);
  return passado.filter(h => h.data <= alvo).pop() || passado[0];
}
// Separa o que mudou por preço do que mudou porque entraram ou saíram cartas
export function mudancas(lotes, cartas, base) {
  const atual = resumo(lotes, cartas).usd;
  const itens = new Map();
  for (const l of lotes) {
    const antigo = base.precos?.[l.carta];
    if (!antigo) continue;
    const antes = precoDe({ usd: antigo[0], usdf: antigo[1], usde: antigo[2] }, l.fin), agora = precoDe(cartas[l.carta], l.fin);
    if (antes == null || agora == null) continue;
    const k = l.carta + '|' + l.fin;
    const i = itens.get(k) || { carta: l.carta, fin: l.fin, antes, agora, q: 0 };
    i.q += l.q; itens.set(k, i);
  }
  const lista = [...itens.values()].map(i => ({ ...i, dif: Math.round((i.agora - i.antes) * i.q * 100) / 100 })).filter(i => i.dif);
  const precos = Math.round(lista.reduce((a, i) => a + i.dif, 0) * 100) / 100;
  const total = Math.round((atual - base.total) * 100) / 100;
  return {
    total, precos, cartas: Math.round((total - precos) * 100) / 100,
    pct: base.total > 0 ? total / base.total * 100 : null,
    altas: lista.filter(i => i.dif > 0).sort((a, b) => b.dif - a.dif),
    quedas: lista.filter(i => i.dif < 0).sort((a, b) => a.dif - b.dif),
  };
}

// Um backup é um arquivo de fora: antes de gravar, confere o formato e recusa código escondido nele.
// Só os campos de texto livre abaixo aceitam qualquer caractere (a tela sempre os escapa).
const TEXTO_LIVRE = new Set(['nome', 'n', 'sn', 't', 'x', 'mc', 'num', 'motivo', 'link', 'deck', 'pagina', 'idioma']);
const METAS = /^(locais|ajustes|adicoes|liga|desejos|selados|ultimoBackup|precosDe|comecou|estrelas|precos:\d{4}-\d{2}-\d{2})$/;
const PROIBIDO = /[<>"'&`]/;
const objeto = v => !!v && typeof v === 'object' && !Array.isArray(v);

function limpo(v, campo = '') {
  if (typeof v === 'string') {
    if (TEXTO_LIVRE.has(campo)) return true;
    if (campo === 'img' || campo === 'sm') return v === '' || (v.startsWith('https://cards.scryfall.io/') && !PROIBIDO.test(v.replaceAll('&', '')));
    return !PROIBIDO.test(v);
  }
  if (Array.isArray(v)) return v.every(x => limpo(x, campo));
  if (objeto(v)) return Object.entries(v).every(([k, x]) => !PROIBIDO.test(k) && k !== '__proto__' && limpo(x, k));
  return true;
}

// Devolve só o que o app conhece, ou lança um erro se o arquivo não for confiável.
export function validarBackup(d) {
  const recusar = () => { throw new Error('Este backup está danificado ou foi alterado. Nada foi restaurado.'); };
  if (!objeto(d) || d.app !== 'colecao-mtg' || d.versao !== 1 || !Array.isArray(d.lotes) || !Array.isArray(d.cartas)) throw new Error('Este arquivo não é um backup deste aplicativo.');
  const meta = Object.fromEntries(Object.entries(objeto(d.meta) ? d.meta : {}).filter(([k]) => METAS.test(k)));
  const movimentos = Array.isArray(d.movimentos) ? d.movimentos : [];
  if (![d.lotes, d.cartas, meta, movimentos].every(x => limpo(x))) recusar();
  if (!d.cartas.every(c => objeto(c) && c.id && typeof c.n === 'string' && typeof c.s === 'string' && Array.isArray(c.fin))) recusar();
  const ids = new Set(d.cartas.map(c => c.id));
  if (!d.lotes.every(l => objeto(l) && l.id && ids.has(l.carta) && Number.isInteger(l.q) && l.q > 0)) recusar();
  if (!movimentos.every(objeto)) recusar();
  if (!Object.values(meta.locais || {}).every(l => objeto(l) && (l.tipo !== 'deck' || Array.isArray(l.itens)) && (l.tipo !== 'lista' || objeto(l.itens)))) recusar();
  if (['desejos', 'selados', 'adicoes', 'estrelas'].some(k => k in meta && !Array.isArray(meta[k]))) recusar();
  return { lotes: d.lotes, cartas: d.cartas, meta, movimentos };
}

/* ---------- preços no Brasil, digitados por quem usa ---------- */
export const DIAS_PRECO_ANTIGO = 30;
// Anotações de uma carta, por acabamento. O formato antigo (um valor só) vale para o primeiro acabamento.
export const notasDe = (liga, carta) => { const n = liga[carta.id]; return !n ? {} : 'v' in n ? { [carta.fin[0]]: n } : n; };
export const precoAntigo = (nota, dia = hoje()) => nota.d < diasAntes(dia, DIAS_PRECO_ANTIGO);
// Sem acabamento definido, vale o mais barato dos anotados
export function notaDe(liga, carta, fin) {
  if (!carta) return null;
  const n = notasDe(liga, carta);
  return fin ? n[fin] || null : Object.values(n).sort((a, b) => a.v - b.v)[0] || null;
}
// Soma só o que foi digitado, e diz quantas cópias entraram na conta. Nada é convertido do dólar.
// Terrenos básicos ficam de fora, para um precon poder ficar completo.
export const basico = c => /^Basic/.test(c?.t || '');
export function somaReais(itens, liga, cartas, dia = hoje()) {
  let centavos = 0, com = 0, n = 0, antigas = 0;
  for (const i of itens) {
    if (basico(cartas[i.carta])) continue;
    n += i.q;
    const nota = notaDe(liga, cartas[i.carta], i.fin);
    if (!nota) continue;
    com += i.q; centavos += Math.round(nota.v * 100) * i.q;
    if (precoAntigo(nota, dia)) antigas += i.q;
  }
  return { total: centavos / 100, com, n, antigas };
}
// O preço fechado contra a soma das cartas separadas. Com cartas sem preço, só dá para concluir num sentido.
export function valeFechado(soma, fechado) {
  if (soma.total > fechado) return 'fechado';
  return soma.com < soma.n ? 'incompleto' : soma.total < fechado ? 'separadas' : 'igual';
}
