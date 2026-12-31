import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { cleanPolicyInput, cleanFileUrl } from '@/lib/insurance/policy-input'
import { fillEmpty } from '@/components/insurance/policy-files'
import {
  daysUntil,
  outboxMessage,
  reminderKind,
  reminderMessage,
  todayInPoland,
  paymentReminderMessage,
} from '@/lib/insurance/reminders'

describe('cleanPolicyInput (Dodaj polisę)', () => {
  const clientForm = {
    company_id: 'c1',
    policy_number: 'OC/1',
    policy_type: 'oc_auto',
    insurer_name: 'PZU',
    // Rok od dziś: stała data po czasie byłaby wcześniejsza niż domyślny początek polisy
    end_date: new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10),
    premium_amount: '',
    source: 'manual',
    payment_confirmation_url: '/api/files/documents/c1/polisy/1-platnosc-x.pdf',
  }

  it('formularz klienta bez daty początku: przyjmuje dzisiejszą datę', () => {
    const r = cleanPolicyInput(clientForm)
    expect(r.error).toBeUndefined()
    expect(r.fields.start_date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(r.fields.premium_amount).toBe(0)
  })

  it('puste daty i kwoty z formularza zamienia na NULL, a nie na ""', () => {
    const r = cleanPolicyInput({
      ...clientForm,
      start_date: '2026-02-01',
      next_payment_date: '',
      next_payment_amount: null,
      agent_name: '',
    })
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
    expect(cleanPolicyInput({ ...clientForm, start_date: '2099-02-01' }).error).toContain('wcześniejsza')
  })

  it('potwierdzenie płatności: plik albo „dołączę później (do 7 dni)”', () => {
    const { payment_confirmation_url: _, ...noPayment } = clientForm
    expect(cleanPolicyInput(noPayment, false, 'c1').error).toContain('potwierdzenie przelewu')
    const later = cleanPolicyInput({ ...noPayment, payment_later: true }, false, 'c1')
    expect(later.error).toBeUndefined()
    expect(later.fields.payment_due_date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(daysUntil(String(later.fields.payment_due_date), todayInPoland())).toBe(7)
    const ok = cleanPolicyInput(
      { ...noPayment, payment_confirmation_url: '/api/files/documents/c1/polisy/1-platnosc-x.pdf' },
      false,
      'c1',
    )
    expect(ok.error).toBeUndefined()
    expect(ok.fields.payment_confirmed_at).toBeTruthy()
  })

  it('plik tylko z katalogu tej firmy', () => {
    expect(cleanFileUrl('/api/files/documents/c1/polisy/a.pdf', 'c1')).toBe('/api/files/documents/c1/polisy/a.pdf')
    expect(cleanFileUrl('/api/files/documents/c2/polisy/a.pdf', 'c1')).toBeNull()
    expect(cleanFileUrl('https://evil.example/a.pdf', 'c1')).toBeNull()
    expect(cleanFileUrl('/api/files/documents/c1/../c2/a.pdf', 'c1')).toBeNull()
    expect(
      cleanPolicyInput({ ...clientForm, payment_confirmation_url: '/api/files/documents/c2/x.pdf' }, false, 'c1').error,
    ).toContain('Nieprawidłowy plik')
  })

  it('edycja: dołączenie potwierdzenia później', () => {
    const r = cleanPolicyInput(
      {
        id: 'p1',
        payment_confirmation_url: '/api/files/documents/c1/polisy/p.pdf',
        payment_confirmation_name: 'p.pdf',
      },
      true,
      'c1',
    )
    expect(r.error).toBeUndefined()
    expect(r.fields.payment_confirmation_url).toBe('/api/files/documents/c1/polisy/p.pdf')
    expect(r.fields.payment_confirmation_name).toBe('p.pdf')
    expect(r.fields).not.toHaveProperty('policy_number')
  })

  it('AI uzupełnia tylko puste pola formularza', () => {
    const form = {
      policy_number: 'MOJ/1',
      policy_type: 'oc_auto',
      insurer_name: '',
      start_date: '2026-11-23',
      end_date: '',
      premium_amount: '',
    }
    const r = fillEmpty(
      form,
      {
        policy_number: 'AI/9',
        policy_type: 'oc_firm',
        insurer_name: 'Allianz',
        insured_object: null,
        start_date: '2026-12-01',
        end_date: '2027-11-30',
        premium_amount: 1234.5,
        premium_frequency: 'annual',
      },
      { policy_type: 'oc_auto', start_date: '2026-11-23' },
    )
    expect(r.form).toEqual({
      policy_number: 'MOJ/1',
      policy_type: 'oc_firm',
      insurer_name: 'Allianz',
      start_date: '2026-12-01',
      end_date: '2027-11-30',
      premium_amount: '1234.5',
    })
    expect(r.filled).toBe(5)
  })

  it('edycja: tylko przesłane pola', () => {
    const r = cleanPolicyInput({ id: 'p1', reminders_enabled: false }, true)
    expect(r.error).toBeUndefined()
    expect(r.fields).toEqual({ reminders_enabled: false })
  })
})

describe('przypomnienia o polisie', () => {
  const today = '2026-11-23'
  it('miesiąc i tydzień przed końcem', () => {
    expect(reminderKind('2026-12-23', today)).toBe('month')
    expect(reminderKind('2026-12-24', today)).toBeNull()
    expect(reminderKind('2026-12-01', today)).toBe('month')
    expect(reminderKind('2026-11-30', today)).toBe('week')
    expect(reminderKind('2026-11-23', today)).toBe('week')
  })
  it('polisa już wygasła: bez przypomnień', () => {
    expect(reminderKind('2026-11-22', today)).toBeNull()
  })
  it('wiersz z kolejki nieaktualny po zmianie polisy', () => {
    const p = {
      id: 'p1',
      status: 'active',
      policy_number: 'OC/1',
      policy_type: 'oc_auto',
      insurer_name: 'PZU',
      end_date: '2026-11-30',
      reminders_enabled: true,
      payment_due_date: '2026-11-25',
      payment_confirmation_url: null,
    } as const
    const week = { kind: 'week', period: '2026-11-30' } as const
    expect(outboxMessage(week, p, today)?.title).toContain('через 7 дн.')
    expect(outboxMessage(week, { ...p, end_date: '2027-11-30' }, today)).toBeNull()
    expect(outboxMessage(week, { ...p, status: 'cancelled' }, today)).toBeNull()
    expect(outboxMessage(week, { ...p, reminders_enabled: false }, today)).toBeNull()
    expect(outboxMessage(week, undefined, today)).toBeNull()
    const pay = { kind: 'payment_confirmation', period: today } as const
    expect(outboxMessage(pay, p, today)?.title).toContain('залишилося 2 дн.')
    expect(outboxMessage(pay, { ...p, payment_confirmation_url: '/x' }, today)).toBeNull()
    expect(outboxMessage({ ...pay, period: '2026-11-22' }, p, today)).toBeNull()
  })
  it('liczy dni i treść', () => {
    expect(daysUntil('2026-11-30', today)).toBe(7)
    const m = reminderMessage(
      { policy_number: 'OC/1', policy_type: 'oc_auto', insurer_name: 'PZU', end_date: '2026-11-30' },
      today,
    )
    expect(m.title).toContain('через 7 дн.')
    expect(m.body).toContain('30.11.2026')
  })
  it('data w Polsce', () => {
    expect(todayInPoland(new Date('2026-11-23T23:30:00Z'))).toBe('2026-11-24')
  })
})

describe('jeden PDF: polisa + potwierdzenie', () => {
  it('łączy PDF i zdjęcie PNG, a nieobsługiwany format zastępuje notatką', async () => {
    const { PDFDocument } = await import('pdf-lib')
    const { buildPolicyBundle } = await import('@/lib/insurance/bundle')
    const src = await PDFDocument.create()
    src.addPage()
    src.addPage()
    const png = Uint8Array.from(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      ),
    )
    const out = await buildPolicyBundle([
      { label: 'Polisa', bytes: await src.save(), mime: 'application/pdf' },
      { label: 'Potwierdzenie', bytes: png, mime: 'image/png' },
      { label: 'Inne', bytes: new Uint8Array([1, 2]), mime: 'image/webp' },
    ])
    expect((await PDFDocument.load(out)).getPageCount()).toBe(4)
  })
})

describe('przypomnienie o potwierdzeniu płatności', () => {
  const p = { policy_number: 'OC/1', insurer_name: 'PZU', payment_due_date: '2026-11-30' }
  it('przed terminem: ile dni zostało', () => {
    const m = paymentReminderMessage(p, '2026-11-23')
    expect(m.overdue).toBe(false)
    expect(m.title).toContain('залишилося 7 дн.')
    expect(paymentReminderMessage(p, '2026-11-30').title).toContain('останній день')
  })
  it('po terminie: ostrzeżenie', () => {
    const m = paymentReminderMessage(p, '2026-12-01')
    expect(m.overdue).toBe(true)
    expect(m.title).toContain('Строк минув')
  })
})
