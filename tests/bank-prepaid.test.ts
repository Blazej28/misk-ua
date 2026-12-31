import { describe, expect, it } from 'vitest'
import {
  accountForTx,
  allocatePrepaid,
  guessSeller,
  looksLikeTopUp,
  nameMatches,
  type PrepaidAccount,
} from '@/lib/bank/prepaid-core'
import { sameUaSupplier, uaCodesInText, uaSupplierCode } from '@/lib/country/ua'

// Przykładowe dane (kody i rachunki nie należą do prawdziwych firm)
const okko: PrepaidAccount = {
  id: 'a1',
  company_id: 'c1',
  seller_nip: '32014781',
  seller_name: 'ТОВ «ОККО-БІЗНЕС»',
  counterparty_account: 'UA21 3223 1300 0002 6007 2335 6600 1',
  title_hint: null,
  auto_settle: true,
  active: true,
}
const tx = (
  o: Partial<{ amount: number; title: string; counterparty_name: string; counterparty_account: string | null }>,
) => ({
  amount: -3000,
  matched_amount: 0,
  title: 'Поповнення паливної картки',
  counterparty_name: 'ТОВАРИСТВО З ОБМЕЖЕНОЮ ВІДПОВІДАЛЬНІСТЮ ОККО-БІЗНЕС',
  counterparty_account: null,
  ...o,
})

describe('looksLikeTopUp (UA)', () => {
  it('rozpoznaje ukraińskie, rosyjskie i angielskie tytuły zasileń i przedpłat', () => {
    expect(looksLikeTopUp(tx({ title: 'Поповнення особового рахунку 123456' }))).toBe(true)
    expect(looksLikeTopUp(tx({ title: 'Передоплата за пальне згідно договору №15' }))).toBe(true)
    expect(looksLikeTopUp(tx({ title: 'Аванс за послуги зв’язку, без ПДВ' }))).toBe(true)
    expect(looksLikeTopUp(tx({ title: 'Попередня оплата за рекламу' }))).toBe(true)
    expect(looksLikeTopUp(tx({ title: 'Пополнение баланса' }))).toBe(true)
    expect(looksLikeTopUp(tx({ title: 'Top-up Google Ads' }))).toBe(true)
  })
  it('nie myli z zapłatą faktury, przelewem własnym, zaliczką dla pracownika ani wpływem', () => {
    expect(looksLikeTopUp(tx({ title: 'Оплата за товар згідно видаткової накладної №12 від 01.12.2026' }))).toBe(false)
    expect(looksLikeTopUp(tx({ title: 'Поповнення власного рахунку' }))).toBe(false)
    expect(looksLikeTopUp(tx({ title: 'Аванс по заробітній платі за грудень' }))).toBe(false)
    expect(looksLikeTopUp(tx({ title: 'Авансовий звіт' }))).toBe(false)
    expect(looksLikeTopUp(tx({ amount: 3000 }))).toBe(false)
  })
})

describe('accountForTx (UA)', () => {
  it('ten sam rachunek odbiorcy (IBAN UA)', () => {
    const r = accountForTx(
      tx({ title: 'оплата', counterparty_name: 'X', counterparty_account: 'UA213223130000026007233566001' }),
      [okko],
    )
    expect(r?.account.id).toBe('a1')
    expect(r?.reason).toBe('той самий рахунок отримувача')
  })
  it('nazwa dostawcy po cyrylicy, bez form prawnych', () => {
    expect(accountForTx(tx({}), [okko])?.reason).toBe('назва постачальника')
    // samo „ТОВАРИСТВО З ОБМЕЖЕНОЮ ВІДПОВІДАЛЬНІСТЮ” nie wystarcza
    expect(
      accountForTx(tx({ counterparty_name: 'ТОВАРИСТВО З ОБМЕЖЕНОЮ ВІДПОВІДАЛЬНІСТЮ ВОГ РІТЕЙЛ' }), [okko]),
    ).toBeNull()
  })
  it('ЄДРПОУ w tytule', () => {
    expect(
      accountForTx(tx({ title: 'Поповнення рахунку, код ЄДРПОУ 32014781', counterparty_name: 'Інша' }), [okko])?.reason,
    ).toBe('код ЄДРПОУ / РНОКПП постачальника в призначенні платежу')
  })
  it('pomija nieaktywne konta, wpływy i obcych dostawców', () => {
    expect(accountForTx(tx({}), [{ ...okko, active: false }])).toBeNull()
    expect(accountForTx(tx({ amount: 100 }), [okko])).toBeNull()
    expect(accountForTx(tx({ counterparty_name: 'ТОВ Київстар' }), [okko])).toBeNull()
  })
  it('słowo z tytułu (także cyrylicą)', () => {
    const acc = { ...okko, seller_name: 'Оператор', title_hint: 'ос.рах. 99881' }
    expect(accountForTx(tx({ title: 'поповнення ОС РАХ 99881', counterparty_name: 'Щось' }), [acc])?.reason).toBe(
      'слово з призначення платежу',
    )
  })
})

describe('guessSeller (UA)', () => {
  it('wybiera dostawcę po nazwie z wyciągu', () => {
    const sellers = [
      { seller_name: 'ТОВ «ВОГ РІТЕЙЛ»', seller_nip: '30603572' },
      { seller_name: 'ТОВ «ОККО-БІЗНЕС»', seller_nip: '32014781' },
    ]
    expect(guessSeller(tx({}), sellers)?.seller_nip).toBe('32014781')
  })
  it('wybiera dostawcę po ІПН płatnika ПДВ w tytule (ten sam ЄДРПОУ)', () => {
    const sellers = [{ seller_name: 'ТОВ «ОККО-БІЗНЕС»', seller_nip: '32014781' }]
    expect(
      guessSeller(tx({ title: 'Передоплата, ІПН 320147826591', counterparty_name: 'Х' }), sellers)?.seller_nip,
    ).toBe('32014781')
  })
})

describe('kody dostawców UA', () => {
  it('ЄДРПОУ 8 cyfr, РНОКПП 10, ІПН 12; inne długości odrzucone', () => {
    expect(uaSupplierCode('32 014 781')).toBe('32014781')
    expect(uaSupplierCode('3012345678')).toBe('3012345678')
    expect(uaSupplierCode('320147826591')).toBe('320147826591')
    expect(uaSupplierCode('7740001454 1')).toBe('')
  })
  it('ІПН tej samej firmy pasuje do ЄДРПОУ i РНОКПП', () => {
    expect(sameUaSupplier('32014781', '320147826591')).toBe(true)
    expect(sameUaSupplier('3012345678', '301234567812')).toBe(true)
    expect(sameUaSupplier('32014781', '300147826591')).toBe(false)
  })
  it('nie bierze kawałków IBAN-u ani dat z tytułu', () => {
    expect([...uaCodesInText('UA213223130000026007233566001 від 05.12.2026, код 32014781')]).toEqual(['32014781'])
  })
  it('nameMatches ignoruje ТОВ / ФОП', () => {
    expect(nameMatches('ФОП Петренко Іван', 'ФОП Коваленко Олена')).toBe(false)
    expect(nameMatches('ФОП Петренко Іван', 'Петренко І.')).toBe(true)
  })
})

describe('allocatePrepaid', () => {
  it('3000 ₴ zasilenia: faktura 750,20 ₴ schodzi w całości, saldo zostaje', () => {
    const r = allocatePrepaid(
      [{ id: 't1', booking_date: '2026-11-02', free: 3000 }],
      [{ id: 'f1', issue_date: '2026-11-30', remaining: 750.2 }],
      '2026-11-02',
    )
    expect(r).toEqual([{ tx_id: 't1', invoice_id: 'f1', amount: 750.2 }])
  })
  it('za małe saldo: faktura częściowo, reszta z następnego zasilenia', () => {
    const r = allocatePrepaid(
      [
        { id: 't2', booking_date: '2026-12-01', free: 1000 },
        { id: 't1', booking_date: '2026-11-01', free: 200 },
      ],
      [
        { id: 'f1', issue_date: '2026-11-30', remaining: 500 },
        { id: 'f2', issue_date: '2026-12-31', remaining: 900 },
      ],
      '2026-11-01',
    )
    expect(r).toEqual([
      { tx_id: 't1', invoice_id: 'f1', amount: 200 },
      { tx_id: 't2', invoice_id: 'f1', amount: 300 },
      { tx_id: 't2', invoice_id: 'f2', amount: 700 },
    ])
  })
  it('faktury sprzed pierwszego zasilenia zostają', () => {
    expect(
      allocatePrepaid(
        [{ id: 't1', booking_date: '2026-11-10', free: 3000 }],
        [{ id: 'f0', issue_date: '2026-10-31', remaining: 100 }],
        '2026-11-10',
      ),
    ).toEqual([])
  })
  it('bez salda nic nie rozlicza', () => {
    expect(
      allocatePrepaid(
        [{ id: 't1', booking_date: '2026-11-10', free: 0 }],
        [{ id: 'f1', issue_date: '2026-11-30', remaining: 100 }],
        null,
      ),
    ).toEqual([])
  })
})

describe('supplierForTopUp (UA)', () => {
  it('«Поповнення рахунку» на ОККО → постачальник із вхідних рахунків', async () => {
    const { supplierForTopUp } = await import('@/lib/bank/prepaid-core')
    const sellers = [{ seller_name: 'ТОВ «ОККО-БІЗНЕС»', seller_nip: '41234567' }]
    expect(
      supplierForTopUp(
        { amount: -500, title: 'Поповнення рахунку паливної картки', counterparty_name: 'ОККО-БІЗНЕС ТОВ' },
        sellers,
      )?.seller_nip,
    ).toBe('41234567')
    expect(
      supplierForTopUp({ amount: -500, title: 'Оплата за рахунком 15', counterparty_name: 'ОККО-БІЗНЕС ТОВ' }, sellers),
    ).toBeNull()
  })
})
