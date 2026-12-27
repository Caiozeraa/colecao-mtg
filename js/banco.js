// IndexedDB: cada operação grava tudo numa transação só.
const NOME = 'colecao-mtg', LOJAS = ['lotes', 'cartas', 'meta', 'movimentos'];
let db;

const pedido = r => new Promise((ok, erro) => { r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error); });
const fim = t => new Promise((ok, erro) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => erro(t.error); });

export async function abrir() {
  const r = indexedDB.open(NOME, 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('lotes', { keyPath: 'id' });
    r.result.createObjectStore('cartas', { keyPath: 'id' });
    r.result.createObjectStore('meta', { keyPath: 'k' });
    r.result.createObjectStore('movimentos', { autoIncrement: true });
  };
  db = await pedido(r);
}

export const tudo = loja => pedido(db.transaction(loja).objectStore(loja).getAll());
export const meta = async k => (await pedido(db.transaction('meta').objectStore('meta').get(k)))?.v;

export function gravar({ lotes = [], apagar = [], cartas = [], meta = {}, movimentos = [] }, limpar = false) {
  const t = db.transaction(LOJAS, 'readwrite');
  if (limpar) for (const l of LOJAS) t.objectStore(l).clear();
  for (const x of lotes) t.objectStore('lotes').put(x);
  for (const id of apagar) t.objectStore('lotes').delete(id);
  for (const x of cartas) t.objectStore('cartas').put(x);
  for (const [k, v] of Object.entries(meta)) t.objectStore('meta').put({ k, v });
  for (const x of movimentos) t.objectStore('movimentos').add(x);
  return fim(t);
}
