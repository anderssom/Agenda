// Guarda os arquivos do app para abrir rápido e funcionar como PWA.
// Rede primeiro (pega sempre a versão nova), cache se estiver offline.
// Os dados do Neon (outro domínio) nunca passam por aqui.
const CACHE = 'agenda-v1';
const ARQUIVOS = [
    './',
    'index.html',
    'neon.js',
    'app.js',
    'icon.svg',
    'manifest.webmanifest',
    'assets/styles.css',
    'assets/icone-192.png',
    'assets/vendor/all.min.css'
];

self.addEventListener('install', (e) => {
    e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys()
            .then((chaves) => Promise.all(chaves.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (e) => {
    const url = new URL(e.request.url);
    if (e.request.method !== 'GET' || url.origin !== location.origin) return;
    e.respondWith(
        fetch(e.request)
            .then((resp) => {
                if (resp.ok) {
                    const copia = resp.clone();
                    caches.open(CACHE).then((c) => c.put(e.request, copia));
                }
                return resp;
            })
            .catch(() => caches.match(e.request, { ignoreSearch: true }))
    );
});

// ---------- avisos ----------

self.addEventListener('push', (e) => {
    let d = {};
    try { d = e.data.json(); } catch { /* aviso sem conteúdo */ }
    e.waitUntil(self.registration.showNotification(d.titulo || 'Agenda', {
        body: d.texto || 'Você tem um compromisso hoje.',
        icon: 'assets/icone-192.png',
        lang: 'pt-BR',
        tag: d.id || 'agenda',       // o aviso novo troca o anterior do mesmo evento...
        renotify: true,              // ...mas toca de novo
        requireInteraction: true,
        vibrate: [300, 150, 300, 150, 300],
        data: { id: d.id },
        actions: d.id ? [{ action: 'feito', title: 'Feito, parar avisos' }] : []
    }));
});

self.addEventListener('notificationclick', (e) => {
    e.notification.close();
    const feito = e.action === 'feito' ? e.notification.data.id : null;
    e.waitUntil((async () => {
        const [janela] = await self.clients.matchAll({ type: 'window' });
        if (!janela) return self.clients.openWindow('./' + (feito ? '?feito=' + feito : ''));
        if (feito) janela.postMessage({ feito });
        return janela.focus();
    })());
});
