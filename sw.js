/* Service worker: guarda una copia de la app para que abra aunque el servidor local esté apagado.
   Estrategia «primero la red»: si el servidor está encendido usa los archivos nuevos (y actualiza la copia);
   si no, usa la copia guardada. Los datos NO pasan por aquí (están en el navegador). */
const CACHE = 'planificador-app';
const ARCHIVOS = [
  './', './index.html', './manifest.webmanifest', './css/estilos.css',
  './js/alimentos-base.js', './js/recetas-base.js', './js/productos.js', './js/app.js',
  './iconos/icono-192.png', './iconos/icono-512.png', './iconos/icono-mascara-512.png', './iconos/icono-180.png',
];

self.addEventListener('install', ev => {
  ev.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', ev => ev.waitUntil(self.clients.claim()));

self.addEventListener('fetch', ev => {
  const req = ev.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  ev.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const resp = await fetch(req, { cache: 'no-cache' });
      if (resp.ok) cache.put(req, resp.clone());
      return resp;
    } catch (e) {
      return (await cache.match(req, { ignoreSearch: true }))
        || (req.mode === 'navigate' && await cache.match('./index.html'))
        || Response.error();
    }
  })());
});
