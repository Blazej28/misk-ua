import { describe, expect, it } from 'vitest'
import {
  cleanInspectionInput,
  guessDeviceCategory,
  inspectionStatus,
  nameKey,
  operatorMatches,
  reminderDates,
  sortInspections,
  suggestDueDate,
} from '@/lib/equipment/core'
import { EQUIPMENT_WORDS, TYPICAL_MONTHS } from '@/lib/equipment/texts'
import { EXTRA_KINDS, KIND_LABELS, OPERATOR_KINDS } from '@/lib/hr/documents/kinds'

const W = EQUIPMENT_WORDS.categories
const VEH = '11111111-2222-3333-4444-555555555555'

describe('badania sprzętu – terminy', () => {
  it('status: po terminie, termin się zbliża (30 dni), ważne, bez terminu', () => {
    expect(inspectionStatus('2026-12-01', '2026-12-14')).toBe('expired')
    expect(inspectionStatus('2027-01-10', '2026-12-14')).toBe('expiring')
    expect(inspectionStatus('2027-06-01', '2026-12-14')).toBe('valid')
    expect(inspectionStatus(null, '2026-12-14')).toBe('none')
  })

  it('przypomnienia 30, 14 i 7 dni przed terminem – tylko te, które jeszcze nie minęły', () => {
    expect(reminderDates('2027-02-01', '2026-12-14').map(r => r.days)).toEqual([30, 14, 7])
    expect(reminderDates('2026-12-25', '2026-12-14')).toEqual([{ date: '2026-12-18', days: 7 }])
    expect(reminderDates('2026-12-01', '2026-12-14')).toEqual([])
  })

  it('podpowiedź terminu z typowego okresu (UDT co rok, tachograf co 2 lata, koniec miesiąca)', () => {
    expect(suggestDueDate('2026-03-15', TYPICAL_MONTHS.udt_periodic)).toBe('2027-03-15')
    expect(suggestDueDate('2025-01-31', TYPICAL_MONTHS.tachograph)).toBe('2027-01-31')
    expect(suggestDueDate('2026-01-31', 1)).toBe('2026-02-28')
    expect(suggestDueDate(null, 12)).toBeNull()
  })

  it('kolejność: najbliższy termin na górze, bez terminu na końcu', () => {
    const s = sortInspections([
      { dueDate: null, subjectName: 'A' },
      { dueDate: '2027-05-01', subjectName: 'B' },
      { dueDate: '2026-11-01', subjectName: 'C' },
    ])
    expect(s.map(x => x.subjectName)).toEqual(['C', 'B', 'A'])
  })
})

describe('badania sprzętu – formularz', () => {
  it('sprzęt z listy wymaga id, inny sprzęt – nazwy; pusty termin liczy się z typowego okresu', () => {
    expect(cleanInspectionInput({ subject_kind: 'vehicle', subject_name: 'WX 123' }).ok).toBe(false)
    expect(cleanInspectionInput({ subject_kind: 'other', subject_name: ' ' }).ok).toBe(false)
    const r = cleanInspectionInput(
      { subject_kind: 'vehicle', subject_id: VEH, subject_name: 'WX 123', kind: 'tachograph', last_date: '2026-05-10' },
      TYPICAL_MONTHS,
    )
    expect(r.ok && r.value.dueDate).toBe('2028-05-10')
    expect(r.ok && r.value.deviceCategory).toBeNull()
  })

  it('rodzaj urządzenia tylko przy badaniu UDT; zła data = błąd', () => {
    const r = cleanInspectionInput({
      subject_kind: 'other',
      subject_name: 'Навантажувач',
      kind: 'udt_periodic',
      device_category: 'forklift',
      subject_id: VEH,
    })
    expect(r.ok && r.value).toMatchObject({ subjectId: null, deviceCategory: 'forklift' })
    expect(cleanInspectionInput({ subject_kind: 'other', subject_name: 'X', due_date: '2026-02-30' })).toEqual({
      ok: false,
      error: 'dates',
    })
  })
})

describe('uprawnienia operatorów', () => {
  it('rodzaj urządzenia z nazwy sprzętu', () => {
    expect(guessDeviceCategory('Навантажувач Toyota 8FBE15', W)).toBe('forklift')
    expect(guessDeviceCategory('Ножичний підйомник JLG', W)).toBe('platform')
    expect(guessDeviceCategory('Кран-маніпулятор Palfinger', W)).toBe('crane')
    expect(guessDeviceCategory('Дриль Hilti', W)).toBeNull()
  })

  it('zaświadczenie UDT pasuje do rodzaju urządzenia, upoważnienie – też do nazwy sprzętu', () => {
    const udt = { title: 'Посвідчення оператора навантажувача' }
    expect(operatorMatches(udt, 'forklift', 'Навантажувач Toyota', W)).toBe(true)
    expect(operatorMatches(udt, 'platform', 'Підйомник JLG', W)).toBe(false)
    expect(operatorMatches({ title: 'Наказ про допуск: Genie GS1930' }, 'crane', 'Genie GS1930', W)).toBe(
      true,
    )
    expect(operatorMatches({ title: null }, null, 'Cokolwiek', W)).toBe(true)
  })

  it('imię i nazwisko porównywane bez kolejności, wielkości liter i polskich znaków', () => {
    expect(nameKey('Шевченко Йосип')).toBe(nameKey('йосип  ШЕВЧЕНКО'))
    expect(nameKey('Іван Коваль')).not.toBe(nameKey('Іван Ковальчук'))
  })

  it('nowe rodzaje uprawnień w kartotece (dokumenty dodatkowe z ważnością)', () => {
    for (const k of OPERATOR_KINDS) {
      expect(KIND_LABELS[k]).toBeTruthy()
      expect(EXTRA_KINDS).toContain(k)
    }
  })
})
