import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { ROUTE_GUARD } from './helpers/route-guards'

/**
 * Test regresji audytu: każda trasa API musi sama sprawdzać, kto pyta
 * (proxy.ts sprawdza tylko, czy ktoś jest zalogowany – nie, do której firmy ma dostęp).
 * Wyjątki to trasy z własnym zabezpieczeniem albo celowo publiczne.
 */
const GUARD = ROUTE_GUARD

const PUBLIC_BY_DESIGN = new Set([
  'auth/logout',
  'auth/register',
  'auth/wa-register', // link rejestracji z WhatsAppa MiSKi: tylko odszyfrowanie własnego tokenu (numer, kod polecenia)
  'auth/check-nip', // formularz rejestracji: tylko tak/nie, bez nazwy firmy; próby trafiają do dziennika
  'auth/password-reset', // „Nie pamiętasz hasła?”: kod na e-mail konta, limity na adres i IP, 5 prób na kod
  'company-by-nip', // dane z rejestru do formularza rejestracji
  'mf-wzory/[...path]', // publiczne wzory e-deklaracji MF z crd.gov.pl (tylko odczyt, tylko ścieżki wzorów)
  'security/csp-report', // zgłoszenia naruszeń CSP z przeglądarki: tylko zapis do logu, limit na IP
  'company/lookup-nip', // dane z rejestru
  'ksef/auth/link/[sessionId]', // losowy token sesji z linku (ksef_auth_sessions, 24 h)
  'ksef/auth/session/[sessionId]',
  'public/invoices/[token]', // losowy token udostępnienia
  'public/invoices/[token]/xml',
  'public/invoices/[token]/attachments/[attId]', // tylko protokół tej jednej faktury z linku
  'public/insurance-history/[token]', // historia ubezpieczeń od pracownika: losowy token (30 dni), tylko zapis okresów tej osoby
  'public/contract-sign/[token]', // umowa dla pracownika: losowy token (14 dni), tylko ta jedna umowa
  'public/email-signature-logo/[token]', // logo w stopce maila (losowy token stopki, sam obrazek)
  'public/office-pricing', // cennik dla biur na stronie (stawki i termin promocji z ustawień) – nic poufnego
  'public/module-plans', // cennik na stronie: podział modułów na pakiety – nic poufnego
  'public/ruch', // statystyka wejść na stronę: tylko zapis anonimowych zdarzeń (bez odczytu), limit na IP
  'public/przepisy', // „Zapytaj MiSKę o przepisy” na /kompendium-przepisow: tylko odczyt kompendium, 3 pytania/dobę na IP, 200 łącznie
  'public/pytania-o-misk', // „Co umie MiSKa” (/co-umie-miska): tylko publiczny opis programu, bez danych firm, limit na IP i łączny
  'public/season-theme', // tryb motywu sezonowego (auto/off/nazwa motywu) – nic poufnego, potrzebny też na stronie logowania
  'referral/[code]',
  'i18n/dict', // same napisy programu (katalog), bez danych firm
  'i18n/translate', // tłumaczy tylko napisy z katalogu programu
  'i18n/prefill', // jednorazowy klucz (skrót w system_settings)
  'visitor-chat', // czat dla gości: tylko wiedza o programie, bez danych firm, limit na IP
  'visitor-chat/lead', // kontakt zostawiony przez gościa, limit na IP
  'public/wizyty/[token]', // link klienta do wizyty: losowy token propozycji albo wizyty
  'public/przechowalnia/[token]', // link klienta przechowalni opon: losowy token klienta, tylko jego komplety i prośba o termin
  'public/zlecenia/[token]', // link klienta do zlecenia serwisowego: losowy token (32 znaki), tylko status i zgoda na koszt, limit na IP
  'public/wizyty/[token]', // link klienta do wizyty: losowy token propozycji albo wizyty, tylko ta jedna wizyta i wolne godziny
  'public/agencja-pracy/[slug]', // strona agencji pracy: tylko opublikowana treść albo klucz strony, zapis zgłoszenia, limit na IP i na firmę
  'public/narzedzia/formularz/[token]', // most ze starego formularza Google: tajny 40-znakowy adres firmy (jak webhook)
  'public/narzedzia/[token]/logo', // logo właściciela na stronie po skanie kodu QR (publiczne jak sama strona)
  'public/narzedzia/[token]/photos', // zdjęcia ze skanu kodu QR: te same zasady co zapis ruchu (scan.ts context)
  'public/narzedzia/[token]', // skan kodu QR narzędzia: losowy token z naklejki, tylko to narzędzie (firma może wymagać logowania)
  'public/glos-samouczka/[id]', // gotowe nagrania tekstów samouczków (te same co na ekranie): tylko numery z listy w kodzie, sam odczyt, bez danych firm
  'demo/start', // „Wypróbuj demo”: zakłada osobne konto demo z własną firmą demo, limit na IP
])

function routes(): string[] {
  const root = path.resolve(__dirname, '../app/api')
  const out: string[] = []
  const walk = (d: string) =>
    fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name === 'route.ts') out.push(path.relative(root, path.dirname(p)).split(path.sep).join('/'))
    })
  walk(root)
  return out
}

describe('każda trasa API ma kontrolę dostępu', () => {
  for (const r of routes()) {
    if (PUBLIC_BY_DESIGN.has(r)) continue
    it(r, () => {
      const src = fs.readFileSync(path.resolve(__dirname, '../app/api', r, 'route.ts'), 'utf8')
      expect(GUARD.test(src)).toBe(true)
    })
  }

  it('żadna trasa nie ufa roli ani id użytkownika z parametrów żądania', () => {
    for (const r of routes()) {
      const src = fs.readFileSync(path.resolve(__dirname, '../app/api', r, 'route.ts'), 'utf8')
      expect(src, r).not.toMatch(/searchParams\.get\('user_role'\)/)
      expect(src, r).not.toMatch(/const \{[^}]*\buser_role\b[^}]*\} = body/)
    }
  })
})

/** Metody celowo bez strażnika w trasie, która poza nimi jest chroniona (powód obok). */
const OPEN_METHODS = new Set([
  'GET whatsapp/meta-webhook', // weryfikacja webhooka przez Meta: porównanie hub.verify_token z sekretem
  'GET si-msk/glos', // tylko „czy głos jest dostępny” (bez danych)
  'DELETE nimda/podglad', // zakończenie „Widoku jako”: kasuje tylko własne ciasteczko
  'GET demo/return', // „Wróć na swoje konto” z demo: podpisane ciasteczko powrotu
  'GET demo/ksiegowa', // czy trwa podgląd księgowej demo (tak/nie z podpisanego ciasteczka)
  'GET polecenie/[code]', // kto poleca (imię i biuro) do strony z linkiem polecającym
])

const HANDLER =
  /^export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b|^export\s+const\s+(GET|POST|PUT|PATCH|DELETE)\s*=/gm
const LOCAL_FN = /^(?:export\s+)?(?:async\s+)?function\s+(\w+)|^(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?\(/gm

/** Metody (GET/POST/…) bez strażnika: ani w sobie, ani w lokalnej funkcji, której używają (audyt 20.12). */
function unguardedMethods(src: string): string[] {
  const guarded = new Set<string>()
  const uses = (body: string) => [...guarded].some(g => new RegExp(`\\b${g}\\b`).test(body))
  for (let pass = 0; pass < 3; pass++)
    for (const m of src.matchAll(LOCAL_FN)) {
      const rest = src.slice(m.index! + m[0].length)
      const next = rest.search(/^(?:export\s+)?(?:async\s+)?function\s+\w+|^(?:export\s+)?const\s+\w+\s*=/m)
      const body = next < 0 ? rest : rest.slice(0, next)
      if (GUARD.test(body) || uses(body)) guarded.add(m[1] ?? m[2])
    }
  const hs = [...src.matchAll(HANDLER)]
  return hs
    .filter((m, i) => {
      const body = src.slice(m.index, i + 1 < hs.length ? hs[i + 1].index : src.length)
      return !GUARD.test(body) && !uses(body)
    })
    .map(m => m[1] ?? m[2])
}

describe('każda metoda trasy API ma kontrolę dostępu (nie wystarczy strażnik w innej metodzie pliku)', () => {
  it('GET, POST, PUT, PATCH i DELETE sprawdzane osobno', () => {
    const missing: string[] = []
    for (const r of routes()) {
      if (PUBLIC_BY_DESIGN.has(r) || r.startsWith('public/')) continue
      const src = fs.readFileSync(path.resolve(__dirname, '../app/api', r, 'route.ts'), 'utf8')
      for (const m of unguardedMethods(src)) if (!OPEN_METHODS.has(`${m} ${r}`)) missing.push(`${m} ${r}`)
    }
    expect(missing).toEqual([])
  })
})

describe('rola „Administrator biura” nie jest globalna', () => {
  it('lib/session.ts: tylko super_admin widzi wszystkie firmy', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../lib/session.ts'), 'utf8')
    expect(src).toMatch(/const GLOBAL_ROLES = new Set\(\['super_admin'\]\)/)
  })
})
