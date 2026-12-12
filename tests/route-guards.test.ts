import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'

/**
 * Test regresji audytu: każda trasa API musi sama sprawdzać, kto pyta
 * (proxy.ts sprawdza tylko, czy ktoś jest zalogowany – nie, do której firmy ma dostęp).
 * Wyjątki to trasy z własnym zabezpieczeniem albo celowo publiczne.
 */
const GUARD = /guardCompany|requireThreadMember|getTeamAccess|requireSuperAdmin|requireCompanyAccess|requireHrAccess|requireRowCompanyAccess|requireSelf|requireStaff|requireAccountantPanel|requireUser|getSessionUser|getRealSessionUser|getRequestUser|CRON_SECRET|cronAuthorized|ADMIN_API_SECRET|isValidMetaSignature|NODE_ENV === 'production'|requireOwnProtocol|requireWriter|requireCompanyProtocol|verifySvixSignature|commentAccessForRow|commentAccessForCompany|commGuard|isValidTwilioSignature|requireMailUser|requireMiskInbox|stampAccess|requireMailAccount|loadSource/

const PUBLIC_BY_DESIGN = new Set([
  'auth/logout',
  'auth/register',
  'auth/check-nip', // formularz rejestracji: tylko tak/nie, bez nazwy firmy; próby trafiają do dziennika
  'auth/verify-password', // wyłączony (410)
  'auth/password-reset', // „Nie pamiętasz hasła?”: kod na e-mail konta, limity na adres i IP, 5 prób na kod
  'company-by-nip', // dane z rejestru do formularza rejestracji
  'company/lookup-nip', // dane z rejestru
  'ksef/auth/link/[sessionId]', // losowy token sesji z linku (ksef_auth_sessions, 24 h)
  'ksef/auth/session/[sessionId]',
  'public/invoices/[token]', // losowy token udostępnienia
  'public/invoices/[token]/xml',
  'public/invoices/[token]/attachments/[attId]', // tylko protokół tej jednej faktury z linku
  'public/insurance-history/[token]', // historia ubezpieczeń od pracownika: losowy token (30 dni), tylko zapis okresów tej osoby
  'public/contract-sign/[token]', // umowa dla pracownika: losowy token (14 dni), tylko ta jedna umowa
  'public/email-signature-logo/[token]', // logo w stopce maila (losowy token stopki, sam obrazek)
  'referral/[code]',
  'i18n/dict', // same napisy programu (katalog), bez danych firm
  'i18n/translate', // tłumaczy tylko napisy z katalogu programu
  'i18n/prefill', // jednorazowy klucz (skrót w system_settings)
  'visitor-chat', // czat dla gości: tylko wiedza o programie, bez danych firm, limit na IP
  'visitor-chat/lead', // kontakt zostawiony przez gościa, limit na IP
  'public/wizyty/[token]', // link klienta do wizyty: losowy token propozycji albo wizyty
  'public/przechowalnia/[token]', // link klienta przechowalni opon: losowy token klienta, tylko jego komplety i prośba o termin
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

describe('rola „Administrator biura” nie jest globalna', () => {
  it('lib/session.ts: tylko super_admin widzi wszystkie firmy', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../lib/session.ts'), 'utf8')
    expect(src).toMatch(/const GLOBAL_ROLES = new Set\(\['super_admin'\]\)/)
  })
})
