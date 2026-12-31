import { describe, expect, it } from 'vitest'
import { dueTier, tierStamp, MEDICAL_COLS } from '@/lib/hr/documents/tiers'
import {
  requiredFor,
  workerCompliance,
  matchesFilter,
  problemKey,
  digestDue,
  type ComplianceWorker,
  type ComplianceDoc,
} from '@/lib/hr/documents/compliance'
import { sanitizeReading, stripDiagnosis, proposalOf } from '@/lib/hr/documents/privacy'
import { pickWorker, workerFromText, nameFromCaption } from '@/lib/hr/documents/intake-core'
import { dueExpiryReminder } from '@/lib/hr/documents/kinds'
import { dueMedicalReminder } from '@/lib/hr/attendance/medical'
import { DT } from '@/lib/hr/documents/docs-texts'

const today = '2026-12-08'

describe('przypomnienia 30, 14 i 7 dni', () => {
  it('wysyła każdy próg raz', () => {
    expect(dueTier(30, {})).toBe('month')
    expect(dueTier(20, { month: 'x' })).toBeNull()
    expect(dueTier(14, { month: 'x' })).toBe('two_weeks')
    expect(dueTier(10, { month: 'x', two_weeks: 'x' })).toBeNull()
    expect(dueTier(7, { month: 'x', two_weeks: 'x' })).toBe('week')
    expect(dueTier(0, { month: 'x', two_weeks: 'x', week: 'x' })).toBeNull()
    expect(dueTier(31, {})).toBeNull()
    expect(dueTier(-1, {})).toBeNull()
  })
  it('przeskoczony próg oznacza wcześniejsze jako wysłane', () => {
    expect(dueTier(5, {})).toBe('week')
    const s = tierStamp('week', {}, MEDICAL_COLS, 'T')
    expect(s).toEqual({
      medical_reminder_week_sent_at: 'T',
      medical_reminder_month_sent_at: 'T',
      medical_reminder_2w_sent_at: 'T',
    })
    expect(tierStamp('two_weeks', { month: 'old' }, MEDICAL_COLS, 'T')).toEqual({ medical_reminder_2w_sent_at: 'T' })
  })
  it('dokumenty i badania używają progu 14 dni', () => {
    expect(
      dueExpiryReminder({ kind: 'training', valid_until: '2026-12-20', expiry_reminder_month_sent_at: 'x' }, today),
    ).toBe('two_weeks')
    expect(
      dueExpiryReminder({ kind: 'training', valid_until: '2026-12-20', review_status: 'rejected' }, today),
    ).toBeNull()
    expect(
      dueMedicalReminder({ medical_exam_valid_until: '2026-12-21', medical_reminder_month_sent_at: 'x' }, today),
    ).toBe('two_weeks')
  })
})

const worker = (o: Partial<ComplianceWorker> = {}): ComplianceWorker => ({
  id: 'w1',
  first_name: 'Jan',
  last_name: 'Kowalski',
  position: 'Spawacz',
  contract_type: 'employment_contract',
  active: true,
  ...o,
})
const doc = (o: Partial<ComplianceDoc>): ComplianceDoc => ({
  id: 'd' + Math.random(),
  worker_id: 'w1',
  kind: 'medical',
  title: null,
  valid_until: null,
  ...o,
})
const reqs = [
  { id: 'r1', position: 'spawacz', kind: 'license', title: 'Uprawnienia spawalnicze' },
  { id: 'r2', position: '*', kind: 'training', title: 'Szkolenie BHP' },
  { id: 'r3', position: 'Kierowca', kind: 'psychotech', title: null },
]

describe('wymagane dokumenty na stanowisku', () => {
  it('stanowisko bez względu na wielkość liter, wszyscy i badania przy umowie o pracę', () => {
    expect(requiredFor(worker(), reqs).map(r => r.kind)).toEqual(['license', 'training'])
    expect(requiredFor(worker({ position: 'Kierowca', contract_type: 'civil_law' }), reqs).map(r => r.kind)).toEqual([
      'psychotech',
      'training',
    ])
  })
  it('liczy brakujące, wygasające, przeterminowane i do zatwierdzenia', () => {
    const docs = [
      doc({ kind: 'medical', valid_until: '2026-12-01' }),
      doc({ kind: 'training', valid_until: '2026-12-20', review_status: 'approved' }),
      doc({ kind: 'certificate', valid_until: '2027-06-01', review_status: 'pending' }),
      doc({ kind: 'diploma', valid_until: null }),
    ]
    const c = workerCompliance(worker(), docs, reqs, today)
    expect(c.counts).toEqual({ missing: 1, expired: 1, expiring: 1, pending: 1 })
    expect(c.items.find(i => i.kind === 'license')?.status).toBe('missing')
    expect(c.items.some(i => i.kind === 'diploma')).toBe(false)
    expect(matchesFilter(c.counts, 'missing')).toBe(true)
    expect(matchesFilter({ missing: 0, expired: 0, expiring: 0, pending: 0 }, 'problems')).toBe(false)
  })
  it('zastąpione i odrzucone się nie liczą, wybiera najdłużej ważny', () => {
    const docs = [
      doc({ kind: 'training', valid_until: '2026-01-01' }),
      doc({ kind: 'training', valid_until: '2029-01-01' }),
      doc({ kind: 'license', valid_until: '2030-01-01', review_status: 'rejected' }),
      doc({ kind: 'license', valid_until: '2030-01-01', replaced_by: 'x' }),
    ]
    const c = workerCompliance(worker({ contract_type: null }), docs, reqs, today)
    expect(c.items.find(i => i.kind === 'training')?.status).toBe('ok')
    expect(c.items.find(i => i.kind === 'license')?.status).toBe('missing')
  })
  it('медогляд, вписаний лише в картці особи, враховується', () => {
    const c = workerCompliance(
      worker({ medical_exam_valid_until: '2028-01-01' }),
      [],
      [{ id: 'm', position: '*', kind: 'medical', title: null }],
      today,
    )
    expect(c.items).toEqual([expect.objectContaining({ kind: 'medical', status: 'ok' })])
  })
})

describe('powiadomienia o brakach', () => {
  const rows = [
    {
      worker: { id: 'w1' },
      items: [
        { kind: 'medical', status: 'missing' },
        { kind: 'training', status: 'expiring' },
      ],
    },
  ] as never
  it('klucz tylko z braków i przeterminowanych', () => {
    expect(problemKey(rows)).toBe('w1:medical:missing')
  })
  it('nowy problem od razu, bez zmian co 7 dni', () => {
    const now = Date.parse('2026-12-08T10:00:00Z')
    expect(digestDue('a', null, now)).toBe(true)
    expect(digestDue('', null, now)).toBe(false)
    expect(digestDue('a|b', { key: 'a', created_at: '2026-12-07T10:00:00Z' }, now)).toBe(true)
    expect(digestDue('a', { key: 'a|b', created_at: '2026-12-07T10:00:00Z' }, now)).toBe(false)
    expect(digestDue('a', { key: 'a', created_at: '2026-12-01T09:00:00Z' }, now)).toBe(true)
  })
  it('treść powiadomienia', () => {
    const m = DT.digest({ missing: 2, expired: 1, people: ['Jan Kowalski'] })
    expect(m.title).toContain('2 відсутні документи')
    expect(m.body).toContain('Jan Kowalski')
  })
})

describe('bez danych medycznych', () => {
  it('badania bez streszczenia i kroków', () => {
    expect(sanitizeReading('medical', { summary: 'Zdolny, rozpoznanie: nadciśnienie I10', actions: ['x'] })).toEqual({
      summary: null,
      actions: [],
    })
  })
  it('L4 bez kodu choroby i rozpoznania', () => {
    const r = sanitizeReading('sick_leave', {
      summary: 'Zwolnienie 1–14.12.2026, kod J06.9, rozpoznanie: infekcja górnych dróg oddechowych.',
      actions: [],
    })
    expect(r.summary).not.toMatch(/J06|infekcja/)
    expect(r.summary).toContain('1–14.12.2026')
    expect(stripDiagnosis('Діагноз: грип. Період 1–5.12')).not.toMatch(/грип/)
  })
  it('propozycja AI ma tylko rodzaj, nazwę, numer i daty', () => {
    expect(
      Object.keys(
        proposalOf({
          doc_kind: 'medical',
          title: 't',
          doc_number: '1',
          issued_on: null,
          valid_until: null,
          summary: 'x',
        } as never),
      ).sort(),
    ).toEqual(['doc_number', 'issued_on', 'kind', 'title', 'valid_until'])
  })
})

describe('WhatsApp: osoba i podpis', () => {
  const ws = [
    { id: 'a', first_name: 'Jan', last_name: 'Kowalski' },
    { id: 'b', first_name: 'Anna', last_name: 'Nowak' },
    { id: 'c', first_name: 'Олег', last_name: 'Шевченко' },
  ]
  it('imię i nazwisko z podpisu, także cyrylica', () => {
    expect(workerFromText('badania Jan Kowalski', ws)?.worker.id).toBe('a')
    expect(workerFromText('BHP Nowak', ws)?.worker.id).toBe('b')
    expect(workerFromText('медогляд Олег Шевченко', ws)?.worker.id).toBe('c')
    expect(workerFromText('badania', ws)).toBeNull()
  })
  it('gdy podpis bez osoby – nazwisko z dokumentu', () => {
    expect(pickWorker('uprawnienia SEP', { first_name: 'Anna', last_name: 'NOWAK' }, ws)?.worker.id).toBe('b')
  })
  it('розпізнає підписи документів працівника, але не рахунок за медогляд', () => {
    const n = (t: string) =>
      t
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
    expect(DT.wa.hint.test(n('медогляд Олег Шевченко'))).toBe(true)
    expect(DT.wa.hint.test(n('охорона праці Петренко'))).toBe(true)
    expect(DT.wa.hint.test(n('посвідчення електробезпека Іваненко'))).toBe(true)
    expect(DT.wa.notHr.test(n('рахунок за медогляд'))).toBe(true)
    expect(DT.wa.hint.test(n('рахунок за пальне'))).toBe(false)
    expect(nameFromCaption('медогляд Олег Шевченко', DT.wa.hint)).toBe('Олег Шевченко')
  })
})
