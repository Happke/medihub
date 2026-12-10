// Guarda as telas do Hub no aparelho para abrir rápido e funcionar como app.
// Dados do banco (Supabase) NUNCA são guardados aqui: sempre vêm na hora.
// Ao mudar qualquer arquivo do site, trocar a VERSAO para forçar atualização.
const VERSAO = 'hub-2026-12-10-9';
const ARQUIVOS = [
  './', 'index.html', 'estilo.css', 'app.js', 'plenario.js', 'config.js', 'manifest.webmanifest',
  'lib/supabase-2.120.0.js',
  'icones/icone.svg', 'icones/icone-192.png', 'icones/icone-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== VERSAO).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

// Primeiro tenta a internet (sempre a versão mais nova); sem internet, usa a cópia guardada.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase e bibliotecas: direto
  e.respondWith(
    fetch(req)
      .then((resp) => {
        if (resp.ok) { const copia = resp.clone(); caches.open(VERSAO).then((c) => c.put(req, copia)); }
        return resp;
      })
      .catch(() => caches.match(req).then((r) => r || caches.match('index.html')))
  );
});
