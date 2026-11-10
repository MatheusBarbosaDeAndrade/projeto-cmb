// Service worker da Base Territorial (PWA).
// Telas: rede primeiro, cache como reserva (abre mesmo com sinal ruim).
// API: sempre rede — dados de cadastro nunca ficam guardados no aparelho.
// A coleta offline de verdade é feita no KoboCollect/Enketo.
const CACHE = "base-territorial-v1";
const SHELL = [
  "/",
  "/inicio",
  "/login",
  "/manifest.webmanifest",
  "/icons/icone.svg",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((ks) =>
        Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (
    e.request.method !== "GET" ||
    url.origin !== location.origin ||
    url.pathname.startsWith("/api/")
  )
    return;
  e.respondWith(
    fetch(e.request)
      .then((resp) => {
        if (
          resp.ok &&
          (url.pathname.startsWith("/_next/static/") ||
            SHELL.includes(url.pathname))
        ) {
          const copia = resp.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copia));
        }
        return resp;
      })
      .catch(() =>
        caches.match(e.request).then((r) => r || caches.match("/inicio")),
      ),
  );
});
