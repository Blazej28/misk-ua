import { describe, expect, it } from 'vitest'
import {
  canDeleteDocument,
  dueExpiryReminder,
  expiryReminderMessage,
  expiryStatus,
  expiryText,
  isExtraKind,
  keepUntilYear,
  KINDS,
} from '@/lib/hr/documents/kinds'
import { HR_DOC_KINDS, toHrReading } from '@/lib/hr/contracts/ai'
import { extraFields } from '@/lib/hr/documents/server'

const today = '2026-12-03'

describe('dokumenty dodatkowe: ważność', () => {
  it('rozpoznaje stan ważności', () => {
    expect(expiryStatus({ valid_until: '2026-12-01' }, today).status).toBe('expired')
    expect(expiryStatus({ valid_until: '2026-12-20' }, today)).toEqual({ status: 'expiring', days: 17 })
    expect(expiryStatus({ valid_until: '2027-06-01' }, today).status).toBe('ok')
    expect(expiryStatus({ valid_until: null }, today).status).toBe('none')
    expect(expiryStatus({ valid_until: '2026-12-01', replaced_by: 'x' }, today).status).toBe('replaced')
    expect(expiryText(expiryStatus({ valid_until: '2026-12-04' }, today), '2026-12-04')).toBe(
      'ważny do 04.12.2026 (jutro)',
    )
    expect(expiryText({ status: 'none', days: null }, null)).toBe('bezterminowo')
  })

  it('przypomina raz 30 i raz 7 dni przed; pomija badania, pobyt i pracę (mają własne przypomnienia)', () => {
    const d = { kind: 'license', valid_until: '2026-12-20' }
    expect(dueExpiryReminder(d, today)).toBe('month')
    expect(dueExpiryReminder({ ...d, expiry_reminder_month_sent_at: 'x' }, today)).toBeNull()
    expect(dueExpiryReminder({ ...d, valid_until: '2026-12-08', expiry_reminder_month_sent_at: 'x' }, today)).toBe(
      'week',
    )
    expect(dueExpiryReminder({ ...d, valid_until: '2027-03-01' }, today)).toBeNull()
    expect(dueExpiryReminder({ ...d, replaced_by: 'nowy' }, today)).toBeNull()
    expect(dueExpiryReminder({ kind: 'medical', valid_until: '2026-12-20' }, today)).toBeNull()
    expect(dueExpiryReminder({ kind: 'residence_card', valid_until: '2026-12-20' }, today)).toBeNull()
    expect(dueExpiryReminder({ kind: 'height_work', valid_until: '2026-12-20' }, today)).toBe('month')
  })

  it('treść przypomnienia', () => {
    const m = expiryReminderMessage(
      { kind: 'height_work', name: 'skan.pdf', title: null, doc_number: 'W/12', valid_until: '2026-12-10' },
      'Jan Kowalski',
      today,
    )
    expect(m.title).toBe('Badania wysokościowe traci ważność za 7 dni: Jan Kowalski')
    expect(m.body).toContain('nr W/12')
    expect(m.body).toContain('10.12.2026')
  })

  it('nowe rodzaje są w bazie, w AI i w sekcji dodatkowej', () => {
    for (const k of [
      'height_work',
      'psychotech',
      'sanitary',
      'license',
      'certificate',
      'diploma',
      'residence_card',
      'work_permit',
      'passport',
    ]) {
      expect(KINDS).toContain(k)
      expect(HR_DOC_KINDS as readonly string[]).toContain(k)
      expect(isExtraKind(k)).toBe(true)
    }
    expect(isExtraKind('contract')).toBe(false)
    // „Inny wymagany dokument” wybiera się tylko ręcznie (AI go nie proponuje)
    expect([...HR_DOC_KINDS].sort()).toEqual(KINDS.filter(k => k !== 'required_other').sort())
  })
})

describe('odczyt AI i pola formularza', () => {
  it('czyta numer i daty dokumentu dodatkowego', () => {
    const r = toHrReading({
      doc_kind: 'license',
      title: ' Uprawnienia  SEP E ',
      doc_number: 'E/123/26',
      issued_on: '2026-01-10',
      valid_until: '2031-01-09',
    })!
    expect(r.doc_kind).toBe('license')
    expect(r.title).toBe('Uprawnienia SEP E')
    expect(r.valid_until).toBe('2031-01-09')
    expect(
      toHrReading({ doc_kind: 'medical', issued_on: '2026-05-01', valid_until: '2025-05-01' })!.valid_until,
    ).toBeNull()
  })

  it('przyjmuje tylko przesłane pola i poprawne daty', () => {
    expect(extraFields({ title: 'x' })).toEqual({ title: 'x' })
    expect(extraFields({ valid_until: 'jutro', issued_on: '2026-01-01' })).toEqual({
      valid_until: null,
      issued_on: '2026-01-01',
    })
    expect(extraFields({ valid_until: '2025-01-01', issued_on: '2026-01-01' }).valid_until).toBeNull()
  })
})

describe('przechowywanie dokumentacji', () => {
  const now = Date.parse('2026-12-03T12:00:00Z')
  it('umowę można usunąć tylko w ciągu doby od wgrania', () => {
    expect(canDeleteDocument({ kind: 'contract', created_at: '2026-12-03T08:00:00Z' }, now)).toBe(true)
    expect(canDeleteDocument({ kind: 'contract', created_at: '2026-11-01T08:00:00Z' }, now)).toBe(false)
    expect(canDeleteDocument({ kind: 'work_certificate', created_at: '2026-11-01T08:00:00Z' }, now)).toBe(false)
    expect(canDeleteDocument({ kind: 'license', created_at: '2026-11-01T08:00:00Z' }, now)).toBe(true)
  })
  it('kartotekę przechowujemy 10 lat od roku zakończenia', () => {
    expect(keepUntilYear('2025-06-30', today)).toBe(2035)
    expect(keepUntilYear(null, today)).toBe(2036)
    expect(keepUntilYear('2027-06-30', today)).toBe(2036)
  })
})
