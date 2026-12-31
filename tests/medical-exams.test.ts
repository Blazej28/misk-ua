import { describe, it, expect } from 'vitest'
import {
  medicalStatus,
  medicalAlerts,
  dueMedicalReminder,
  medicalReminderMessage,
  medicalText,
} from '@/lib/hr/attendance/medical'

const base = { id: '1', active: true }
const today = '2026-11-23'

describe('badania lekarskie', () => {
  it('umowa o pracę bez badań = brak, zlecenie bez badań = nic', () => {
    expect(medicalStatus({ ...base, contract_type: 'employment_contract' }, today).status).toBe('missing')
    expect(medicalStatus({ ...base, contract_type: 'civil_law' }, today).status).toBe('none')
  })
  it('wygasłe, kończące się i ważne', () => {
    expect(medicalStatus({ ...base, medical_exam_valid_until: '2026-11-22' }, today).status).toBe('expired')
    expect(medicalStatus({ ...base, medical_exam_valid_until: '2026-12-20' }, today)).toEqual({
      status: 'expiring',
      days: 27,
    })
    expect(medicalStatus({ ...base, medical_exam_valid_until: '2027-06-01' }, today).status).toBe('ok')
  })
  it('lista ostrzeżeń pomija nieaktywnych i ważne', () => {
    const list = medicalAlerts(
      [
        { id: 'a', active: true, contract_type: 'employment_contract' },
        { id: 'b', active: false, contract_type: 'employment_contract' },
        { id: 'c', active: true, medical_exam_valid_until: '2027-06-01' },
        { id: 'd', active: true, medical_exam_valid_until: '2026-11-30' },
      ],
      today,
    )
    expect(list.map(x => x.worker.id)).toEqual(['a', 'd'])
  })
  it('przypomnienia 30 i 7 dni, każde raz', () => {
    expect(dueMedicalReminder({ medical_exam_valid_until: '2026-12-20' }, today)).toBe('month')
    expect(
      dueMedicalReminder({ medical_exam_valid_until: '2026-12-20', medical_reminder_month_sent_at: 'x' }, today),
    ).toBeNull()
    expect(
      dueMedicalReminder({ medical_exam_valid_until: '2026-11-28', medical_reminder_month_sent_at: 'x' }, today),
    ).toBe('week')
    expect(dueMedicalReminder({ medical_exam_valid_until: '2027-02-01' }, today)).toBeNull()
    expect(dueMedicalReminder({ medical_exam_valid_until: '2026-11-01' }, today)).toBeNull()
  })
  it('treść przypomnienia i opis', () => {
    const m = medicalReminderMessage(
      { first_name: 'Jan', last_name: 'Nowak', medical_exam_valid_until: '2026-11-30' },
      today,
    )
    expect(m.title).toBe('Badania lekarskie kończą się za 7 dni: Jan Nowak')
    expect(medicalText({ status: 'expired', days: -1 }, '2026-11-22')).toBe('badania wygasły 22.11.2026')
  })
})
