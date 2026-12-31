import { describe, expect, it } from 'vitest'
import {
  annualState,
  documentsReminderDue,
  dueDateFor,
  markPeriod,
  obligationState,
  reminderDue,
  suggestedTemplates,
  templateApplies,
  upoState,
} from '@/lib/office/core'

describe('panel biura: szablony i terminy', () => {
  it('termin w następnym miesiącu, przycięty do końca miesiąca', () => {
    expect(dueDateFor('2026-11', 20)).toBe('2026-12-20')
    expect(dueDateFor('2026-12', 25)).toBe('2027-01-25')
    expect(dueDateFor('2027-01', 31)).toBe('2027-02-28')
  })
  it('pozycja kwartalna tylko w ostatnim miesiącu kwartału', () => {
    expect(templateApplies({ cycle: 'quarterly', active: true }, '2026-09')).toBe(true)
    expect(templateApplies({ cycle: 'quarterly', active: true }, '2026-10')).toBe(false)
    expect(templateApplies({ cycle: 'monthly', active: false }, '2026-10')).toBe(false)
  })
  it('podpowiedź pozycji wg formy', () => {
    expect(suggestedTemplates({ legal_form: 'jdg', tax_form: 'liniowy', vat_payer: true })).toEqual([
      'ZUS',
      'VAT',
      'PIT',
      'FEE',
    ])
    expect(
      suggestedTemplates({ legal_form: 'spolka_zoo', tax_form: 'cit_9', vat_payer: false, employees: true }),
    ).toEqual(['ZUS', 'PIT4', 'CIT', 'FEE'])
    expect(suggestedTemplates({})).toEqual(['ZUS', 'VAT', 'PIT', 'FEE'])
  })
})

describe('przypomnienia', () => {
  const base = {
    amount: 100,
    paid_amount: 0,
    due_date: '2026-12-20',
    sent_at: '2026-12-05T10:00:00Z',
    status: 'pending',
  }
  it('X dni po terminie, raz, bez potwierdzenia klienta', () => {
    expect(reminderDue(base, '2026-12-22', 3)).toBe(false)
    expect(reminderDue(base, '2026-12-23', 3)).toBe(true)
    expect(reminderDue({ ...base, reminder_sent_at: '2026-12-23' }, '2026-12-24', 3)).toBe(false)
    expect(reminderDue({ ...base, client_paid_at: '2026-12-21' }, '2026-12-24', 3)).toBe(false)
    expect(reminderDue({ ...base, paid_amount: 100 }, '2026-12-24', 3)).toBe(false)
    expect(reminderDue({ ...base, sent_at: null }, '2026-12-24', 3)).toBe(false)
    expect(reminderDue(base, '2026-12-24', null)).toBe(false)
  })
  it('dokumenty: 3 dni przed wybranym dniem, raz w miesiącu', () => {
    expect(documentsReminderDue({ day: 10, sentMonth: null, today: '2026-12-06', confirmed: false })).toBe(false)
    expect(documentsReminderDue({ day: 10, sentMonth: null, today: '2026-12-07', confirmed: false })).toBe(true)
    expect(documentsReminderDue({ day: 10, sentMonth: '2026-12', today: '2026-12-08', confirmed: false })).toBe(false)
    expect(documentsReminderDue({ day: 10, sentMonth: null, today: '2026-12-08', confirmed: true })).toBe(false)
    expect(documentsReminderDue({ day: 10, sentMonth: null, today: '2026-12-11', confirmed: false })).toBe(false)
    expect(documentsReminderDue({ day: 2, sentMonth: null, today: '2026-12-01', confirmed: false })).toBe(true)
  })
})

describe('tablica statusów', () => {
  const sent = { amount: 100, paid_amount: 0, due_date: '2026-12-20', sent_at: 'x', status: 'pending' }
  it('stan zobowiązań', () => {
    expect(obligationState([], '2026-12-01')).toBe('none')
    expect(obligationState([{ ...sent, sent_at: null }], '2026-12-01')).toBe('draft')
    expect(obligationState([sent], '2026-12-01')).toBe('sent')
    expect(obligationState([sent], '2026-12-21')).toBe('overdue')
    expect(obligationState([{ ...sent, client_paid_at: 'y' }], '2026-12-21')).toBe('client_paid')
    expect(obligationState([{ ...sent, paid_amount: 40 }], '2026-12-10')).toBe('partial')
    expect(obligationState([{ ...sent, paid_amount: 100, status: 'paid' }], '2026-12-21')).toBe('paid')
  })
  it('UPO, roczne i okres oznaczenia', () => {
    expect(upoState({ vatPayer: false, jpkGenerated: false })).toBe('na')
    expect(upoState({ vatPayer: true, jpkGenerated: true })).toBe('in_progress')
    expect(annualState([])).toBe('todo')
    expect(annualState(['draft'])).toBe('in_progress')
    expect(annualState(['sent', 'accepted'])).toBe('done')
    expect(markPeriod('annual', '2026-11')).toBe('2025')
    expect(markPeriod('upo', '2026-11')).toBe('2026-11')
  })
})
