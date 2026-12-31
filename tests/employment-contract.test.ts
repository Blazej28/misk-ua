import { IS_UA } from '@/lib/country'
import { describe, expect, it } from 'vitest'
import fs from 'fs'
import path from 'path'
import {
  employmentContractData,
  employmentContractError,
  employmentContractRow,
  hoursPerWeek,
  minimumWageWarning,
  workTimeFraction,
  workTimeFromHours,
  workTimeLabel,
} from '@/lib/hr/employment-contract'
import { employmentContractSchema } from '@/lib/hr/employment-contract-schema'
import { builtinTemplate, contractValues, fillTemplate, missingFields } from '@/lib/hr/contracts/templates'
import { buildContractPdf } from '@/lib/hr/contracts/generator'

const base = {
  company_id: 'c1',
  employee_id: '6f1c2b1e-1111-4222-8333-444455556666',
  contract_number: 'UoP 1/2026',
  employment_kind: 'indefinite',
  contract_date: '2026-12-01',
  sign_place: 'Kraków',
  start_date: '2026-12-01',
  end_date: null,
  position: 'Specjalista ds. sprzedaży',
  work_location: 'Kraków, ul. Długa 1',
  work_time: '1/1',
  salary_type: 'monthly',
  salary_gross: 6500,
}

describe('umowa o pracę – wymiar etatu', () => {
  it('liczy ułamek i godziny', () => {
    expect(workTimeFraction('1/2')).toBe(0.5)
    expect(workTimeFraction('3 / 4')).toBe(0.75)
    expect(workTimeFraction('5/4')).toBeNull()
    expect(workTimeFraction('pół')).toBeNull()
    expect(hoursPerWeek('1/2')).toBe(20)
    expect(hoursPerWeek('7/8')).toBe(35)
    expect(workTimeLabel('1/1')).toBe('pełny etat (1/1)')
    expect(workTimeLabel('1/2')).toBe('1/2 etatu')
    expect(workTimeFromHours(40)).toBe('1/1')
    expect(workTimeFromHours(20)).toBe('1/2')
  })
})

describe('umowa o pracę – walidacja', () => {
  it('przyjmuje poprawną umowę i zapisuje stawkę dla listy płac', () => {
    const v = employmentContractSchema.parse({ ...base, work_time: '1/2', salary_gross: '3500,5'.replace(',', '.') })
    expect(employmentContractError(v)).toBeNull()
    const row = employmentContractRow(v)
    expect(row).toMatchObject({
      salary_gross: 3500.5,
      salary_type: 'monthly',
      hours_per_week: 20,
      is_permanent: true,
      end_date: null,
      contract_type: 'employment_contract',
    })
  })
  it('wymaga stanowiska, wynagrodzenia i końca umowy na czas określony', () => {
    expect(employmentContractSchema.safeParse({ ...base, position: '' }).success).toBe(false)
    expect(employmentContractSchema.safeParse({ ...base, salary_gross: 0 }).success).toBe(false)
    const fixed = employmentContractSchema.parse({ ...base, employment_kind: 'fixed' })
    expect(employmentContractError(fixed)).toMatch(/do kiedy/)
  })
  it('okres próbny najwyżej 3 miesiące, zawarcie nie później niż start', () => {
    const trial = employmentContractSchema.parse({ ...base, employment_kind: 'trial', end_date: '2027-03-15' })
    expect(employmentContractError(trial)).toMatch(/3 miesiące/)
    const late = employmentContractSchema.parse({ ...base, contract_date: '2026-12-05' })
    expect(employmentContractError(late)).toMatch(/najpóźniej/)
  })
  it('ostrzega o pensji poniżej minimalnej (proporcjonalnie do etatu)', () => {
    expect(
      minimumWageWarning({ salary_type: 'monthly', salary_gross: 4000, work_time: '1/1', start_date: '2026-12-01' }),
    ).toMatch(/minimalne/)
    expect(
      minimumWageWarning({ salary_type: 'monthly', salary_gross: 2500, work_time: '1/2', start_date: '2026-12-01' }),
    ).toBeNull()
  })
})

describe('umowa o pracę – wydruk z szablonu', () => {
  const company = { name: 'Firma Test sp. z o.o.', address: 'ul. Krótka 2, 30-001 Kraków', nip: '1234567890' }
  const employee = {
    first_name: 'Anna',
    last_name: 'Nowak',
    pesel: '90010112346',
    street_address: 'ul. Polna 3',
    postal_code: '31-000',
    city: 'Kraków',
  }

  it.skipIf(IS_UA)('wstawia stanowisko, etat, wynagrodzenie i składniki', () => {
    const data = employmentContractData(
      {
        ...employmentContractRow(
          employmentContractSchema.parse({ ...base, work_time: '3/4', other_pay: 'premia uznaniowa' }),
        ),
      },
      employee,
      company,
    )
    const values = contractValues(data)
    const text = fillTemplate(builtinTemplate('employment_contract').body, values, true)
    expect(text).toContain('Specjalista ds. sprzedaży')
    expect(text).toContain('3/4 etatu')
    expect(text).toMatch(/6\s?500,00 zł brutto/)
    expect(text).toContain('miesięcznie')
    expect(text).toContain('premia uznaniowa')
    expect(text).toContain('na czas nieokreślony od dnia 01.12.2026')
    expect(text).toContain('ul. Polna 3, 31-000 Kraków')
    expect(text).toContain('a Panią **Anna Nowak**')
    expect(text).toContain('zatrudnia Panią')
    expect(text).toContain('przeciętnie 6 godz. na dobę, tygodniowa norma czasu pracy 30 godz.')
    expect(text).toContain('otrzymałam')
    expect(text).toContain('regulaminu pracy')
    expect(text).not.toMatch(/\{\{/)
  })

  it.skipIf(IS_UA)('stawka godzinowa ma dopisek „za każdą godzinę pracy”', () => {
    const data = employmentContractData(
      employmentContractRow(employmentContractSchema.parse({ ...base, salary_type: 'hourly', salary_gross: 35 })),
      employee,
      company,
    )
    expect(contractValues(data)['wynagrodzenie zasadnicze']).toMatch(/35,00 zł brutto .* za każdą godzinę pracy/)
  })

  it('pokazuje brakujące dane (np. kto podpisuje za firmę)', () => {
    const data = employmentContractData(employmentContractRow(employmentContractSchema.parse(base)), employee, company)
    const body = builtinTemplate('employment_contract').body
    expect(missingFields(body, contractValues(data))).toContain('Kto reprezentuje firmę')
  })

  it.skipIf(IS_UA)('wzór biura: okres próbny, REGON, pełny etat, litery a)–g) jako punkty', async () => {
    const T = await import('@/lib/hr/contracts/templates')
    const c = employmentContractRow(
      employmentContractSchema.parse({ ...base, employment_kind: 'trial', end_date: '2027-02-28' }),
    )
    const data = employmentContractData(
      c,
      { ...employee, pesel: '90010112356', first_name: 'Jan' },
      { ...company, regon: '123456785' },
    )
    const text = fillTemplate(builtinTemplate('employment_contract').body, contractValues(data), false)
    expect(text).toContain('zatrudnia Pana **na okres próbny od dnia 01.12.2026 do dnia 28.02.2027**')
    expect(text).toContain('Kraków, REGON 123456785, NIP 1234567890')
    expect(text).toContain('8 godzin na dobę, tygodniowa norma czasu pracy 40 godzin')
    const items = T.parseContract(text)
      .filter(b => b.kind === 'item')
      .map(b => (b as { label: string }).label)
    expect(items).toEqual(['1.', '2.', 'a)', 'b)', 'c)', 'd)', 'e)', 'f)', 'g)', '3.', '4.'])
    expect(T.parseContract(text).filter(b => b.kind === 'signatures')).toHaveLength(2)
    // wzór rozszerzony z RODO zostaje do wyboru
    expect(T.BUILTIN_TEMPLATES.filter(t => t.kind === 'employment_contract').map(t => t.id)).toEqual([
      'builtin:employment_contract',
      'builtin:employment_contract_full',
    ])
  })

  it.skipIf(IS_UA)('składa PDF', async () => {
    const dir = path.join(process.cwd(), 'lib/hr/contracts/fonts')
    const fonts = {
      regular: fs.readFileSync(path.join(dir, 'LiberationSans-Regular.ttf')),
      bold: fs.readFileSync(path.join(dir, 'LiberationSans-Bold.ttf')),
    }
    const data = employmentContractData(employmentContractRow(employmentContractSchema.parse(base)), employee, company)
    const text = fillTemplate(builtinTemplate('employment_contract').body, contractValues(data), true)
    const { bytes, pages } = await buildContractPdf(text, { ...company, title: 'Umowa o pracę nr UoP 1/2026' }, fonts)
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-')
    expect(pages).toBe(1)
  })
})
