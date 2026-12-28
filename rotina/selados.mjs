// Roda uma vez por dia no GitHub: junta os produtos selados de Magic e seus preços em US$ (tcgcsv.com).
// Uso: node rotina/selados.mjs <arquivo de saída>
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'https://tcgcsv.com/tcgplayer/1';
const espera = ms => new Promise(r => setTimeout(r, ms));

async function baixar(caminho, tentativa = 1) {
  await espera(150);
  const r = await fetch(BASE + caminho, { headers: { 'User-Agent': 'colecao-mtg/1.0' } });
  // Grupo sem conteúdo
  if (r.status === 404 || r.status === 403) return [];
  if (!r.ok) {
    if (tentativa < 3) { await espera(5000 * tentativa); return baixar(caminho, tentativa + 1); }
    throw new Error(caminho + ' respondeu ' + r.status);
  }
  return (await r.json()).results;
}

// Carta avulsa tem número ou raridade; o que não tem nenhum dos dois é selado.
const selado = p => !(p.extendedData || []).some(d => d.name === 'Number' || d.name === 'Rarity');

const grupos = await baixar('/groups');
if (!grupos.length) throw new Error('A lista de coleções veio vazia.');
const itens = [];
let falhas = 0;
for (const g of grupos) {
  try {
    const produtos = (await baixar(`/${g.groupId}/products`)).filter(selado);
    if (!produtos.length) continue;
    const precos = new Map();
    for (const x of await baixar(`/${g.groupId}/prices`)) {
      const v = x.marketPrice ?? x.lowPrice;
      if (v != null && !precos.has(x.productId)) precos.set(x.productId, v);
    }
    for (const p of produtos) {
      const v = precos.get(p.productId);
      if (v != null) itens.push({ i: p.productId, n: p.name, g: g.name, p: v });
    }
  } catch (e) { falhas++; console.error(e.message); }
}
// Com muita falha, é melhor manter o arquivo de ontem
if (falhas > grupos.length / 20 || itens.length < 100) throw new Error(`Coleta incompleta: ${falhas} falhas, ${itens.length} produtos.`);

const saida = process.argv[2] || 'selados.json';
fs.mkdirSync(path.dirname(path.resolve(saida)), { recursive: true });
fs.writeFileSync(saida, JSON.stringify({ em: new Date().toISOString().slice(0, 10), itens }));
console.log(`${itens.length} produtos selados de ${grupos.length} coleções; ${falhas} falhas.`);
