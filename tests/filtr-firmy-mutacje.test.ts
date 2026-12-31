import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Strażnicy dostępu do firmy – testy zachowania dopisane po teście mutacyjnym.
 * Przeżywały: domyślny obszar „faktury” w guardCompany, ustawienia programu i połączenie z bankiem tylko dla
 * administratora, salda tylko z uprawnieniem „Stan konta”, wiersz bez firmy tylko dla superadmina, ownsRecord
 * dla Pracownika, membersOnly dla superadmina i zajęcie zapisu MiSKi tylko przez osobę, która go przygotowała.
 *
 * Baza w pamięci: company_users (firma usunięta = wiersz pominięty), dowolna tabela z kolumną company_id.
 */

type Row = Record<string, unknown>
const tables: Record<string, Row[]> = {}
let sessionUser: { id: string; role: string; email: string; name: string } | null = null

vi.mock('@/lib/session', () => ({ getSession: async () => null, getSessionUser: async () => sessionUser }))
vi.mock('@/lib/auth/superadmin-audit', () => ({ noteSuperAdminCompanyAccess: async () => undefined }))
vi.mock('@/lib/modules/server', () => ({ moduleDisabledMessage: async () => null }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (t: string) => {
      const f: ((r: Row) => boolean)[] = []
      const rows = () => (tables[t] ?? []).filter(r => f.every(x => x(r)))
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => (f.push(r => r[k] === v), q),
        in: (k: string, v: unknown[]) => (f.push(r => v.includes(r[k])), q),
        update: () => q,
        limit: () => q,
        order: () => q,
        // kolejne strony puste: cała tabela mieści się na pierwszej
        range: (a: number) => (a > 0 && f.push(() => false), q),
        // firma usunięta: wiersz z deleted pomijany tylko wtedy, gdy zapytanie filtruje companies.deleted_at
        is: (k: string, v: unknown) => (k === 'companies.deleted_at' && v === null && f.push(r => !r.deleted), q),
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (res: (v: { data: Row[]; error: null }) => void) => res({ data: rows(), error: null }),
      }
      return q
    },
  }),
}))

import {
  companyIdsWithView,
  filterAccessibleCompanyIds,
  ownsRecord,
  requireCompanyAccess,
  requireRowCompanyAccess,
  type CompanyAccess,
} from '@/lib/auth/company-access'
import { canManageBankConnections, canSeeBankBalance, guardCompany, guardCompanyAdmin } from '@/lib/invoicing/api-guard'
import { claimPendingWrite } from '@/lib/si-msk/pending-writes'
import { belongsToCompany } from '@/lib/db/belongs'
import { personModuleBlocked } from '@/lib/auth/company-access'
import { resolveAdvances } from '@/lib/invoicing/invoice-service'
import { handleReportNotify } from '@/lib/payu/server'

const as = (id: string, role = 'client') => (sessionUser = { id, role, email: `${id}@t`, name: id })
const member = (user_id: string, company_id: string, role: string, permissions: string[] | null = null) => ({
  user_id,
  company_id,
  role,
  permissions,
})

beforeEach(() => {
  sessionUser = null
  tables.company_users = [
    member('owner', 'A', 'company_owner'),
    member('admin', 'A', 'company_admin'),
    member('acc', 'A', 'accountant'),
    member('kadry', 'A', 'hr'),
    member('root', 'R', 'company_owner'),
    { ...member('root', 'X', 'company_owner'), deleted: true },
  ]
  tables.notes = [
    { id: 'n-a', company_id: 'A' },
    { id: 'n-null', company_id: null },
  ]
})

describe('guardCompany: odczyt faktur wymaga obszaru „faktury”', () => {
  it('Kadry bez uprawnień do faktur → 403, Księgowa → dostęp', async () => {
    as('kadry')
    expect((await guardCompany('A')).error?.status).toBe(403)
    as('acc')
    expect((await guardCompany('A')).error).toBeUndefined()
  })
})

describe('ustawienia programu i bank: tylko właściciel / administrator', () => {
  it('guardCompanyAdmin: Księgowa i Kadry → 403, właściciel i administrator → OK', async () => {
    for (const u of ['acc', 'kadry']) {
      as(u)
      expect((await guardCompanyAdmin('A')).error?.status, u).toBe(403)
    }
    for (const u of ['owner', 'admin']) {
      as(u)
      expect((await guardCompanyAdmin('A')).error, u).toBeUndefined()
    }
  })
  it('połączenie z bankiem zakłada tylko właściciel / administrator', async () => {
    as('acc')
    expect(await canManageBankConnections('A')).toBe(false)
    as('owner')
    expect(await canManageBankConnections('A')).toBe(true)
    as('admin')
    expect(await canManageBankConnections('A')).toBe(true)
    as('owner')
    expect(await canManageBankConnections('B')).toBe(false)
  })
  it('salda rachunków: właściciel i osoba z „Stan konta”; administrator z samym „bank” – nie', async () => {
    as('admin')
    expect(await canSeeBankBalance('A')).toBe(false)
    as('acc')
    expect(await canSeeBankBalance('A')).toBe(true)
    as('owner')
    expect(await canSeeBankBalance('A')).toBe(true)
  })
})

describe('requireRowCompanyAccess: wiersz bez firmy', () => {
  it('tylko superadmin; zwykły użytkownik → 403, cudzy wiersz → 403', async () => {
    as('owner')
    expect((await requireRowCompanyAccess('notes', 'n-null')).error?.status).toBe(403)
    expect((await requireRowCompanyAccess('notes', 'n-a')).error).toBeUndefined()
    as('acc2')
    expect((await requireRowCompanyAccess('notes', 'n-a')).error?.status).toBe(403)
    as('root', 'super_admin')
    expect((await requireRowCompanyAccess('notes', 'n-null')).error).toBeUndefined()
  })
})

describe('firma usunięta i lista firm z żądania', () => {
  it('właściciel usuniętej firmy nie ma do niej dostępu', async () => {
    as('root')
    expect((await requireCompanyAccess('R')).error).toBeUndefined()
    expect((await requireCompanyAccess('X')).error?.status).toBe(403)
  })
  it('filterAccessibleCompanyIds zostawia tylko firmy tej osoby', async () => {
    const owner = { id: 'owner', role: 'client', email: 'o@t', name: 'o' }
    expect(await filterAccessibleCompanyIds(owner, ['A', 'B', 'R', 'X'])).toEqual(['A'])
  })
})

describe('identyfikatory z żądania należą do tej firmy', () => {
  it('belongsToCompany: rekord innej firmy albo brak firmy → null', async () => {
    expect(await belongsToCompany('notes', 'n-a', 'A')).toBe('n-a')
    expect(await belongsToCompany('notes', 'n-a', 'B')).toBeNull()
    expect(await belongsToCompany('notes', 'n-a', '')).toBeNull()
  })
  it('resolveAdvances: faktura zaliczkowa innej firmy nie zostanie rozliczona', async () => {
    tables.sales_invoices = [
      { id: 'z-a', company_id: 'A', kind: 'ZAL', status: 'issued', gross_total: 100, vat_breakdown: [] },
      { id: 'z-b', company_id: 'B', kind: 'ZAL', status: 'issued', gross_total: 100, vat_breakdown: [] },
    ]
    expect(await resolveAdvances('A', ['z-b'])).toEqual({ error: expect.stringContaining('tej firmy') })
    expect(await resolveAdvances('A', ['z-a', 'z-b'])).toEqual({ error: expect.stringContaining('tej firmy') })
    expect(await resolveAdvances('A', ['z-a'])).toHaveLength(1)
  })
  it('personModuleBlocked liczy rolę tylko w tej firmie (MiSKa wyłączona tej osobie w A, właściciel w B)', async () => {
    tables.company_users.push(
      member('mix', 'A', 'company_admin', ['module:si_msk:none']),
      member('mix', 'B', 'company_owner'),
    )
    expect(await personModuleBlocked('A', 'mix', 'si_msk', false)).toMatch(/не маєте доступу до модуля/)
    expect(await personModuleBlocked('B', 'mix', 'si_msk', false)).toBeNull()
  })
  it('PayU: raport o tym samym numerze pobrany przez inną firmę nie blokuje pobrania', async () => {
    tables.payu_settings = [{ notify_token: 't'.repeat(24), company_id: 'A', pos_id: '1', md5_key_enc: 'x' }]
    tables.payu_reports = [{ company_id: 'B', payu_report_id: 'R1' }]
    const body = JSON.stringify({
      reportId: 'R1',
      reportUrl: 'https://secure.payu.com/api/v2_1/reports/R1',
      status: 'READY',
    })
    const realFetch = globalThis.fetch
    globalThis.fetch = (async () => {
      throw new Error('sieć wyłączona w teście')
    }) as typeof fetch
    try {
      const r = await handleReportNotify('t'.repeat(24), body)
      expect(r).not.toMatchObject({ ignored: 'raport już pobrany' })
      expect(r).toMatchObject({ ok: false, status: 502 })
      tables.payu_reports.push({ company_id: 'A', payu_report_id: 'R1' })
      expect(await handleReportNotify('t'.repeat(24), body)).toMatchObject({ ok: true, ignored: 'raport już pobrany' })
    } finally {
      globalThis.fetch = realFetch
    }
  })
})

describe('ownsRecord (rola Pracownik)', () => {
  const access = (ownOnly: boolean) => ({ ownOnly, user: { id: 'p1' } }) as unknown as CompanyAccess
  it('Pracownik widzi tylko swoje rekordy, inne role – wszystkie', () => {
    expect(ownsRecord(access(true), 'p1')).toBe(true)
    expect(ownsRecord(access(true), 'p2')).toBe(false)
    expect(ownsRecord(access(true), null)).toBe(false)
    expect(ownsRecord(access(false), 'p2')).toBe(true)
  })
})

describe('companyIdsWithView: membersOnly', () => {
  it('superadmin z membersOnly dostaje tylko swoje (nieusunięte) firmy, bez – wszystkie (null)', async () => {
    const root = { id: 'root', role: 'super_admin', email: 'r@t', name: 'r' }
    expect(await companyIdsWithView(root, 'documents')).toBeNull()
    expect(await companyIdsWithView(root, 'documents', { membersOnly: true })).toEqual(['R'])
  })
})

describe('claimPendingWrite (zapis MiSKi do potwierdzenia)', () => {
  // Baza zapisu: update … eq/gt … select … maybeSingle – zwraca zmieniony wiersz
  const pending = () => {
    const rows: Row[] = [
      {
        id: 'w1',
        user_id: 'u1',
        company_id: 'A',
        channel: 'app',
        status: 'pending',
        expires_at: new Date(Date.now() + 600_000).toISOString(),
      },
    ]
    const db = {
      from: () => {
        let patch: Row | null = null
        const f: ((r: Row) => boolean)[] = []
        const q = {
          update: (p: Row) => ((patch = p), q),
          select: () => q,
          eq: (k: string, v: unknown) => (f.push(r => r[k] === v), q),
          gt: (k: string, v: string) => (f.push(r => String(r[k]) > v), q),
          order: () => q,
          limit: () => q,
          maybeSingle: async () => {
            const r = rows.find(x => f.every(g => g(x))) ?? null
            if (r && patch) Object.assign(r, patch)
            return { data: r ? { ...r } : null, error: null }
          },
        }
        return q
      },
    }
    return { db, rows }
  }
  it('inna osoba nie zatwierdzi cudzego zapisu; właściciel zapisu – raz', async () => {
    const { db, rows } = pending()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const d = db as any
    expect(await claimPendingWrite(d, { id: 'w1', userId: 'u2' })).toBeNull()
    expect(rows[0].status).toBe('pending')
    expect((await claimPendingWrite(d, { id: 'w1', userId: 'u1' }))?.id).toBe('w1')
    expect(await claimPendingWrite(d, { id: 'w1', userId: 'u1' })).toBeNull()
  })
})
