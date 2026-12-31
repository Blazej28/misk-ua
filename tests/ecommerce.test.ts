import { describe, expect, it } from 'vitest'
import { mapPromOrder, mapRozetkaOrder, uaAmount, uaLocalDate } from '@/lib/ecommerce/marketplaces-ua'
import {
  groupPayouts,
  itemsMatchTotal,
  orderInvoiceItems,
  pickInvoiceForOrder,
  type InvoiceLite,
} from '@/lib/ecommerce/settlement-core'
import { csvKind, parseOperatorCsv } from '@/lib/ecommerce/csv-ops'
import { mapPaypalTx, paypalKind } from '@/lib/ecommerce/paypal-api'
import { fifoForItem, type FifoMove } from '@/lib/warehouse/fifo'
import { saleKey } from '@/lib/warehouse/sales-out'

describe('Prom.ua → замовлення', () => {
  const o = {
    id: 1234567,
    date_created: '2026-11-30T23:30:00+00:00',
    client_first_name: 'Олена',
    client_last_name: 'Коваль',
    email: 'o@k.ua',
    phone: '+380501112233',
    price: '1 249,00 грн',
    full_price: '1 249,00 грн',
    delivery_cost: 0,
    status: 'received',
    payment_option: { id: 1, name: 'Пром-оплата' },
    products: [
      {
        id: 9,
        external_id: 'TERMO-500',
        sku: 'TERMO-500',
        name: 'Термокружка 500 мл',
        quantity: 2,
        price: '624,50 грн',
        total_price: '1 249,00 грн',
      },
    ],
  }
  it('ціни рядком, дата в часовому поясі Києва, позиції з артикулом', () => {
    const m = mapPromOrder(o, 'Europe/Kyiv')!
    expect(m.externalId).toBe('1234567')
    expect(m.orderDate).toBe('2026-12-01')
    expect(m.total).toBe(1249)
    expect(m.buyerName).toBe('Олена Коваль')
    expect(m.lines[0]).toMatchObject({ sku: 'TERMO-500', qty: 2, unitGross: 624.5, currency: 'UAH' })
    expect(m.invoiceRequired).toBe(false)
  })
  it('позиції рахунку: товар + доставка, сума збігається', () => {
    const m = mapPromOrder({ ...o, delivery_cost: '70', full_price: '1 319,00 грн' }, 'Europe/Kyiv')!
    const items = orderInvoiceItems(m, 'bez', 'Доставка')
    expect(items).toHaveLength(2)
    expect(items[0].unit).toBe('шт.')
    expect(items[1]).toMatchObject({ name: 'Доставка', unit: 'посл.', unit_price: 70 })
    expect(itemsMatchTotal(items, m.total)).toBe(true)
  })
})

describe('Rozetka → замовлення', () => {
  it('позиції, сума зі знижкою, покупець', () => {
    const m = mapRozetkaOrder(
      {
        id: 778899,
        created: '2026-12-02 10:15:00',
        amount: '1000.00',
        amount_with_discount: '900.00',
        status: 6,
        user_title: { full_name: 'Петро Іваненко' },
        user_phone: '380671234567',
        purchases: [
          {
            item_id: 55,
            item_name: 'Павербанк 10000',
            quantity: 1,
            cost: '1000.00',
            cost_with_discount: '900.00',
            item: { article: 'PB-10' },
          },
        ],
      },
      'Europe/Kyiv',
    )!
    expect(m.externalId).toBe('778899')
    expect(m.orderDate).toBe('2026-12-02')
    expect(m.total).toBe(900)
    expect(m.buyerName).toBe('Петро Іваненко')
    expect(m.lines[0]).toMatchObject({ sku: 'PB-10', unitGross: 900, qty: 1 })
  })
  it('суми й дати', () => {
    expect(uaAmount('12 345,67 грн')).toBe(12345.67)
    expect(uaAmount('1,234.50')).toBe(1234.5)
    expect(uaLocalDate('2026-12-31T22:30:00Z', 'Europe/Kyiv')).toBe('2027-01-01')
  })
})

describe('LiqPay / WayForPay з файлу', () => {
  it('LiqPay: оплата з комісією й номером замовлення, неуспішні пропускаються', () => {
    const r = parseOperatorCsv('liqpay', [
      ['ID платежу', 'Дата створення', 'Сума', 'Валюта', 'Комісія з одержувача', 'Статус', 'Опис', 'ID замовлення'],
      ['111', '01.12.2026', '1249.00', 'UAH', '18.11', 'success', 'Замовлення 1234567', '1234567'],
      ['112', '01.12.2026', '500.00', 'UAH', '0', 'failure', 'Замовлення 2', '2'],
    ])
    expect(r.ops).toHaveLength(1)
    expect(r.skipped).toBe(1)
    expect(r.ops[0]).toMatchObject({
      provider: 'liqpay',
      kind: 'payment',
      amount: 1249,
      fee: -18.11,
      currency: 'UAH',
      orderExternalId: '1234567',
    })
  })
  it('вид операції за українським описом', () => {
    expect(csvKind('Виплата на рахунок', -1000)).toBe('payout')
    expect(csvKind('Повернення', -100)).toBe('refund')
    expect(csvKind('Комісія', -5)).toBe('fee')
    expect(csvKind('Оплата', 100)).toBe('payment')
  })
  it('ключ назви складу зберігає кирилицю', () => {
    expect(saleKey('Термокружка 500 мл!')).toBe('термокружка 500 мл')
    expect(saleKey('Термокружка 500 мл')).not.toBe(saleKey('Павербанк 10000'))
  })
})

describe('Zbiorcza wypłata', () => {
  it('wypłata obejmuje operacje od poprzedniej wypłaty; po ostatniej czekają', () => {
    const op = (
      id: string,
      kind: 'payment' | 'refund' | 'fee' | 'payout',
      at: string,
      amount: number,
      extra: Partial<{ fee: number; wallet: string }> = {},
    ) => ({ id, provider: 'allegro', kind, occurredAt: at, amount, wallet: 'P24 AVAILABLE', ...extra })
    const { groups, pending } = groupPayouts([
      op('a', 'payment', '2026-12-01T10:00:00Z', 100),
      op('b', 'payment', '2026-12-01T11:00:00Z', 50),
      op('c', 'refund', '2026-12-01T12:00:00Z', -20),
      op('bill', 'fee', '2026-12-01T12:30:00Z', -5, { wallet: 'billing' }),
      op('p1', 'payout', '2026-12-02T08:00:00Z', -130),
      op('d', 'payment', '2026-12-02T09:00:00Z', 40),
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({
      payoutId: 'p1',
      amount: 130,
      payments: 150,
      refunds: -20,
      balance: 130,
      difference: 0,
    })
    expect(groups[0].opIds).toEqual(['a', 'b', 'c'])
    expect(pending).toEqual(['d'])
  })
  it('prowizja z wiersza (PayPal) zmniejsza saldo', () => {
    const { groups } = groupPayouts([
      {
        id: 'x',
        provider: 'paypal',
        kind: 'payment',
        occurredAt: '2026-12-01T10:00:00Z',
        amount: 100,
        fee: -3.2,
        wallet: null,
      },
      { id: 'w', provider: 'paypal', kind: 'payout', occurredAt: '2026-12-03T10:00:00Z', amount: -96.8, wallet: null },
    ])
    expect(groups[0]).toMatchObject({ fees: -3.2, balance: 96.8, difference: 0 })
  })
})

describe('Zamówienie ↔ faktura spoza MiSK', () => {
  const order = {
    externalId: '29b4e4a0-0000-11ef-8000-abcdefabcdef',
    orderDate: '2026-12-01',
    total: 129.98,
    currency: 'UAH',
    buyerNip: '5250000000',
    buyerName: 'ABC sp. z o.o.',
    buyerCompany: 'ABC sp. z o.o.',
  }
  const inv = (p: Partial<InvoiceLite>): InvoiceLite => ({
    source: 'ksef',
    id: 'i',
    number: 'FV/1',
    issueDate: '2026-12-02',
    buyerName: 'ABC SP. Z O.O.',
    buyerNip: '5250000000',
    gross: 129.98,
    currency: 'UAH',
    ...p,
  })
  it('ta sama kwota i NIP w 14 dniach', () => {
    expect(pickInvoiceForOrder(order, [inv({ id: '1' }), inv({ id: '2', gross: 99 })])?.id).toBe('1')
  })
  it('dwie takie same – bez zgadywania', () => {
    expect(pickInvoiceForOrder(order, [inv({ id: '1' }), inv({ id: '2' })])).toBeNull()
  })
  it('numer zamówienia w treści faktury wygrywa', () => {
    expect(
      pickInvoiceForOrder(order, [inv({ id: '1' }), inv({ id: '2', gross: 1, text: `Zamówienie ${order.externalId}` })])
        ?.id,
    ).toBe('2')
  })
  it('osoba prywatna: po nazwisku', () => {
    const o2 = { ...order, buyerNip: null, buyerName: 'Jan Kowalski', buyerCompany: null }
    expect(pickInvoiceForOrder(o2, [inv({ id: '1', buyerNip: null, buyerName: 'Kowalski Jan' })])?.id).toBe('1')
    expect(pickInvoiceForOrder(o2, [inv({ id: '1', buyerNip: null, buyerName: 'Anna Nowak' })])).toBeNull()
  })
})

describe('Raporty operatorów z pliku', () => {
  it('PayPal po polsku: wpłata z prowizją i wypłata', () => {
    const rows = [
      [
        'Data',
        'Godzina',
        'Strefa czasowa',
        'Nazwa',
        'Typ',
        'Status',
        'Waluta',
        'Brutto',
        'Opłata',
        'Netto',
        'Z adresu e-mail',
        'Numer transakcji',
        'Numer faktury',
      ],
      [
        '01.12.2026',
        '10:15:00',
        'CET',
        'Jan Kowalski',
        'Płatność w ramach Express Checkout',
        'Zakończono',
        'UAH',
        '100,00',
        '-3,20',
        '96,80',
        'jan@x.pl',
        'TX1',
        'FV/1/12/2026',
      ],
      [
        '03.12.2026',
        '08:00:00',
        'CET',
        '',
        'Wypłata ogólna',
        'Zakończono',
        'UAH',
        '-96,80',
        '0,00',
        '-96,80',
        '',
        'TX2',
        '',
      ],
      ['03.12.2026', '09:00:00', 'CET', '', 'Płatność', 'Oczekująca', 'UAH', '10,00', '0,00', '10,00', '', 'TX3', ''],
    ]
    const r = parseOperatorCsv('paypal', rows)
    expect(r.ops).toHaveLength(2)
    expect(r.skipped).toBe(1)
    expect(r.ops[0]).toMatchObject({ kind: 'payment', amount: 100, fee: -3.2, orderExternalId: 'FV/1/12/2026' })
    expect(r.ops[1]).toMatchObject({ kind: 'payout', amount: -96.8 })
  })
  it('rodzaj po opisie', () => {
    expect(csvKind('Payment Refund', -10)).toBe('refund')
    expect(csvKind('General Withdrawal', -10)).toBe('payout')
    expect(csvKind('Website Payment', 10)).toBe('payment')
  })
  it('PayPal API: T-kody', () => {
    expect(paypalKind('T0006', 10)).toBe('payment')
    expect(paypalKind('T0400', -10)).toBe('payout')
    expect(paypalKind('T1107', -10)).toBe('refund')
    const op = mapPaypalTx({
      transaction_info: {
        transaction_id: 'A1',
        transaction_event_code: 'T0006',
        transaction_initiation_date: '2026-12-01T10:00:00+0000',
        transaction_amount: { value: '50.00', currency_code: 'UAH' },
        fee_amount: { value: '-1.80' },
        transaction_status: 'S',
        invoice_id: 'FV/2',
      },
    })!
    expect(op).toMatchObject({ amount: 50, fee: -1.8, orderExternalId: 'FV/2' })
  })
})

describe('Magazyn FIFO', () => {
  const mv = (
    id: string,
    kind: FifoMove['kind'],
    date: string,
    qty: number,
    price: number | null = null,
  ): FifoMove => ({ id, item_id: 'k', kind, qty, move_date: date, unit_price: price })
  it('sprzedaż zdejmuje od najstarszej partii', () => {
    const r = fifoForItem('k', [
      mv('in1', 'in', '2026-11-01', 10, 5),
      mv('in2', 'in', '2026-11-10', 10, 6),
      mv('s1', 'out', '2026-11-15', 12),
    ])
    expect(r.issues[0].cost).toBe(62) // 10×5 + 2×6
    expect(r.stock).toBe(8)
    expect(r.value).toBe(48)
  })
  it('dostawa i sprzedaż tego samego dnia: najpierw przyjęcie', () => {
    const r = fifoForItem('k', [mv('s1', 'out', '2026-11-01', 1), mv('in1', 'in', '2026-11-01', 1, 7)])
    expect(r.issues[0]).toMatchObject({ cost: 7, shortQty: 0 })
  })
  it('sprzedaż ponad stan: brak wyceniony ostatnią ceną', () => {
    const r = fifoForItem('k', [mv('in1', 'in', '2026-11-01', 1, 4), mv('s1', 'out', '2026-11-02', 3)])
    expect(r.issues[0]).toMatchObject({ cost: 12, shortQty: 2 })
    expect(r.stock).toBe(0)
  })
  it('inwentaryzacja: nadwyżka to partia po ostatniej cenie, niedobór zdejmuje FIFO', () => {
    const r = fifoForItem('k', [
      mv('in1', 'in', '2026-11-01', 5, 2),
      mv('inv1', 'inventory', '2026-11-05', 2),
      mv('inv2', 'inventory', '2026-11-06', -3),
    ])
    expect(r.issues[0].cost).toBe(6)
    expect(r.stock).toBe(4)
    expect(r.value).toBe(8)
  })
})
