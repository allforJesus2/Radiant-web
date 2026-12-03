// Bump this version before deploying whenever you've changed any cached file
// (CSS, JS, HTML). This forces the deployed SW to reinstall and recache
// everything fresh for users. After deploying, users get the new files on
// their next page load.
// Note: on localhost the SW is a no-op (IS_DEV below), so you never need to
// bump this during local development. The deployed strategy is always
// offline/cache-first for the app shell; the network is only used to fill the
// cache on a miss (bounded by a timeout) or for cross-origin / processed
// assets. Updates are always confirmed by the user before any new files are
// downloaded and take over.
const CACHE_VERSION = 'v0b6b8313bfb5';
const CACHE_NAME = `my-cache-${CACHE_VERSION}`;

// On localhost the SW acts as a transparent pass-through — no caching, no
// interception — so every file change is visible instantly without bumping
// CACHE_VERSION. On the deployed site (any other hostname) full caching and
// offline support work as normal.
const IS_DEV = self.location.hostname === 'localhost';

// Paths relative to the service worker scope (no leading slash).
// Using scope-relative paths ensures correctness whether the site is hosted
// at the root (localhost) or a subdirectory (e.g. GitHub Pages /Radiant-web/).
const FILES_TO_CACHE = [
  'index.html',
  'nutrition.html',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable.svg',
  'icons/apple-touch-icon.png',
  'create-recipe.html',
  'charts.html',
  'settings.html',
  'profile.html',
  'notes.html',
  'meal-plan.html',
  'create-meal-plan.html',
  'sleep.html',
  'calculate-bmr.html',
  'set-activity-level.html',
  'set-macros.html',
  'set-time.html',
  'set-meal-times.html',
  'debug.html',
  'css/theme/dark-theme.css',
  'css/shell/navigation.css',
  'css/nutrition/nutrition.css',
  'css/nutrition/meal-plan.css',
  'css/nutrition/create-recipe.css',
  'css/onboarding/profile.css',
  'css/notes/notes.css',
  'css/charts/charts.css',
  'css/workout/workout-shell.css',
  'css/workout/workout.css',
  'css/workout/strength-workout.css',
  'css/workout/gzcl.css',
  'css/workout/edit-workout-routine.css',
  'fonts/caveat-latin.woff2',
  'js/core/storage.js',
  'js/core/page-shell.js',
  'js/core/menu.js',
  'js/core/install-pwa.js',
  'js/core/offline-preference.js',
  'js/core/sw-update.js',
  'js/core/sw-network-prompt.js',
  'js/core/onboarding.js',
  'js/onboarding/navigation.js',
  'js/onboarding/profile.js',
  'js/food/database-utils.js',
  'js/food/fdc-db.js',
  'js/food/fdc-search.js',
  'js/food/recipe-store.js',
  'js/food/food-emoji.js',
  'js/food/food-macros.js',
  'js/food/food-log-migrate.js',
  'js/food/food-autocomplete.js',
  'js/food/fdc-import.js',
  'js/food/usda-id-to-key.js',
  'js/food/barcode-scanner.js',
  'js/nutrition/nutrition.js',
  'js/nutrition/meal-plan.js',
  'js/nutrition/meal-plan-week.js',
  'js/nutrition/create-meal-plan.js',
  'js/nutrition/create-recipe.js',
  'js/notes/notes.js',
  'js/charts/charts.js',
  'js/settings/settings.js',
  'js/vendor/chart.min.js',
  'js/vendor/three.module.min.js',
  'vendor/zxing/index.min.js',
  'js/workout/workout-utils.js',
  'js/workout/strength-workout.js',
  'js/workout/gzcl.js',
  'js/workout/custom-workout-nav.js',
  'js/workout/workout-item-render.js',
  'js/workout/rest-timer.js',
  'js/workout/edit-workout-routine.js',
  'js/workout/workout-routine.js',
  'workout/custom-workout/workout.html',
  'workout/custom-workout/workout-routine.html',
  'workout/custom-workout/edit-workout-routine.html',
  'workout/custom-workout/set-workout-day.html',
  'workout/workout.html',
  'workout/workout-routine.html',
  'workout/edit-workout-routine.html',
  'workout/set-workout-day.html',
  'workout/strength.html',
  'workout/gzcl.html',
];

// Network requests get an AbortController timeout so a stalled connection can
// never hang a page load indefinitely. ~4s is a reasonable budget for mobile.
const FETCH_TIMEOUT_MS = 4000;

// When a request times out, the page is asked "internet seems flaky, keep
// waiting?" and the request keeps waiting until the user explicitly chooses
// "Use offline". There is no automatic fallback.
const KEEP_WAITING_TIMEOUT_MS = 0; // 0 = no timeout; wait until the user decides

// Ask the originating client whether to keep waiting for a stalled request.
// Resolves true if the user chose "Keep waiting", false if they chose "Use
// offline" or there is no client to ask. Never resolves on its own — the page
// is always responsible for answering.
function askKeepWaiting(client) {
  return new Promise((resolve) => {
    if (!client) {
      resolve(false);
      return;
    }
    const channel = new MessageChannel();
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    channel.port1.onmessage = (event) => {
      finish(!!(event.data && event.data.keepWaiting));
    };
    channel.port1.onmessageerror = () => finish(false);
    channel.port1.start();
    client.postMessage({ type: 'KEEP_WAITING_PROMPT' }, [channel.port2]);
  });
}

// Fetch with an AbortController timeout. On timeout the originating client is
// asked whether to keep waiting; the request then waits (without any timeout)
// until the user decides. If they choose "Keep waiting" the fetch is retried
// and keeps waiting indefinitely; if they choose "Use offline" (or there is no
// client) the rejection propagates so callers fall back to cache.
function fetchWithTimeout(request, client) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  return fetch(request, { signal: controller.signal })
    .catch((err) => {
      // Only the initial timeout triggers the keep-waiting prompt; a real
      // network error (offline) should fall back to cache immediately.
      if (err && err.name !== 'AbortError') throw err;
      return askKeepWaiting(client).then((keepWaiting) => {
        if (!keepWaiting) throw err;
        // Keep waiting: retry with no timeout and wait indefinitely for the
        // network to respond (or the user to reload / choose offline via a
        // subsequent prompt).
        const retryController = new AbortController();
        return fetch(request, { signal: retryController.signal });
      });
    })
    .finally(() => clearTimeout(timer));
}

// In-memory offline preference flag. Defaults to true (offline-first).
// Reset when the SW restarts, but pages push the current value via
// SET_OFFLINE_PREFERENCE on every load (see offline-preference.js).
// NOTE: this flag no longer changes page-load strategy — loads are always
// cache-first. It is retained only so the existing SET_OFFLINE_PREFERENCE
// message plumbing keeps working; background update checks are driven by the
// explicit "Check for updates" flow, not this flag.
let preferOffline = true;

// The cache the SW currently serves from. Defaults to CACHE_NAME; it is
// pointed at the previous version's cache when the user reverts.
let activeCacheName = CACHE_NAME;

// The single most recent previous-version cache kept alive for reverting,
// or null when there is nothing to revert to.
let previousCacheName = null;

// Pre-cache every app-shell file into CACHE_NAME using scope-relative URLs
// so the paths work whether the app is hosted at / or a subdirectory.
function precacheAll() {
  return caches.open(CACHE_NAME).then((cache) => {
    const scope = self.registration.scope;
    const urls = FILES_TO_CACHE.map((f) => scope + f);
    console.log('[SW] Caching', urls.length, 'files at scope:', scope);
    // addAll fetches & caches all URLs; if any fetch fails the whole
    // install fails (no silent swallowing) so we know when it breaks.
    return cache.addAll(urls);
  });
}

// Install: on first-ever install, pre-cache everything and take control.
// On an update, install only — do NOT pre-cache and do NOT skipWaiting.
// The new worker waits until the user confirms in the page, which posts
// skipWaiting; only then are the new files downloaded and taken over.
// On localhost (IS_DEV) skip pre-caching entirely — just activate immediately.
self.addEventListener('install', (event) => {
  if (IS_DEV) {
    console.log('[SW] Dev mode — skipping cache install');
    self.skipWaiting();
    return;
  }
  if (!self.registration.active) {
    event.waitUntil(
      precacheAll().then(() => {
        console.log('[SW] Install complete, skipping waiting');
        return self.skipWaiting();
      })
      // No .catch() here — let install fail loudly if caching fails so it
      // is visible in DevTools instead of silently serving an empty cache.
    );
  }
});

// Activate: remove stale caches and claim all open tabs immediately. Keep
// CACHE_NAME plus the single most recent other cache (for reverting) and
// delete everything older.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((cacheNames) => {
        const others = cacheNames.filter((name) => name !== CACHE_NAME);
        // caches.keys() returns names in creation order, so the last other
        // cache is the most recent previous version.
        previousCacheName = others.length > 0 ? others[others.length - 1] : null;
        const toDelete = others.filter((name) => name !== previousCacheName);
        return Promise.all(
          toDelete.map((name) => {
            console.log('[SW] Removing old cache:', name);
            return caches.delete(name);
          })
        );
      }),
    ])
  );
});

// Reply to GET_VERSION_INFO / REVERT / USE_LATEST on the caller's port.
function replyVersionInfo(port) {
  port.postMessage({
    version: CACHE_VERSION,
    previousCacheName: previousCacheName,
    activeCacheName: activeCacheName,
    hasPrevious: !!previousCacheName,
  });
}

// Messages from pages.
self.addEventListener('message', (event) => {
  if (!event.data) return;

  // Update in-memory preference when the page pushes a new value.
  if (event.data.type === 'SET_OFFLINE_PREFERENCE') {
    preferOffline = !!event.data.preferOffline;
    console.log('[SW] preferOffline set to', preferOffline);
    return;
  }

  // Restore the persisted reverted cache (SET_ACTIVE_CACHE re-pushed on every
  // page load). Validate the name still exists; otherwise fall back to latest.
  if (event.data.type === 'SET_ACTIVE_CACHE') {
    const name = event.data.cacheName;
    if (name && typeof name === 'string') {
      caches.keys().then((keys) => {
        activeCacheName = keys.indexOf(name) !== -1 ? name : CACHE_NAME;
        console.log('[SW] activeCacheName set to', activeCacheName);
      });
    } else {
      activeCacheName = CACHE_NAME;
    }
    return;
  }

  // Support both string and object forms of skipWaiting. On a confirmed
  // update the new CACHE_NAME has no entries yet — download them now, then
  // take over.
  if (event.data === 'skipWaiting' || event.data.type === 'skipWaiting') {
    event.waitUntil(
      caches.open(CACHE_NAME).then((cache) =>
        cache.keys().then((keys) => {
          if (keys.length > 0) return null;
          return precacheAll();
        })
      ).then(() => {
        self.skipWaiting();
      })
    );
    return;
  }

  const port = event.ports && event.ports[0];
  if (!port) return;

  if (event.data.type === 'GET_VERSION_INFO') {
    replyVersionInfo(port);
    return;
  }

  if (event.data.type === 'REVERT') {
    if (previousCacheName) {
      activeCacheName = previousCacheName;
      console.log('[SW] Reverted to cache:', activeCacheName);
    }
    replyVersionInfo(port);
    return;
  }

  if (event.data.type === 'USE_LATEST') {
    activeCacheName = CACHE_NAME;
    console.log('[SW] Using latest cache:', activeCacheName);
    replyVersionInfo(port);
    return;
  }
});

// Fetch: the app shell is always served cache-first so the app loads
// regardless of network availability. Network is only ever used to fill the
// cache on a miss, or for cross-origin / /assets/processed/ requests that are
// not part of the precached shell. Every network call is bounded by a timeout
// and falls back to cache so a flaky connection can never stall a load.
//   reverted (activeCacheName !== CACHE_NAME) → cache-first from the previous
//     version's cache; network responses are never written into it.
//   same-origin shell → cache-first (ignore preferOffline for loading)
//   cross-origin / /assets/processed/ → cache-first, then network with
//     timeout, then cached fallback
// On localhost (IS_DEV) all requests pass straight through to the network.
self.addEventListener('fetch', (event) => {
  // Only handle GET requests.
  if (event.request.method !== 'GET') return;

  // Dev mode: bypass the SW entirely so file changes are instant.
  if (IS_DEV) return;

  const url = new URL(event.request.url);

  // Resolve the originating client so a timed-out fetch can ask the page
  // "keep waiting?". Best-effort: null when the client is gone.
  const clientPromise = event.clientId
    ? self.clients.get(event.clientId)
    : Promise.resolve(null);

  // Cross-origin and /assets/processed/ are not part of the precached shell.
  // Try cache first, then network with a timeout, then a final cached
  // fallback — never hang.
  if (
    url.origin !== self.location.origin ||
    url.pathname.includes('/assets/processed/')
  ) {
    event.respondWith(
      clientPromise.then((client) =>
        caches.open(CACHE_NAME)
          .then((cache) => cache.match(event.request))
          .then((cached) => {
            if (cached) return cached;
            return fetchWithTimeout(event.request, client).catch(() =>
              caches.match(event.request)
            );
          })
          .catch(() => caches.match(event.request))
      )
    );
    return;
  }

  // Reverted: serve the previous version, cache-first, in every mode.
  if (activeCacheName !== CACHE_NAME) {
    event.respondWith(
      clientPromise.then((client) =>
        caches.open(activeCacheName)
          .then((cache) => cache.match(event.request))
          .then((cached) => cached || fetchWithTimeout(event.request, client))
          .catch(() => caches.match(event.request))
      )
    );
    return;
  }

  // ── Cache-first (always, for the app shell) ─────────────────────────────
  // preferOffline no longer switches this to network-first; loads must never
  // depend on the network. On a cache miss we fetch (with timeout) and store
  // the result, falling back to any cached copy if the network fails.
  event.respondWith(
    clientPromise.then((client) =>
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetchWithTimeout(event.request, client)
            .then((response) => {
              if (response.ok) cache.put(event.request, response.clone());
              return response;
            })
            .catch(() => caches.match(event.request));
        })
      ).catch(() => caches.match(event.request))
    )
  );
});
