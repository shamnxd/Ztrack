/* global self, caches */
/**
 * Ztrack Progressive Web App Service Worker.
 *
 * Caching policy is intentionally strict for a multi-tenant SaaS:
 *  - Cross-origin requests (Supabase auth/DB/storage, Razorpay, map tiles) and
 *    non-GET requests are NEVER intercepted or cached, preventing tenant data
 *    leakage across sessions.
 *  - Fingerprinted Vite bundles under `/assets/` are served Cache-First.
 *  - Same-origin navigation requests use Network-First with `/index.html` fallback
 *    when offline (excluding `/auth/*` and `/accept-invite` token links).
 *  - Root shell assets (`/manifest.webmanifest`, icons, `/theme-init.js`) use
 *    Stale-While-Revalidate.
 */

var CACHE_VERSION = '__ZTRACK_SW_VERSION__'
var PRECACHE_URLS = ['__ZTRACK_PRECACHE_URLS__']

var SHELL_EXCLUDED_PATHS = ['/auth/', '/accept-invite']

function isStaticRootAsset(pathname) {
  return (
    pathname === '/manifest.webmanifest' ||
    pathname === '/theme-init.js' ||
    pathname === '/favicon.svg' ||
    pathname === '/apple-touch-icon.png' ||
    pathname.indexOf('/icons/') === 0
  )
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(function (cache) {
      return Promise.all(
        PRECACHE_URLS.map(function (url) {
          return cache.add(url).catch(function () {
            return undefined
          })
        }),
      )
    }),
  )
})

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (key) {
              return key !== CACHE_VERSION && key.indexOf('ztrack-pwa-') === 0
            })
            .map(function (key) {
              return caches.delete(key)
            }),
        )
      })
      .then(function () {
        return self.clients.claim()
      }),
  )
})

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

self.addEventListener('fetch', function (event) {
  var request = event.request
  if (request.method !== 'GET') return

  var url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    var skipOfflineShell = SHELL_EXCLUDED_PATHS.some(function (prefix) {
      return url.pathname === prefix || url.pathname.indexOf(prefix) === 0
    })

    event.respondWith(
      fetch(request)
        .then(function (networkResponse) {
          return networkResponse
        })
        .catch(function () {
          if (skipOfflineShell) {
            return new Response('Offline. Reconnect to complete authentication.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            })
          }
          return caches.match('/index.html').then(function (cached) {
            return (
              cached ||
              new Response('Offline. Connect to load the application.', {
                status: 503,
                headers: { 'Content-Type': 'text/plain; charset=utf-8' },
              })
            )
          })
        }),
    )
    return
  }

  if (url.pathname.indexOf('/assets/') === 0) {
    event.respondWith(
      caches.match(request).then(function (cached) {
        if (cached) return cached
        return fetch(request).then(function (response) {
          if (response && response.status === 200 && response.type === 'basic') {
            var copy = response.clone()
            void caches.open(CACHE_VERSION).then(function (cache) {
              return cache.put(request, copy)
            })
          }
          return response
        })
      }),
    )
    return
  }

  if (isStaticRootAsset(url.pathname)) {
    event.respondWith(
      caches.match(request).then(function (cached) {
        var revalidate = fetch(request)
          .then(function (response) {
            if (response && response.status === 200 && response.type === 'basic') {
              var copy = response.clone()
              void caches.open(CACHE_VERSION).then(function (cache) {
                return cache.put(request, copy)
              })
            }
            return response
          })
          .catch(function () {
            return cached
          })

        return cached || revalidate
      }),
    )
  }
})
