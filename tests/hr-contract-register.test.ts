import { describe, expect, it } from 'vitest'
import {
  applyAnnex,
  findWorker,
  isContractCommand,
  isScanCaption,
  looksLikeAnswer,
  missingFor,
  parseContractText,
  shownStatus,
} from '@/lib/hr/contracts/register'
import {
  BUILTIN_TEMPLATES,
  contractValues,
  fillTemplate,
  isFemale,
  nextContractNumber,
  parseContract,
} from '@/lib/hr/contracts/templates'
import { RT, annexNumber } from '@/lib/hr/contracts/register-texts'
import { normalizeText } from '@/lib/whatsapp/router'

const T = '2026-12-08'
const workers = [
  {
    id: 'a',
    first_name: 'Іван',
    last_name: 'Петренко',
    pesel: '3012345678',
    address: 'вул. Хрещатик 1, Київ',
    active: true,
  },
  { id: 'b', first_name: 'Олена', last_name: 'Коваль', pesel: null, address: null, active: true },
]

describe('реєстр договорів (UA)', () => {
  it('статуси українською', () => {
    expect(shownStatus({ status: 'draft' }, T)).toBe('draft')
    expect(shownStatus({ status: 'signed', start_date: '2026-01-01', end_date: '2026-12-20' }, T)).toBe('expiring')
    expect(shownStatus({ status: 'signed', start_date: '2026-01-01', end_date: null }, T)).toBe('active')
    expect(Object.values(RT.status)).toEqual([
      'Проєкт',
      'На підписання',
      'Підписаний',
      'Чинний',
      'Закінчується',
      'Завершений',
    ])
    expect(annexNumber('ТД 3/2026', 1)).toBe('ТД 3/2026/Д1')
  })
  it('команда і дані українською (трудовий договір)', () => {
    const t =
      'Підготуй трудовий договір для Івана Петренка з 1.1.2027 безстроково, посада комірник, оклад 18 000 грн, повний робочий день, місце роботи Київ'
    expect(isContractCommand(normalizeText(t))).toBe(true)
    const r = parseContractText(t, T)
    expect(r.kind).toBe('employment_contract')
    expect(r.params).toMatchObject({
      start: '2027-01-01',
      indefinite: true,
      position: 'комірник',
      salary: 18000,
      workplace: 'Київ',
    })
    expect(r.params.work_time).toContain('40 годин')
    expect(findWorker(t, workers)?.id).toBe('a')
    expect(missingFor('employment_contract', r.params, workers[0])).toEqual([])
  })
  it('цивільно-правовий договір з оплатою за годину', () => {
    const r = parseContractText(
      'склади цивільно-правовий договір для Олени Коваль з 15.1. по 31.3., ставка за годину 150 грн',
      T,
    )
    expect(r.kind).toBe('civil_law')
    expect(r.params).toMatchObject({ start: '2027-01-15', end: '2027-03-31', hourly_rate: 150 })
    expect(findWorker('для Олени Коваль', workers)?.id).toBe('b')
    expect(missingFor('civil_law', r.params, workers[1])).toEqual(['pesel', 'address'])
  })
  it('додаткова угода, відповідь і скан', () => {
    const r = parseContractText('підготуй додаткову угоду для Івана Петренка: оклад 20000 грн з 1.2.2027', T)
    expect(r.annex).toBe(true)
    expect(r.params).toMatchObject({ effective: '2027-02-01', salary: 20000 })
    expect(looksLikeAnswer(normalizeText('посада водій, оклад 21000'))).toBe(true)
    expect(isScanCaption(normalizeText('Підписаний договір Петренко'))).toBe(true)
    expect(isScanCaption(normalizeText('договір оренди'))).toBe(false)
    expect(isContractCommand(normalizeText('які договори закінчуються?'))).toBe(false)
    expect(applyAnnex({ salary: 18000, indefinite: true }, { salary: 20000 }).salary).toBe(20000)
  })
  it('зразки українською, нумерація і стать з РНОКПП', () => {
    expect(BUILTIN_TEMPLATES.map(t => t.name)).toEqual([
      'Цивільно-правовий договір (зразок)',
      'Трудовий договір (зразок)',
    ])
    expect(nextContractNumber(['ТД 2/2026', 'ЦПД 5/2026'], 2026, 'employment_contract')).toBe('ТД 3/2026')
    expect(nextContractNumber(['ТД 2/2026', 'ЦПД 5/2026'], 2026, 'civil_law')).toBe('ЦПД 6/2026')
    expect(isFemale('3012345628')).toBe(true)
    expect(isFemale('3012345678')).toBe(false)
    const text = fillTemplate(
      BUILTIN_TEMPLATES[1].body,
      contractValues({
        kind: 'employment_contract',
        number: 'ТД 1/2027',
        contract_date: '2026-12-20',
        place: 'Київ',
        company: {
          name: 'ТОВ Фірма',
          address: 'вул. Січових Стрільців 1',
          nip: '12345678',
          representative: 'директора',
        },
        worker: { first_name: 'Іван', last_name: 'Петренко', address: 'x', pesel: '3012345678' },
        start: '2027-01-01',
        end: null,
        payment: 'transfer',
        employment_kind: 'indefinite',
        position: 'комірник',
        salary: 18000,
      }),
      false,
    )
    expect(text).toContain('Трудовий договір')
    expect(text).toContain('безстроковий, з 01.01.2027')
    expect(text).toContain('код ЄДРПОУ 12345678')
    expect(text).toMatch(/18\s000,00 грн/)
    expect(text).not.toMatch(/Kodeks|zł|PESEL|\{\{/)
    expect(parseContract(text).filter(b => b.kind === 'page')).toHaveLength(1)
  })
})
