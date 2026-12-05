/* MiSKA – service worker: powiadomienia o nowych wiadomościach i licznik na ikonie aplikacji. */
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

function setBadge(n) {
  try {
    if (n > 0 && self.navigator.setAppBadge) return self.navigator.setAppBadge(n).catch(() => {})
    if (self.navigator.clearAppBadge) return self.navigator.clearAppBadge().catch(() => {})
  } catch (e) {}
  return Promise.resolve()
}

self.addEventListener('push', event => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (e) {
    data = { title: 'Нове повідомлення', body: event.data ? event.data.text() : '' }
  }
  const hasBadge = typeof data.badge === 'number'
  const badge = hasBadge ? data.badge : 0
  event.waitUntil(
    (async () => {
      if (hasBadge) await setBadge(badge)
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      // okno aplikacji jest na wierzchu – odśwież licznik w aplikacji zamiast dymka
      wins.forEach(c => c.postMessage({ type: 'miska-push', badge }))
      if (data.tag !== 'miska-test' && wins.some(c => c.focused && c.visibilityState === 'visible')) return
      await self.registration.showNotification(data.title || 'Нове повідомлення', {
        body: data.body || '',
        icon: '/icons/misk-a-192.png',
        badge: '/icons/misk-a-192.png',
        tag: data.tag || 'miska-message',
        renotify: true,
        data: { url: data.url || '/messages' },
      })
    })(),
  )
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  // Adres z powiadomienia zawiera firmę (?firma=…) i konkretne miejsce (np. rozmowę) – aplikacja przełączy się na tę firmę.
  const url = new URL((event.notification.data && event.notification.data.url) || '/messages', self.location.origin)
  if (url.origin !== self.location.origin) return
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const c of wins) {
        if (new URL(c.url).origin !== url.origin) continue
        // pełne przejście (nie tylko focus), żeby aplikacja odczytała firmę z adresu
        if ('navigate' in c) {
          const moved = await c.navigate(url.href).catch(() => null)
          if (moved) {
            if ('focus' in moved) await moved.focus().catch(() => {})
            return
          }
        }
        if ('focus' in c) await c.focus().catch(() => {})
        break
      }
      await self.clients.openWindow(url.href)
    })(),
  )
})
