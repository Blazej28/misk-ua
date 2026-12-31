import { describe, expect, it } from 'vitest'
import { TAX_PAYEE, wrongLink } from '@/lib/bank/audit-core'

describe('вартовий виписок (UA)', () => {
  it('поповнення ОККО, зіставлене з рахунком іншого постачальника, – помилка', () => {
    expect(
      wrongLink(
        { title: 'Поповнення рахунку паливної картки', counterparty_name: 'ОККО-БІЗНЕС ТОВ' },
        { number: '15', seller_name: 'ТОВ «Рога»', seller_nip: '12345678' },
      ),
    ).toBe('topup')
    expect(
      wrongLink(
        { title: 'Поповнення рахунку паливної картки', counterparty_name: 'ОККО-БІЗНЕС ТОВ' },
        { number: '15', seller_name: 'ТОВ «ОККО-БІЗНЕС»', seller_nip: '41234567' },
      ),
    ).toBeNull()
  })
  it('платіж до ДПС без номера рахунку – це податок', () => {
    expect(TAX_PAYEE.test('ГУ ДПС у м. Києві')).toBe(true)
    expect(
      wrongLink(
        { title: 'ЄСВ за листопад', counterparty_name: 'ГУ ДПС у м. Києві' },
        { number: '77', seller_name: 'ФОП Іванов', seller_nip: null },
      ),
    ).toBe('tax')
  })
})
