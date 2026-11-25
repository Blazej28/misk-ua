'use client'

/**
 * Powiadomienia jak w WhatsApp: licznik na ikonie zainstalowanej aplikacji (Badging API)
 * i dymki systemowe o nowych wiadomościach (Web Push przez service worker /sw.js).
 */
export type PushState = 'unsupported' | 'denied' | 'off' | 'on'

const supported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** Liczba na ikonie aplikacji w pasku zadań / na ekranie głównym (0 czyści). Poza aplikacją – bez efektu. */
export function setIconBadge(n: number) {
  if (typeof navigator === 'undefined') return
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
  try {
    if (n > 0) nav.setAppBadge?.(n)?.catch(() => {})
    else nav.clearAppBadge?.()?.catch(() => {})
  } catch {
    // przeglądarka bez Badging API
  }
}

let registration: Promise<ServiceWorkerRegistration | null> | null = null
export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!supported()) return Promise.resolve(null)
  if (!registration) {
    registration = navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(e => {
      console.warn('[push] service worker:', (e as Error).message)
      return null
    })
  }
  return registration
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  if (Notification.permission !== 'granted') return 'off'
  const reg = await registerServiceWorker()
  const sub = await reg?.pushManager.getSubscription()
  return sub ? 'on' : 'off'
}

function keyBytes(base64: string): Uint8Array {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, c => c.charCodeAt(0))
}

async function saveOnServer(sub: PushSubscription) {
  const r = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: sub.toJSON() }),
  })
  if (!r.ok) throw new Error('Nie udało się zapisać powiadomień na serwerze')
}

/** Prosi o zgodę (musi być po kliknięciu) i zapisuje tę przeglądarkę. */
export async function enablePush(): Promise<PushState> {
  if (!supported()) return 'unsupported'
  const perm = await Notification.requestPermission()
  if (perm === 'denied') return 'denied'
  if (perm !== 'granted') return 'off'
  const reg = await registerServiceWorker()
  if (!reg) return 'unsupported'
  const k = await fetch('/api/push/key', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null)
  if (!k?.key) throw new Error('Powiadomienia nie są jeszcze skonfigurowane na serwerze')
  await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(k.key) as BufferSource })
  await saveOnServer(sub)
  return 'on'
}

/** Wyłącza powiadomienia na tej przeglądarce (np. przy wylogowaniu). */
export async function disablePush(): Promise<void> {
  if (!supported()) return
  const reg = await navigator.serviceWorker.getRegistration('/')
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await fetch('/api/push/subscribe', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: sub.endpoint }),
  }).catch(() => {})
  await sub.unsubscribe().catch(() => {})
  setIconBadge(0)
}

/** Po wejściu do aplikacji: rejestruje service worker i przypisuje istniejącą subskrypcję do zalogowanej osoby. */
export async function syncPush(): Promise<void> {
  const reg = await registerServiceWorker()
  if (!reg || Notification.permission !== 'granted') return
  const sub = await reg.pushManager.getSubscription()
  if (sub) await saveOnServer(sub).catch(() => {})
}
