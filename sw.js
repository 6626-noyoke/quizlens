/**
 * QuizLens Offline Service Worker.
 * Caches the app shell so users who install via "Add to Home Screen" can
 * launch and practice completely offline while picking up updates seamlessly.
 */

const CACHE_NAME = 'quizlens-shell-v2';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './styles/tokens.css',
  './styles/app.css',
  './src/main.js',
  './src/parser/docReader.js',
  './src/parser/docxReader.js',
  './src/parser/pdfReader.js',
  './src/parser/questionParser.js',
  './src/state/store.js',
  './src/state/sampleBank.js',
  './src/ui/icons.js',
  './src/ui/refraction.js',
  './src/ui/importView.js',
  './src/ui/quizView.js',
  './src/ui/reviewView.js',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Network-first with cache fallback so updates apply immediately when online
  // and full offline usage works when disconnected.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});
