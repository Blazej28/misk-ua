import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { cleanPolicyInput } from '@/lib/insurance/policy-input'
import { dueReminder, daysUntil, reminderMessage, todayInPoland } from '@/lib/insurance/reminders'

describe('cleanPolicyInput (Dodaj polisę)', () => {
  const clientForm = {
    company_id: 'c1',
    policy_number: 'OC/1',
    policy_type: 'oc_auto',
    insurer_name: 'PZU',
    end_date: '2027-01-31',
    premium_amount: '',
    source: 'manual',
  }

  it('formularz klienta bez daty początku: przyjmuje dzisiejszą datę', () => {
    const r = cleanPolicyInput(clientForm)
    expect(r.error).toBeUndefined()
    expect(r.fields.start_date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(r.fields.premium_amount).toBe(0)
  })

  it('puste daty i kwoty z formularza zamienia na NULL, a nie na ""', () => {
    const r = cleanPolicyInput({ ...clientForm, start_date: '2026-02-01', next_payment_date: '', next_payment_amount: null, agent_name: '' })
    expect(r.error).toBeUndefined()
    expect(r.fields.next_payment_date).toBeNull()
    expect(r.fields.next_payment_amount).toBeNull()
    expect(r.fields.agent_name).toBeNull()
  })

  it('pomija nieznane pola (np. id, status ustawiany z zewnątrz)', () => {
    const r = cleanPolicyInput({ ...clientForm, id: 'x', hacker: 1 })
    expect(r.fields).not.toHaveProperty('id')
    expect(r.fields).not.toHaveProperty('hacker')
  })

  it('wymaga daty końca i poprawnej kolejności dat', () => {
    expect(cleanPolicyInput({ ...clientForm, end_date: '' }).error).toContain('data końca')
    expect(cleanPolicyInput({ ...clientForm, start_date: '2027-02-01' }).error).toContain('wcześniejsza')
  })

  it('edycja: tylko przesłane pola', () => {
    const r = cleanPolicyInput({ id: 'p1', reminders_enabled: false }, true)
    expect(r.error).toBeUndefined()
    expect(r.fields).toEqual({ reminders_enabled: false })
  })
})

describe('przypomnienia o polisie', () => {
  const today = '2026-11-23'
  it('miesiąc przed końcem', () => {
    expect(dueReminder({ end_date: '2026-12-23' }, today)).toBe('month')
    expect(dueReminder({ end_date: '2026-12-24' }, today)).toBeNull()
    expect(dueReminder({ end_date: '2026-12-23', reminder_month_sent_at: 'x' }, today)).toBeNull()
  })
  it('tydzień przed końcem, nawet gdy miesięczne poszło', () => {
    expect(dueReminder({ end_date: '2026-11-30', reminder_month_sent_at: 'x' }, today)).toBe('week')
    expect(dueReminder({ end_date: '2026-11-30', reminder_week_sent_at: 'x' }, today)).toBeNull()
  })
  it('polisa już wygasła: bez przypomnień', () => {
    expect(dueReminder({ end_date: '2026-11-22' }, today)).toBeNull()
  })
  it('liczy dni i treść', () => {
    expect(daysUntil('2026-11-30', today)).toBe(7)
    const m = reminderMessage({ policy_number: 'OC/1', policy_type: 'oc_auto', insurer_name: 'PZU', end_date: '2026-11-30' }, today)
    expect(m.title).toContain('za 7 dni')
    expect(m.body).toContain('30.11.2026')
  })
  it('data w Polsce', () => {
    expect(todayInPoland(new Date('2026-11-23T23:30:00Z'))).toBe('2026-11-24')
  })
})
