// Guarda o aplicativo para abrir sem internet. Só funciona em https ou localhost.
const APP = 'app-v17', IMAGENS = 'imagens-v1';
const ARQUIVOS = ['./', 'index.html', 'estilo.css', 'manifest.webmanifest', 'js/app.js', 'js/banco.js', 'js/csv.js', 'js/fontes.js', 'js/modelo.js', 'tipos/Marcellus-Regular.ttf', 'tipos/InterVariable.woff2', 'tipos/OFL-Marcellus.txt', 'tipos/OFL-Inter.txt'];
self.addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting())));
// Apaga as versões antigas, para nunca abrir sem internet com código velho
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(nomes => Promise.all(nomes.filter(n => n.startsWith('app-') && n !== APP).map(n => caches.delete(n))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin) {
    // Rede primeiro, para pegar versões novas; sem rede, o que está guardado
    e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copia = r.clone(); caches.open(APP).then(c => c.put(e.request, copia)); } return r; })
      .catch(() => caches.open(APP).then(c => c.match(e.request, { ignoreSearch: true }))));
  } else if (url.hostname === 'cards.scryfall.io') {
    e.respondWith(caches.open(IMAGENS).then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { c.put(e.request, r.clone()); return r; })));
  }
});
