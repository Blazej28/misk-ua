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
  const nav = navigator as Navigator & {
    setAppBadge?: (n?: number) => Promise<void>
    clearAppBadge?: () => Promise<void>
  }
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

/** Wydajność: przy wejściu syncPush i autoEnablePush zapisywały tę samą subskrypcję 2× – raz na wczytanie strony wystarczy. */
const savedEndpoints = new Set<string>()
async function saveOnServer(sub: PushSubscription) {
  if (savedEndpoints.has(sub.endpoint)) return
  savedEndpoints.add(sub.endpoint)
  const r = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: sub.toJSON() }),
  })
  if (!r.ok) {
    savedEndpoints.delete(sub.endpoint)
    throw new Error('Nie udało się zapisać powiadomień na serwerze')
  }
}

const OFF_KEY = 'miska-push-off'

/** Czy osoba wyłączyła powiadomienia na tym urządzeniu w Ustawieniach (domyślnie włączone). */
export function pushOptedOut(): boolean {
  try {
    return localStorage.getItem(OFF_KEY) === '1'
  } catch {
    return false
  }
}
function setOptedOut(off: boolean) {
  try {
    if (off) localStorage.setItem(OFF_KEY, '1')
    else localStorage.removeItem(OFF_KEY)
  } catch {
    // bez pamięci przeglądarki
  }
}

/** Prosi o zgodę (musi być po kliknięciu) i zapisuje tę przeglądarkę. */
export async function enablePush(): Promise<PushState> {
  if (!supported()) return 'unsupported'
  setOptedOut(false)
  const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
  if (perm === 'denied') return 'denied'
  if (perm !== 'granted') return 'off'
  const reg = await registerServiceWorker()
  if (!reg) return 'unsupported'
  await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  // klucz serwera potrzebny tylko do nowej subskrypcji (istniejącą tylko zapisujemy)
  if (!sub) {
    const k = await fetch('/api/push/key', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null)
    if (!k?.key) throw new Error('Powiadomienia nie są jeszcze skonfigurowane na serwerze')
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(k.key) as BufferSource,
    })
  }
  await saveOnServer(sub)
  return 'on'
}

/** Wyłączenie w Ustawieniach: zapamiętuje wybór na tym urządzeniu i odpina przeglądarkę. */
export async function turnOffPush(): Promise<void> {
  setOptedOut(true)
  await disablePush()
}

let autoAsked = false
/**
 * Powiadomienia domyślnie włączone: przy zgodzie przeglądarki zapisuje urządzenie po cichu,
 * a gdy zgody jeszcze nie było – prosi o nią przy pierwszym kliknięciu w aplikacji
 * (przeglądarki pokazują okienko „Zezwalaj” tylko po działaniu osoby). Raz na wejście.
 */
export function autoEnablePush(): () => void {
  if (!supported() || pushOptedOut() || Notification.permission === 'denied') return () => {}
  if (Notification.permission === 'granted') {
    enablePush().catch(() => {})
    return () => {}
  }
  if (autoAsked) return () => {}
  const onGesture = () => {
    cleanup()
    if (autoAsked) return
    autoAsked = true
    enablePush().catch(() => {})
  }
  const cleanup = () => {
    window.removeEventListener('click', onGesture, true)
    window.removeEventListener('keydown', onGesture, true)
  }
  window.addEventListener('click', onGesture, true)
  window.addEventListener('keydown', onGesture, true)
  return cleanup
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
  savedEndpoints.delete(sub.endpoint)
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
