/// <reference lib="webworker" />
import { clientsClaim } from "workbox-core";
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { CacheFirst } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";
import { CacheableResponsePlugin } from "workbox-cacheable-response";

/**
 * Service Worker F7 (injectManifest).
 *
 * - App shell (HTML/CSS/JS/icon) di-precache Workbox sehingga layar utama
 *   tetap terbuka cepat saat offline/3G.
 * - Navigasi `/api/*` TIDAK pernah jatuh ke app-shell HTML (denylist),
 *   respons error API asli tetap terlihat.
 * - Data master (/master/facilities|villages|icd10) memakai cache
 *   TERISOLASI `sehatkepulauan-master-v1`, bukan cache app-shell.
 */
declare let self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

self.skipWaiting();
void clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

registerRoute(
  new NavigationRoute(createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api/],
  }),
);

registerRoute(
  ({ url }) => url.pathname.startsWith("/api/v1/master/"),
  new CacheFirst({
    cacheName: "sehatkepulauan-master-v1",
    plugins: [
      new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 7 * 24 * 60 * 60 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);
