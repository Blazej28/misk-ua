import fs from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'

/**
 * Przegląd architektury E-02: „czy osoba ma dostęp do firmy” liczy jedno miejsce – lib/auth/company-access.ts
 * (requireCompanyAccess, canAccessCompany, companyIdsForUser…). Własne zapytania company_users po user_id w innych
 * plikach rozjeżdżają zasady (rola, moduły, Tylko podgląd). Lista poniżej to stan z 15.12.2026 – może tylko maleć:
 * nowy plik z takim zapytaniem = użyj funkcji z company-access.ts; plik, który już go nie ma, usuń z listy.
 */
const KNOWN = new Set([
  'app/api/companies/[id]/limits/route.ts',
  'app/api/demo/ksiegowa/route.ts',
  'app/api/ksef/invoices/import/route.ts',
  'app/api/ksef/invoices/metadata/route.ts',
  'lib/demo/accountant-view.ts',
  'lib/ksef/permissions.ts',
  'app/api/ai-center/conversations/[id]/route.ts',
  'app/api/ai-center/messages/route.ts',
  'app/api/auth/login/route.ts',
  'app/api/auth/session/route.ts',
  'app/api/team/my-invitations/route.ts', // SK: tylko pomija firmy, w których osoba już jest
  'app/api/companies/route.ts',
  'app/api/company/route.ts',
  'app/api/demo/add/route.ts',
  'app/api/demo/enter/route.ts',
  'app/api/documents/[id]/action/route.ts',
  'app/api/documents/inbox/route.ts',
  'app/api/email-signatures/route.ts',
  'app/api/invoicing/writer-offers/candidates/route.ts',
  'app/api/join/route.ts',
  'app/api/ksef/inbox/[id]/route.ts',
  'app/api/ksef/invoices/export/route.ts',
  'app/api/ksef/refunds/route.ts',
  'app/api/messages/threads/[id]/route.ts',
  'app/api/nimda/company-access/route.ts',
  'app/api/nimda/podglad/route.ts',
  'app/api/nimda/route.ts',
  'app/api/notifications/[id]/forward/route.ts',
  'app/api/office/my-office/route.ts',
  'app/api/team/accountant-share/route.ts',
  'app/api/team/invitations/route.ts',
  'app/api/team/members/[id]/phone/route.ts',
  'app/api/team/requests/[id]/route.ts',
  'app/api/team/self-accountant/route.ts',
  'app/api/user-accountants/route.ts',
  'app/api/voice/messages/route.ts',
  'lib/absences/store.ts',
  'lib/accountant-share.ts',
  // nie sprawdza dostępu: lista firm osoby, w których zapisuje się ślad zmiany jej konta przez superadmina
  'lib/auth/superadmin-audit.ts',
  'lib/client/month-confirm.ts',
  // sprzątanie kont gości demo: czy konto ma jeszcze jakąś firmę (nie dostęp do danych)
  'lib/demo/guest.ts',
  'lib/demo/linked.ts',
  'lib/demo/server.ts',
  'lib/documents/company-move.ts',
  'lib/documents/photo-purchase.ts',
  'lib/email/signature-server.ts',
  'lib/investor/server.ts',
  'lib/invoicing/site-protocols-server.ts',
  'lib/invoicing/writer-offers.ts',
  'lib/join-request.ts',
  'lib/ksef/credentials.ts',
  'lib/mail/accounts.ts',
  'lib/mail/misk-inbox.ts',
  // moduły ukryte w menu osoby (preferencja wyglądu, nie dostęp – dostęp sprawdza requireCompanyAccess w trasie)
  'lib/modules/server.ts',
  'lib/messages/access.ts',
  'lib/messages/cases.ts',
  // firmy biura osoby do karty „Twoja opłata za MiSK” (tylko Właściciel/Administrator, nie dostęp do danych)
  'lib/office-commission/office-fee.ts',
  // czyj jest czas pracy przy wspólnym kliencie dwóch biur (podział godzin, nie dostęp – ten sprawdza trasa)
  'lib/office/time-scope.ts',
  'lib/office/time-server.ts',
  'lib/referral-program/server.ts',
  'lib/session.ts',
  'lib/si-msk/accountant.ts',
  'lib/si-msk/brief.ts',
  'lib/si-msk/tax-answer.ts',
  'lib/stamps/server.ts',
  'lib/supabase-data.ts',
  'lib/tax-obligations.ts',
  'lib/team-server.ts',
  'lib/voice/forward.ts',
  'lib/whatsapp/incoming.ts',
  'lib/whatsapp/superadmin.ts',
  'lib/whatsapp/visibility.ts',
])

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : files(p)
    return /\.(ts|tsx)$/.test(e.name) ? [p] : []
  })
}

describe('dostęp do firmy liczony w jednym miejscu', () => {
  const root = path.resolve(__dirname, '..')
  const found = ['app', 'lib', 'components']
    .flatMap(d => files(path.join(root, d)))
    .filter(f => {
      const src = fs.readFileSync(f, 'utf8')
      return /from\('company_users'\)/.test(src) && /\.eq\('user_id'/.test(src)
    })
    .map(f => path.relative(root, f).split(path.sep).join('/'))
    .filter(f => f !== 'lib/auth/company-access.ts')

  it('brak nowych plików z własnym zapytaniem company_users po user_id', () => {
    expect(found.filter(f => !KNOWN.has(f))).toEqual([])
  })

  it('lista wyjątków nie trzyma plików, które już są poprawione', () => {
    expect([...KNOWN].filter(f => !found.includes(f))).toEqual([])
  })
})
