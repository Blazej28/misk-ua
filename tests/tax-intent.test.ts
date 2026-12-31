import { IS_UA } from '@/lib/country'
import { stripMessagePrefix } from '@/lib/whatsapp/actions/message'
import { normalizeText } from '@/lib/whatsapp/router'
import { describe, it, expect } from 'vitest'
import { buildTaxAnswer, detectTaxIntent, type TaxRow } from '@/lib/si-msk/tax-intent-core'
import { TAX_LOCALE } from '@/lib/si-msk/tax-locale'
import { pickTaxCompanies, taxIntentOf } from '@/lib/si-msk/tax-answer'

const TODAY = '2026-12-07'
const d = (q: string) => detectTaxIntent(q, TAX_LOCALE, TODAY)

describe('rozpoznanie pytań o podatki (PL)', () => {
  it.skipIf(IS_UA).each([
    ['ZUS', ['ZUS']],
    ['zus?', ['ZUS']],
    ['VAT', ['VAT']],
    ['Ile mam VAT?', ['VAT']],
    ['Ile CIT w tym miesiącu?', ['CIT']],
    ['PIT', ['PIT']],
    ['PPE', ['PPE']],
    ['Ile ZUS we wszystkich moich firmach?', ['ZUS']],
    ['Ile VAT w spółce Kupcy?', ['VAT']],
    ['Ile mam do zapłaty składek?', ['ZUS']],
    ['ile mam podatku dochodowego', ['DOCHODOWY']],
    ['Jak dużo VAT mam zapłacić?', ['VAT']],
  ])('%s', (q, kinds) => {
    expect(d(q)?.kinds).toEqual(kinds)
  })

  it('pytanie ogólne = wszystkie podatki', () => {
    const i = d('Ile podatków mam do zapłaty?')
    expect(i).not.toBeNull()
    expect(i!.kinds).toEqual([])
    expect(i!.dbTypes).toBeNull()
    expect(d('Podatki')?.dbTypes).toBeNull()
  })

  it.skipIf(IS_UA)('ZUS obejmuje ZUS wspólników, PIT także PIT-4', () => {
    expect(d('ZUS')!.dbTypes).toEqual(['ZUS', 'ZUS_SPOLKA'])
    expect(d('PIT')!.dbTypes).toEqual(['PIT', 'PIT4'])
  })

  it.each([
    'Dzień dobry',
    'Cześć',
    'Co to jest PPE?',
    'Dlaczego ZUS jest taki wysoki?',
    'Czy mogę odliczyć VAT od samochodu?',
    'Jaka jest stawka VAT na usługi budowlane?',
    'Ile VAT z faktur zakupowych w listopadzie?',
    'Proszę o wystawienie faktury dla ABC sp. z o.o. kwota 1000 zł netto VAT 23%',
    'Citroen do serwisu',
    'kapitał zakładowy spółki',
    'Mam pytanie o ZUS przy zatrudnieniu żony w firmie',
    'Chcę płacić mniej podatków',
    'chcę mieć niższy ZUS',
    'mam za duże podatki, pomóż obniżyć',
  ])('nie jest zestawieniem: %s', q => {
    expect(taxIntentOf(q)).toBeNull()
  })

  it('okresy', () => {
    expect(d('Ile CIT w tym miesiącu?')!.period).toEqual({ mode: 'due', month: '2026-12' })
    expect(d('VAT za listopad')!.period).toEqual({ mode: 'period', month: '2026-11' })
    expect(d('ZUS za poprzedni miesiąc')!.period).toEqual({ mode: 'period', month: '2026-11' })
    expect(d('ZUS za październik 2025')!.period).toEqual({ mode: 'period', month: '2025-10' })
    expect(d('ile VAT w listopadzie')!.period).toEqual({ mode: 'due', month: '2026-11' })
    expect(d('ZUS')!.period).toEqual({ mode: 'open' })
    expect(d('ZUS we wszystkich firmach')!.allCompanies).toBe(true)
  })
})
describe('розпізнавання питань про податки (UA)', () => {
  it.each([
    ['ЄСВ', ['ESV']],
    ['ПДВ', ['PDV']],
    ['ПДВ?', ['PDV']],
    ['Скільки в мене ПДВ?', ['PDV']],
    ['Скільки податку на прибуток цього місяця?', ['PRYBUTOK']],
    ['ПДФО', ['PDFO']],
    ['Єдиний податок', ['EDYNYI']],
    ['Скільки ЄСВ по всіх моїх компаніях?', ['ESV']],
    ['Сколько НДС?', ['PDV']],
    ['Ile mam VAT?', ['PDV']],
    ['ZUS', ['ESV']],
  ])('%s', (q, kinds) => {
    expect(d(q)?.kinds).toEqual(kinds)
  })

  it('загальне питання = всі податки', () => {
    expect(d('Скільки податків маю сплатити?')!.dbTypes).toBeNull()
    expect(d('податки')!.dbTypes).toBeNull()
  })

  it.each([
    'Добрий день',
    'Що таке ПДВ?',
    'Чому ЄСВ такий великий?',
    'Чи можу я не платити єдиний податок?',
    'Яка ставка ПДВ на будівельні роботи?',
    'Скільки ПДВ з рахунків за листопад?',
    'Коли подати декларацію з ПДВ?',
  ])('не зведення: %s', q => {
    expect(taxIntentOf(q)).toBeNull()
  })

  it('періоди', () => {
    expect(d('Скільки податку на прибуток цього місяця?')!.period).toEqual({ mode: 'due', month: '2026-12' })
    expect(d('ПДВ за листопад')!.period).toEqual({ mode: 'period', month: '2026-11' })
    expect(d('ЄСВ за минулий місяць')!.period).toEqual({ mode: 'period', month: '2026-11' })
    expect(d('ПДВ у жовтні')!.period).toEqual({ mode: 'due', month: '2026-10' })
    expect(d('Скільки ЄСВ по всіх моїх компаніях?')!.allCompanies).toBe(true)
  })

  it('префікс „бухгалтеру:” передає повідомлення бухгалтеру', () => {
    const t = 'Бухгалтеру: скільки ПДВ?'
    expect(stripMessagePrefix(t, normalizeText(t))).toBe('скільки ПДВ?')
  })
})

const row = (o: Partial<TaxRow>): TaxRow => ({
  company_id: 'a',
  tax_type: 'ZUS',
  month: '2026-11',
  amount: 1000,
  paid_amount: 0,
  due_date: '2026-12-20',
  status: 'pending',
  approved: true,
  sent_at: '2026-12-01',
  ...o,
})

describe('відповідь з даних (UA)', () => {
  const base = {
    locale: TAX_LOCALE,
    today: TODAY,
    showDraftAmounts: false,
    channel: 'whatsapp' as const,
    question: 'ЄСВ',
    appUrl: 'https://ua.misk.work',
  }

  it('період, сума в грн, термін, затвердження', () => {
    const r = buildTaxAnswer({
      ...base,
      intent: d('ЄСВ')!,
      companies: [{ id: 'a', name: 'ТОВ Альфа' }],
      rows: [row({}), row({ tax_type: 'VAT' })],
    })
    expect(r.text).toContain('ЄСВ за 11.2026:')
    expect(r.text).toContain('грн, термін 20.12.2026, до сплати – затверджено бухгалтером')
    expect(r.text).not.toContain('ПДВ')
  })

  it('кілька компаній: зведення і сума, без даних = передати бухгалтеру', () => {
    const r = buildTaxAnswer({
      ...base,
      intent: d('ЄСВ')!,
      companies: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
      rows: [row({})],
    })
    expect(r.text).toContain('Разом до сплати за всіма компаніями (2)')
    expect(r.text).toContain('бухгалтеру: ЄСВ')
    expect(r.missing).toBe(true)
  })
})

describe('вибір компаній (UA)', () => {
  const owner = (id: string, name: string) => ({ id, name, role: 'company_owner', permissions: ['finance'] })
  it('власник кількох компаній → усі', () => {
    const r = pickTaxCompanies('ПДВ', d('ПДВ')!, [owner('a', 'Альфа Буд'), owner('b', 'Бета Сервіс')], 'a')
    expect('targets' in r && r.targets.length).toBe(2)
  })
})

describe('назва компанії кирилицею', () => {
  it('„Скільки ПДВ в Бета Сервіс?” → лише ця компанія', () => {
    const owner = (id: string, name: string) => ({ id, name, role: 'company_owner', permissions: ['finance'] })
    const q = 'Скільки ПДВ в Бета Сервіс?'
    const r = pickTaxCompanies(q, d(q)!, [owner('a', 'ТОВ Альфа Буд'), owner('b', 'ТОВ Бета Сервіс')], 'a')
    expect('targets' in r && r.targets.map(c => c.id)).toEqual(['b'])
  })
})
