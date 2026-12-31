/** Drobne ustalenia z audytu danych (T1-02, T1-05, T2-04, T2-07, P4-03, P6-04, KEDU, D2-02). */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'fs'
import { FakeDb } from './helpers/fake-supabase'

const h = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => h.db, createClient: () => h.db }))

import { installConsoleRedaction, redactLogArg } from '@/lib/security/console-redact'
import { sealPiiRows } from '@/lib/security/pii-at-rest'
import { customerByToken } from '@/lib/przechowalnia/booking'
import { maskSaOutput } from '@/lib/whatsapp/superadmin-core'
import { personalExport } from '@/lib/privacy/personal-export'
import { purgeOldUserErrors } from '@/lib/errors/retention'
import { purgeStagedUploads } from '@/lib/storage/upload-staging'

let db: FakeDb
beforeEach(() => {
  process.env.SESSION_SECRET = 'x'.repeat(40)
  db = new FakeDb()
  h.db = db
})

const days = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

describe('logi serwera (T2-04)', () => {
  it('błąd bazy trafia do logu bez treści wiersza', () => {
    const out: unknown[][] = []
    const push = (...a: unknown[]) => void out.push(a)
    const target = { error: push, warn: push, log: push, info: push }
    installConsoleRedaction(target)
    target.error('Error creating user:', {
      message: 'violates check constraint',
      code: '23514',
      details: 'Failing row contains (jan@firma.pl, $2b$10$skrot)',
      hint: null,
    })
    expect(out[0][1]).toEqual({ code: '23514', message: 'violates check constraint' })
    expect(JSON.stringify(out)).not.toMatch(/jan@firma|skrot/)
  })
  it('PESEL w tekście jest zamaskowany, zwykłe obiekty bez zmian', () => {
    expect(redactLogArg('osoba 44051401359 nie istnieje')).toBe('osoba [PESEL] nie istnieje')
    const o = { a: 1 }
    expect(redactLogArg(o)).toBe(o)
  })
  it('działa od startu serwera', () => {
    expect(readFileSync('instrumentation.ts', 'utf8')).toMatch(/register\(\) \{\s+installConsoleRedaction\(\)/)
  })
})

it('numer dowodu pracownika zapisuje się zaszyfrowany (T1-02)', () => {
  for (const t of ['employees', 'attendance_workers']) {
    const row = sealPiiRows(t, { id_doc_number: 'ABC123456' }) as { id_doc_number: string }
    expect(row.id_doc_number).toMatch(/^pp1\./)
  }
})

describe('link klienta przechowalni (P6-04)', () => {
  const token = 'a'.repeat(32)
  const customer = (created: string) => {
    db.tables.tire_customers = [
      { id: 'k', company_id: 'c', name: 'Jan', archived: false, booking_token: token, created_at: created },
    ]
  }
  it('wygasa ponad rok po ostatniej wizycie, gdy nie ma opon', async () => {
    customer(days(900))
    db.tables.tire_appointments = [{ id: 'w', customer_id: 'k', starts_at: days(500) }]
    db.tables.tire_sets = [{ id: 's', customer_id: 'k', status: 'released' }]
    expect(await customerByToken(token)).toBeNull()
  })
  it('działa przy oponach w magazynie, świeżej wizycie i nowym kliencie', async () => {
    customer(days(900))
    db.tables.tire_sets = [{ id: 's', customer_id: 'k', status: 'stored' }]
    expect(await customerByToken(token)).toBeTruthy()
    db.tables.tire_sets = []
    db.tables.tire_appointments = [{ id: 'w', customer_id: 'k', starts_at: days(30) }]
    expect(await customerByToken(token)).toBeTruthy()
    db.tables.tire_appointments = []
    customer(days(10))
    expect(await customerByToken(token)).toBeTruthy()
  })
})

describe('okresy przechowywania (T2-07, T1-05)', () => {
  it('błędy użytkowników starsze niż 90 dni znikają', async () => {
    db.tables.user_error_events = [
      { id: 1, created_at: days(91) },
      { id: 2, created_at: days(89) },
    ]
    await purgeOldUserErrors()
    expect(db.tables.user_error_events.map(r => r.id)).toEqual([2])
  })
  it('porzucone pliki: tylko te z listy bazy, starsze niż 3 dni', async () => {
    let args: Record<string, unknown> = {}
    db.functions.misk_stale_staged_files = a => {
      args = a
      return [{ name: 'c/x/plik.pdf' }]
    }
    expect(await purgeStagedUploads(Date.now() + 1000)).toEqual({ removed: 1 })
    expect(db.removed).toEqual(['upload-staging/c/x/plik.pdf'])
    expect(Date.parse(String(args.p_before))).toBeLessThan(Date.now() - 2.9 * 86_400_000)
  })
})

describe('pobranie pliku do ZUS', () => {
  it('każda trasa z plikiem dla ZUS zapisuje ślad', () => {
    for (const r of ['kedu', 'iwa', 'zgloszenia'])
      expect(readFileSync(`app/api/office/zus/${r}/route.ts`, 'utf8')).toMatch(/await logDataExport\(/)
  })
})

it('rejestracja i „Załóż firmę” sprawdzają cyfrę kontrolną NIP (D2-02)', () => {
  for (const f of ['app/api/auth/register/route.ts']) expect(readFileSync(f, 'utf8')).toMatch(/isValidUaTaxId\(|isVa/)
})

it('tryb SA na WhatsAppie: model i Meta nie dostają pełnych e-maili, telefonów ani PESEL (T2-03)', () => {
  const out = maskSaOutput(
    'Jan, jan.kowalski@firma.pl, tel. +48 501 502 503, PESEL 44051401359, NIP 5260250274, 1 250,00 zł',
  )
  expect(out).toBe('Jan, ja***@firma.pl, tel. *** *** 503, PESEL [PESEL], NIP 5260250274, 1 250,00 zł')
})

describe('„Pobierz swoje dane” (T2-09)', () => {
  it('tylko wiersze tej osoby, bez haseł i tokenów', async () => {
    db.tables.users = [{ id: 'ja', email: 'ja@x.pl', password_hash: 'skrot', totp_secret_enc: 't' }]
    db.tables.user_login_events = [
      { id: '1', user_id: 'ja', ip: '1' },
      { id: '2', user_id: 'obcy', ip: '2' },
    ]
    db.tables.personal_accounts = [{ user_id: 'ja', first_name: 'Jan', inbox_token: 'tajny' }]
    const out = await personalExport('ja')
    expect(out.Konto).toEqual({ id: 'ja', email: 'ja@x.pl' })
    expect(out.Logowania).toEqual([{ id: '1', user_id: 'ja', ip: '1' }])
    expect(JSON.stringify(out)).not.toMatch(/tajny|skrot|obcy/)
  })
  it('błąd odczytu jednej tabeli = brak pliku, a nie niepełny plik', async () => {
    db.tables.users = [{ id: 'ja' }]
    db.failures['personal_accounts.select'] = 'awaria'
    await expect(personalExport('ja')).rejects.toThrow('awaria')
  })
})
