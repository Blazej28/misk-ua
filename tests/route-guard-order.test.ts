import fs from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { ROUTE_GUARD } from './helpers/route-guards'

/**
 * Przegląd architektury J-01: baza nie broni danych firm (klient service role, RLS bez użytkownika), więc każda
 * metoda trasy musi sprawdzić dostęp ZANIM zapyta bazę. Trasa, która najpierw czyta wiersz po id, a potem sprawdza
 * jego firmę, powinna użyć requireRowCompanyAccess(tabela, id, {…}) z lib/auth/company-access.ts – robi oba kroki
 * i zwraca 404 dla cudzych rekordów. Lista poniżej to metody z 15.12.2026, które pytają bazę przed strażnikiem
 * (większość celowo: wiersz po id albo publiczny link z tokenem) – może tylko maleć. Nowy strażnik dopisz w
 * tests/helpers/route-guards.ts (wspólne z route-guards.test.ts).
 */
const GUARD = ROUTE_GUARD

const KNOWN = new Set([
  'approvals/[type]/[id] GET',
  'auth/login POST',
  'auth/password-reset POST',
  'auth/register POST',
  'demo/return GET',
  'demo/guest POST', // publiczne wejście do demo bez rejestracji (limit na IP), bez dostępu do istniejących danych
  'demo/start POST',
  'documents/[id]/e-signature POST',
  'documents/folders DELETE',
  'hr/attendance/documents DELETE',
  'hr/attendance/documents POST',
  'hr/attendance/workers DELETE',
  'hr/attendance/workers PATCH',
  'hr/contracts/esign POST',
  'hr/contracts/signature PATCH',
  'hr/payroll/entries PATCH',
  'hr/postings/[id] DELETE',
  'hr/postings/[id] PATCH',
  'hr/trips/[id] DELETE',
  'hr/trips/[id] PATCH',
  'i18n/prefill GET',
  'invoicing/bank/imports/[id] DELETE',
  'invoicing/bank/purchase/[id] GET',
  'invoicing/bank/transactions/[id]/documents GET',
  'invoicing/bank/transactions/[id]/duplicate DELETE',
  'invoicing/costing/materials/[id] PATCH',
  'invoicing/invoices/ksef-copy/[id] GET',
  'invoicing/jpk/files/[id] DELETE',
  'invoicing/payments/[paymentId] DELETE',
  'invoicing/protocol-writers/requests/[reqId] POST',
  'invoicing/recurring POST',
  'invoicing/recurring/service GET',
  'invoicing/work-protocols/[id]/photos POST',
  'invoicing/writer-offers/[id] DELETE',
  'jdg GET',
  'jdg POST',
  'kalendarz-google GET',
  'ksef/auth/link/[sessionId] POST',
  'ksef/auth/session/[sessionId] GET',
  'ksef/inbox/[id]/lines DELETE',
  'ksef/inbox/[id]/lines PATCH',
  'ksef/inbox/[id]/lines POST',
  'ksef/inbox/[id]/wz DELETE',
  'ksef/inbox/[id]/wz GET',
  'ksef/inbox/[id]/wz POST',
  'messages/attachments/[id]/sign POST',
  'nimda/podglad POST',
  'office/handovers/[id] DELETE',
  'office/handovers/[id] PATCH',
  'projects/[id]/budget/copy POST',
  'projects/[id]/budget/from-offer POST',
  'projects/[id]/budget/ics GET',
  'projects/[id]/diary/[entryId] DELETE',
  'projects/[id]/diary/[entryId] PATCH',
  'projects/[id]/duplicate POST',
  'projects/[id]/expenses POST',
  'public/contract-sign/[token] GET',
  'public/contract-sign/[token] POST',
  'public/email-signature-logo/[token] GET',
  'public/insurance-history/[token] GET',
  'public/insurance-history/[token] POST',
  'public/season-theme GET', // publiczne jedno ustawienie motywu (strona logowania), bez danych firm
  'public/invoices/[token] GET',
  'public/invoices/[token]/attachments/[attId] GET',
  'public/invoices/[token]/xml GET',
  'purchases/notices GET',
  'purchases/notices/[id] POST',
  'purchases/wz/[id] DELETE',
  'purchases/wz/[id] GET',
  'purchases/wz/[id] PATCH',
  'referral/[code] GET',
  'si-msk/dymek POST',
  'si-msk/dziennik PATCH',
  'si-msk/history DELETE',
  'si-msk/history GET',
  'si-msk/history PUT',
  'si-msk/potwierdz POST',
  'si-msk/przypomnienia GET',
  'stamps/[id] DELETE',
  'stamps/[id] PATCH',
  'team/invitations/[id] DELETE',
  'team/members/[id]/phone PUT',
  'team/members/[id]/share POST',
  'team/requests/[id] POST',
  'team/requests/[id]/ksef GET',
  'visitor-chat POST',
  'visitor-chat/lead POST',
])

function routeFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? routeFiles(p) : e.name === 'route.ts' ? [p] : []
  })
}

describe('trasy API sprawdzają dostęp przed zapytaniem do bazy', () => {
  const root = path.resolve(__dirname, '../app/api')
  const found: string[] = []
  for (const f of routeFiles(root)) {
    const src = fs.readFileSync(f, 'utf8')
    const rel = path.relative(root, path.dirname(f)).split(path.sep).join('/')
    const starts = [...src.matchAll(/export (?:async )?function (GET|POST|PUT|PATCH|DELETE)\b/g)]
    starts.forEach((m, i) => {
      const body = src.slice(m.index! + m[0].length, starts[i + 1]?.index ?? src.length)
      const q = body.search(/\.from\('/)
      const g = body.search(GUARD)
      if (q >= 0 && (g < 0 || g > q)) found.push(`${rel} ${m[1]}`)
    })
  }

  it('nowe metody najpierw sprawdzają dostęp', () => {
    expect(found.filter(f => !KNOWN.has(f))).toEqual([])
  })

  it('lista wyjątków nie trzyma metod, które już są poprawione', () => {
    expect([...KNOWN].filter(f => !found.includes(f))).toEqual([])
  })
})
