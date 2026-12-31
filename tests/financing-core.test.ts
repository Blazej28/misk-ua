import { describe, expect, it } from 'vitest'
import {
  balanceOf,
  guessKind,
  normName,
  suggestFor,
  txMatchesFinancing,
  type Financing,
  type FinTx,
} from '@/lib/financing/core'

const fin = (over: Partial<Financing>): Financing => ({
  id: 'f1',
  company_id: 'c',
  kind: 'loan',
  lender_type: 'company',
  lender_name: 'ТОВ «Золота Рибка»',
  lender_nip: null,
  match_hint: null,
  agreed_amount: null,
  interest_rate: null,
  start_date: null,
  repay_date: null,
  notes: null,
  ...over,
})
const tx = (amount: number, title: string | null, counterparty_name: string | null): FinTx => ({
  id: 't',
  booking_date: '2026-01-01',
  amount,
  currency: 'UAH',
  title,
  counterparty_name,
})

describe('позики та фінансування', () => {
  it('розпізнає вид із призначення платежу', () => {
    expect(guessKind('Позика згідно договору №5 від 01.12.2026')).toBe('loan')
    expect(guessKind('ПОВОРОТНА ФІНАНСОВА ДОПОМОГА зг. дог. 12')).toBe('loan')
    expect(guessKind('Надання ПФД')).toBe('loan')
    expect(guessKind('Безвідсоткова позика засновника')).toBe('lending')
    expect(guessKind('Внесок до статутного капіталу')).toBe('capital_contribution')
    expect(guessKind('Внесок власника')).toBe('own_contribution')
    expect(guessKind('Поповнення рахунку власником')).toBe('own_contribution')
    expect(guessKind('Оплата за рахунком 12')).toBeNull()
  })
  it('прибирає організаційно-правові форми', () => {
    expect(normName('ТОВ «Золота Рибка»')).toBe('золота рибка')
    expect(normName('ФОП Іваненко Іван Іванович')).toBe('іваненко іван іванович')
    expect(normName('Товариство з обмеженою відповідальністю "Альфа"')).toBe('альфа')
  })
  it('зіставляє позикодавця за назвою без форми, ЄДРПОУ або словом із призначення', () => {
    const g = fin({})
    expect(txMatchesFinancing(tx(30000, 'Позика', 'ТОВ ЗОЛОТА РИБКА'), g)).toBe(true)
    expect(txMatchesFinancing(tx(30000, 'Позика', 'ІНША ФІРМА'), g)).toBe(false)
    expect(txMatchesFinancing(tx(30000, 'ПФД, ЄДРПОУ 12345678', 'X'), fin({ lender_nip: '12345678' }))).toBe(true)
    expect(txMatchesFinancing(tx(10000, '14 ПОЗИКА 10 ТИС ЛИСТОПАД', ''), fin({ match_hint: 'позика' }))).toBe(true)
  })
  it('видаток особі з реєстру — повернення лише з призначенням про повернення', () => {
    const m = fin({ id: 'm', kind: 'lending', lender_type: 'shareholder', lender_name: 'Іваненко Іван' })
    expect(suggestFor(tx(-8000, 'ПОВЕРНЕННЯ ПОЗИКИ', 'ІВАНЕНКО ІВАН ІВАНОВИЧ'), [m])?.confident).toBe(true)
    expect(suggestFor(tx(-500, 'Погашення', 'ФОП ІВАНЕНКО ІВАН'), [m])?.confident).toBe(true)
    expect(suggestFor(tx(-12000, 'ЗАРОБІТНА ПЛАТА', 'ІВАНЕНКО ІВАН'), [m])).toBeNull()
    // надходження «повернення, помилка» від цієї особи — підказка, але не автоматично
    expect(suggestFor(tx(59, 'ПОВЕРНЕННЯ, ПОМИЛКА', 'ІВАНЕНКО ІВАН'), [m])?.confident).toBe(false)
    expect(suggestFor(tx(9000, 'Безвідсоткова позика засновника', 'ІВАНЕНКО ІВАН'), [m])?.confident).toBe(true)
  })
  it('рахує залишок до повернення', () => {
    expect(balanceOf([{ amount: 9000 }, { amount: -1000 }, { amount: -8000 }])).toEqual({
      received: 9000,
      repaid: 9000,
      outstanding: 0,
    })
  })
})
