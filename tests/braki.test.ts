import { describe, expect, it } from 'vitest'
import { itemFromBankTx, missingLine, missingMessage, type MissingItem } from '@/lib/braki/core'

describe('Lista braków', () => {
  it('tworzy pozycję z wydatku i wpływu bez pokrycia', () => {
    const out = itemFromBankTx({
      id: 'a',
      booking_date: '2026-11-12',
      amount: -123.4,
      counterparty_name: 'Orlen',
      title: 'Karta 1234',
    })
    expect(out).toMatchObject({
      kind: 'cost_invoice',
      amount: 123.4,
      op_date: '2026-11-12',
      counterparty: 'Orlen',
      bank_tx_id: 'a',
    })
    expect(out.description).toBe('рахунок до витрати з рахунку – „Karta 1234”')
    const inc = itemFromBankTx({
      id: 'b',
      booking_date: '2026-11-03',
      amount: 500,
      counterparty_name: null,
      title: null,
    })
    expect(inc.kind).toBe('sales_invoice')
  })

  it('opisuje pozycję i wiadomość do klienta', () => {
    const i = {
      kind: 'cost_invoice',
      description: 'faktura za paliwo',
      amount: 250,
      op_date: '2026-11-12',
      counterparty: 'Orlen',
    } as MissingItem
    expect(missingLine(i)).toBe('Рахунок постачальника / чек: faktura za paliwo (Orlen, 12.11.2026, 250,00 грн)')
    const m = missingMessage([i], 'листопад 2026')
    expect(m.subject).toBe('Документи, яких бракує за листопад 2026')
    expect(m.body).toContain('• Рахунок постачальника / чек: faktura za paliwo')
  })
})
