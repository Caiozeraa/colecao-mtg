// Guarda o aplicativo para abrir sem internet. Só funciona em https ou localhost.
const APP = 'app-v30', IMAGENS = 'imagens-v2', OCR = 'ocr-7.0.0';
// O leitor de texto é grande e quase não muda: fica num depósito próprio, baixado uma vez só
const LEITOR = ['ocr/tesseract.min.js', 'ocr/worker.min.js', 'ocr/tesseract-core-simd-lstm.wasm.js', 'ocr/eng.traineddata.gz'];
const ARQUIVOS = ['./', 'index.html', 'estilo.css', 'manifest.webmanifest', 'js/app.js', 'js/banco.js', 'js/csv.js', 'js/fontes.js', 'js/modelo.js', 'js/scanner.js', 'js/selados.js', 'js/deslizar.js', 'js/limpar.js', 'js/perguntar.js', 'icones/icone-180.png', 'icones/icone-192.png', 'icones/icone-512.png', 'js/leitor.js', 'tipos/Marcellus-Regular.ttf', 'tipos/InterVariable.woff2', 'tipos/OFL-Marcellus.txt', 'tipos/OFL-Inter.txt'];
self.addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(ARQUIVOS)).then(() => caches.open(OCR))
  .then(async c => Promise.all(LEITOR.map(async f => (await c.match(f)) || c.add(f)))).then(() => self.skipWaiting())));
// Apaga as versões antigas, para nunca abrir sem internet com código velho
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(nomes => Promise.all(nomes.filter(n => (n.startsWith('app-') && n !== APP) || n === 'imagens-v1').map(n => caches.delete(n))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin && url.pathname.includes('/ocr/')) {
    e.respondWith(caches.open(OCR).then(async c => (await c.match(e.request, { ignoreSearch: true })) || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; })));
  } else if (url.origin === location.origin) {
    // Rede primeiro, para pegar versões novas; sem rede, o que está guardado
    e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copia = r.clone(); caches.open(APP).then(c => c.put(e.request, copia)); } return r; })
      .catch(() => caches.open(APP).then(c => c.match(e.request, { ignoreSearch: true }))));
  } else if (url.hostname === 'cards.scryfall.io') {
    // Guarda com CORS: resposta "opaca" ocupa muito mais do espaço reservado no aparelho.
    // Sem internet, a imagem grande que falta é trocada pela miniatura guardada.
    e.respondWith(caches.open(IMAGENS).then(async c => (await c.match(url.href, { ignoreVary: true })) || fetch(url.href, { mode: 'cors' })
      .then(r => { if (r.ok) c.put(url.href, r.clone()); return r; })
      .catch(async () => (await c.match(url.href.replace('/normal/', '/small/'), { ignoreVary: true })) || Response.error())));
  }
});
