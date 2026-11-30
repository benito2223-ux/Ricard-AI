// Ricard AI — Service Worker (minimal, stable)
// Rôle : satisfaire les critères PWA installable sur Chrome/Android
// Ne jamais interférer avec le chargement de l'app

const CACHE = 'ricard-ai-v55';

// Le COFFRE USINAGE (base SPK + moteur) n'est plus un fichier du site : il est récupéré avec
// un jeton et stocké par la page dans le cache « ricard-vault-* » de CET appareil
// (hors-ligne chez Sept-Fons). Le service worker ne le précache pas et ne doit pas le purger.
const KEEP_PREFIX = 'ricard-vault';

// Install : activation immédiate
self.addEventListener('install', () => self.skipWaiting());

// Message : permet à la page de forcer le skip waiting
self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

// Activate : nettoyer les anciens caches (dont d'éventuelles anciennes copies publiques du
// moteur Usinage) + prendre le contrôle immédiatement. Le cache du coffre est conservé.
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE && !k.startsWith(KEEP_PREFIX)).map(k => caches.delete(k))))
      .then(() => self.clients.claim()) // force la prise de contrôle sans rechargement
  );
});

// Fetch : ne gérer QUE les requêtes de navigation (chargement de la page)
// Toutes les autres requêtes (API, CDN, fonts, coffre) passent directement au réseau
self.addEventListener('fetch', e => {
  // Ignorer tout ce qui n'est pas une navigation
  if (e.request.mode !== 'navigate') return;

  e.respondWith(
    fetch(e.request)
      .then(response => {
        // Mettre en cache la page pour l'accès hors-ligne
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE).then(c => c.put(e.request, clone));
        }
        return response;
      })
      .catch(() =>
        // Hors-ligne : servir la version cachée
        caches.open(CACHE).then(c => c.match('./index.html'))
      )
  );
});
