/**
 * Wygasła sesja: zamiast komunikatu „Zaloguj się ponownie” w środku strony
 * program sam przenosi na logowanie i po zalogowaniu wraca na tę samą stronę.
 *
 * Działa centralnie (instalowane raz w AuthProvider):
 * - każda odpowiedź 401 z naszego /api/* (poza trasami logowania) wywołuje
 *   sprawdzenie sesji; jeśli /api/auth/session też zwraca 401, sesja naprawdę wygasła,
 * - po powrocie do aplikacji (karta / zainstalowana aplikacja znów widoczna)
 *   sesja jest sprawdzana od razu, zanim użytkownik coś kliknie.
 *
 * Samo 401 nie wystarcza do wylogowania, bo niektóre trasy zwracają 401 z innego
 * powodu (np. wygasły token KSeF) — decyduje dopiero /api/auth/session.
 */

/** Trasy, których 401 nie oznacza wygasłej sesji programu. */
const IGNORED_API = [
  /^\/api\/auth\//, // logowanie, sprawdzenie sesji, zmiana hasła (złe hasło = 401)
  /^\/api\/public\//,
  /^\/api\/ksef\/auth\//,
]

/** Strony, z których nie przenosimy na logowanie (publiczne albo samo logowanie). */
const PUBLIC_PAGES = [
  /^\/login(\/|$)/,
  /^\/register(\/|$)/,
  /^\/start(\/|$)/,
  /^\/welcome(\/|$)/,
  /^\/o-nas(\/|$)/,
  /^\/polityka-prywatnosci(\/|$)/,
  /^\/regulamin(\/|$)/,
  /^\/umowa-powierzenia(\/|$)/,
  /^\/f\//,
  /^\/ksef-auth(\/|$)/,
  /^\/ksef\/auth\//,
  /^\/offline(\/|$)/,
]

/** Czy odpowiedź 401 z tego adresu może oznaczać wygasłą sesję. */
export function isSessionExpiryCandidate(url: string, status: number, origin: string): boolean {
  if (status !== 401) return false
  let u: URL
  try {
    u = new URL(url, origin)
  } catch {
    return false
  }
  if (u.origin !== origin) return false
  if (!u.pathname.startsWith('/api/')) return false
  return !IGNORED_API.some(r => r.test(u.pathname))
}

export function isPublicPage(pathname: string): boolean {
  return PUBLIC_PAGES.some(r => r.test(pathname))
}

/** Adres logowania z powrotem na bieżącą stronę (ścieżka + parametry). */
export function loginUrlFor(pathname: string, search = '', expired = false): string {
  const flag = expired ? 'expired=1' : ''
  if (!pathname.startsWith('/') || pathname.startsWith('//') || pathname === '/' || isPublicPage(pathname)) {
    return flag ? `/login?${flag}` : '/login'
  }
  return `/login?next=${encodeURIComponent(pathname + search)}${flag ? `&${flag}` : ''}`
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input.url
}

type Options = {
  /** Czy ktoś jest teraz zalogowany kontem z bazy (konta demo z przeglądarki pomijamy). */
  isActive: () => boolean
  /** Wywoływane raz, gdy sesja wygasła: czyści stan i przenosi na logowanie. */
  onExpired: () => void
}

/**
 * Podpina obsługę wygasłej sesji pod window.fetch i powrót do aplikacji.
 * Zwraca funkcję, która ją odpina.
 */
export function installSessionExpiryHandler({ isActive, onExpired }: Options): () => void {
  if (typeof window === 'undefined') return () => undefined
  const originalFetch = window.fetch
  let checking: Promise<void> | null = null
  let fired = false
  // AuthProvider właśnie sprawdza sesję przy starcie – pierwszy „focus” nie musi pytać drugi raz
  let lastCheck = Date.now()

  const confirmAndHandle = () => {
    if (fired || !isActive()) return Promise.resolve()
    if (checking) return checking
    checking = originalFetch
      .call(window, '/api/auth/session', { cache: 'no-store', credentials: 'same-origin' })
      .then(res => {
        lastCheck = Date.now()
        if (res.status === 401 && isActive() && !fired) {
          fired = true
          onExpired()
        }
      })
      .catch(() => undefined) // offline: nie wylogowujemy
      .finally(() => {
        checking = null
      })
    return checking
  }

  const patched: typeof window.fetch = async (input, init) => {
    const res = await originalFetch.call(window, input, init)
    if (res.status === 401 && !fired && isActive()) {
      try {
        if (isSessionExpiryCandidate(requestUrl(input), res.status, window.location.origin)) void confirmAndHandle()
      } catch {
        /* nie przeszkadzamy w samym żądaniu */
      }
    }
    return res
  }
  window.fetch = patched

  const onVisible = () => {
    // aplikacja wróciła na ekran (np. po nocy) — sprawdź sesję, najwyżej raz na 30 s
    if (document.visibilityState === 'visible' && Date.now() - lastCheck > 30_000) void confirmAndHandle()
  }
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('focus', onVisible)

  return () => {
    if (window.fetch === patched) window.fetch = originalFetch
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('focus', onVisible)
  }
}
