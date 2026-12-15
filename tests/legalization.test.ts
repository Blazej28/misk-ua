import { describe, expect, it } from 'vitest'
import {
  assess,
  daysUsed,
  dueLegalReminder,
  legalAlerts,
  legalReminderMessage,
  legalStatus,
  shortStay,
  staysFor,
} from '@/lib/hr/legalization/assess'
import { CHEATSHEET } from '@/lib/hr/legalization/cheatsheet'
import { COUNTRIES, LEGAL_UPDATES, SOURCES, STAY_TYPES, WORK_BASES } from '@/lib/hr/legalization/data'

const today = '2026-11-29'

describe('przewodnik legalizacji', () => {
  it('UE: bez zezwolenia i bez oświadczenia', () => {
    const r = assess({ country: 'DE', stay: 'eu', work: 'standard', today })
    expect(r.verdict).toBe('ok')
    expect(r.options.map(o => o.basis)).toEqual(['free_movement'])
    expect(staysFor('NO').map(s => s.key)).toEqual(['eu'])
  })

  it('Mołdawia w ruchu bezwizowym: oświadczenie zalecane, zezwolenie jako alternatywa', () => {
    const r = assess({ country: 'MD', stay: 'visa_free', work: 'standard', today })
    expect(r.verdict).toBe('basis')
    expect(r.options.find(o => o.recommended)?.basis).toBe('statement')
    expect(r.options.map(o => o.basis)).toContain('permit')
    expect(r.warnings.join(' ')).toMatch(/90 dni/)
  })

  it('Ukraina: powiadomienie (UKR i legalny pobyt), status UKR i CUKR tylko dla Ukrainy', () => {
    const r = assess({ country: 'UA', stay: 'ukr', work: 'standard', today })
    expect(r.options.find(o => o.recommended)?.basis).toBe('notification_ua')
    expect(staysFor('UA').map(s => s.key)).toEqual(expect.arrayContaining(['ukr', 'cukr']))
    expect(staysFor('IN').map(s => s.key)).not.toContain('ukr')
    expect(assess({ country: 'UA', stay: 'cukr', work: 'standard', today }).options[0].basis).toBe('exempt')
  })

  it('Gruzja, Kolumbia, Wenezuela w ruchu bezwizowym: zezwolenie na pracę zablokowane od 22.08.2026', () => {
    for (const c of ['GE', 'CO', 'VE']) {
      const r = assess({ country: c, stay: 'visa_free', work: 'standard', today })
      expect(r.verdict).toBe('blocked')
      expect(r.options[0].blocked).toMatch(/1072/)
      expect(r.sources).toContain('rozp-1072')
    }
    // przed wejściem w życie – jeszcze można
    expect(assess({ country: 'GE', stay: 'visa_free', work: 'standard', today: '2026-08-21' }).verdict).toBe('basis')
    // na wizie albo karcie pobytu rozporządzenie nie ma zastosowania
    expect(assess({ country: 'CO', stay: 'visa_d', work: 'standard', today }).verdict).toBe('basis')
    // Karta Polaka: zezwolenie zablokowane, zostaje tylko zwolnienie do potwierdzenia w urzędzie
    expect(assess({ country: 'GE', stay: 'visa_free', work: 'standard', kartaPolaka: true, today }).verdict).toBe(
      'check',
    )
  })

  it('przepis przejściowy § 2: praca zaczęta przed 22.08.2026 trwa do końca pobytu bezwizowego', () => {
    const r = assess({ country: 'GE', stay: 'visa_free', work: 'standard', startedBeforeBan: true, today })
    expect(r.verdict).toBe('basis')
    expect(r.options[0].note).toMatch(/przejściowy/)
  })

  it('Gruzja i Rosja nie mają oświadczeń, praca sezonowa ma osobne zezwolenie', () => {
    const ru = assess({ country: 'RU', stay: 'visa_d', work: 'standard', today })
    expect(ru.options.map(o => o.basis)).toEqual(['permit'])
    expect(ru.warnings.join(' ')).toMatch(/Rosja/)
    const season = assess({ country: 'UA', stay: 'visa_d', work: 'seasonal', today })
    expect(season.options.map(o => o.basis)).toEqual(['permit_seasonal'])
  })

  it('brak tytułu pobytowego blokuje, karta innego państwa Schengen nie daje prawa do pracy', () => {
    expect(assess({ country: 'IN', stay: 'none', work: 'standard', today }).verdict).toBe('blocked')
    const r = assess({ country: 'IN', stay: 'other_schengen', work: 'standard', today })
    expect(r.verdict).toBe('basis')
    expect(r.warnings.join(' ')).toMatch(/innego państwa Schengen/)
  })

  it('dane są spójne: źródła istnieją, ściąga ma 42 slajdy prezentacji + 3 uzupełnienia', () => {
    for (const b of Object.values(WORK_BASES)) for (const s of b.sources) expect(SOURCES[s]).toBeTruthy()
    for (const s of STAY_TYPES) for (const id of s.sources) expect(SOURCES[id]).toBeTruthy()
    expect(new Set(COUNTRIES.map(c => c.code)).size).toBe(COUNTRIES.length)
    expect(CHEATSHEET).toHaveLength(45)
    for (const u of LEGAL_UPDATES) for (const n of u.slides) expect(CHEATSHEET.some(s => s.slide === n)).toBe(true)
  })
})

describe('kalkulator 90/180', () => {
  it('liczy dzień wjazdu i wyjazdu', () => {
    expect(daysUsed([{ entry: '2026-11-01', exit: '2026-11-10' }], '2026-11-29')).toBe(10)
  })

  it('pomija dni sprzed okna 180 dni', () => {
    expect(daysUsed([{ entry: '2026-01-01', exit: '2026-03-31' }], '2026-09-30')).toBe(0)
  })

  it('wylicza ostatni legalny dzień przy pobycie bez przerwy', () => {
    const r = shortStay([{ entry: '2026-11-01' }], '2026-11-29')
    expect(r.used).toBe(29)
    expect(r.left).toBe(61)
    expect(r.lastLegalDay).toBe('2027-01-29') // 90. dzień od 1.11 włącznie
  })

  it('wykrywa przekroczenie', () => {
    const r = shortStay([{ entry: '2026-08-01', exit: '2026-11-15' }], '2026-11-29')
    expect(r.overstay).toBe(true)
    expect(r.lastLegalDay).toBeNull()
  })
})

describe('kartoteka cudzoziemca', () => {
  const base = { id: 'a', active: true, citizenship: 'UA', stay_basis: 'visa_d' }

  it('status i alerty tylko dla obywateli spoza UE', () => {
    expect(legalStatus({ ...base, citizenship: 'DE' }, today).status).toBe('none')
    expect(legalStatus({ ...base, citizenship: 'PL' }, today).status).toBe('none')
    expect(legalStatus(base, today).status).toBe('missing')
    expect(legalStatus({ ...base, stay_basis: 'permanent' }, today).status).toBe('ok')
    const s = legalStatus({ ...base, stay_valid_until: '2027-05-01', work_valid_until: '2026-12-10' }, today)
    expect(s).toMatchObject({ status: 'expiring', what: 'praca', days: 11 })
    expect(
      legalAlerts(
        [
          { ...base, work_valid_until: '2026-11-20' },
          { ...base, id: 'b', active: false },
        ],
        today,
      ),
    ).toHaveLength(1)
  })

  it('przypomnienia 30 i 7 dni przed najbliższą datą', () => {
    expect(dueLegalReminder({ ...base, stay_valid_until: '2026-12-20' }, today)).toBe('month')
    expect(
      dueLegalReminder({ ...base, stay_valid_until: '2026-12-20', legal_reminder_month_sent_at: 'x' }, today),
    ).toBeNull()
    expect(
      dueLegalReminder({ ...base, stay_valid_until: '2026-12-03', legal_reminder_month_sent_at: 'x' }, today),
    ).toBe('week')
    expect(dueLegalReminder({ ...base, stay_valid_until: '2027-03-01' }, today)).toBeNull()
    expect(dueLegalReminder({ ...base, citizenship: 'DE', stay_valid_until: '2026-12-03' }, today)).toBeNull()
    const m = legalReminderMessage(
      { ...base, first_name: 'Olena', last_name: 'K', work_basis: 'statement', work_valid_until: '2026-12-01' },
      today,
    )
    expect(m.title).toBe('Prawo do pracy kończy się za 2 dni: Olena K')
    expect(m.body).toMatch(/Oświadczenie/)
  })
})

describe('poprawki wg uwag specjalistki (14.12.2026)', () => {
  it('Armenia nie ma ruchu bezwizowego; jest droga zatrudnienia przy braku pobytu', () => {
    expect(staysFor('AM').map(s => s.key)).not.toContain('visa_free')
    expect(staysFor('MD').map(s => s.key)).toContain('visa_free')
    const r = assess({ country: 'AM', stay: 'none', work: 'standard', today })
    expect(r.verdict).toBe('blocked')
    const path = r.sections.find(s => s.key === 'path_abroad')
    expect(path?.items.join(' ')).toMatch(/oświadczenie/)
    expect(path?.items.join(' ')).toMatch(/wiz/)
    expect(r.sections.map(s => s.key)).toEqual(expect.arrayContaining(['path', 'path_abroad']))
  })

  it('paszport biometryczny nie wyklucza: „jest jeszcze w swoim kraju” dla każdego państwa spoza UE', () => {
    for (const code of ['AM', 'IN', 'MD', 'GE', 'UA']) expect(staysFor(code).map(s => s.key)).toContain('abroad')
    const am = assess({ country: 'AM', stay: 'abroad', work: 'standard', today })
    expect(am.verdict).toBe('basis')
    expect(am.options.find(o => o.recommended)?.basis).toBe('statement')
    expect(am.headline).toMatch(/konsulacie/)
    expect(am.sections.find(s => s.key === 'path_abroad')?.items.join(' ')).toMatch(/Dokument: /)
    // pierwsza karta to droga sprowadzenia
    expect(am.sections.filter(s => s.key.startsWith('path'))[0].key).toBe('path_abroad')
    const md = assess({ country: 'MD', stay: 'abroad', work: 'standard', today })
    expect(md.headline).toMatch(/bez wizy/)
    const ind = assess({ country: 'IN', stay: 'abroad', work: 'standard', today })
    expect(ind.options.find(o => o.recommended)?.basis).toBe('permit')
  })

  it('Karta Polaka + wiza C: zalecane oświadczenie albo zezwolenie (wg szkolenia), nie „bez zezwolenia”', () => {
    const r = assess({ country: 'BY', stay: 'visa_c', work: 'standard', kartaPolaka: true, today })
    expect(r.verdict).toBe('basis')
    expect(r.options.find(o => o.recommended)?.basis).toBe('statement')
    expect(r.options.find(o => o.basis === 'karta_polaka')?.recommended).toBe(false)
    expect(r.warnings.join(' ')).toMatch(/nie daje prawa do wykonywania pracy/)
    expect(r.headline).not.toMatch(/bez oświadczenia/)
  })

  it('wiza turystyczna: praca niemożliwa także z Kartą Polaka', () => {
    const r = assess({ country: 'BY', stay: 'visa_tourist', work: 'standard', kartaPolaka: true, today })
    expect(r.verdict).toBe('blocked')
    expect(r.options).toEqual([])
  })

  it('agencja: KRAZ i starosta; zawsze minimum wynagrodzenia; decyzja wojewody', () => {
    const r = assess({ country: 'MD', stay: 'visa_free', work: 'agency', today })
    const keys = r.sections.map(s => s.key)
    expect(keys).toEqual(expect.arrayContaining(['wage', 'starosta', 'agency', 'path']))
    expect(r.sections.find(s => s.key === 'wage')?.items.join(' ')).toMatch(/4\s?806/)
    const b = assess({ country: 'IN', stay: 'blue_card', work: 'standard', today })
    expect(b.headline).toMatch(/wojewody właściwego/)
  })

  it('MiSKa: odpowiedź o Armenii i KRAZ', async () => {
    const { legalizationAnswer, findCountry } = await import('@/lib/si-msk/legalization-tool')
    expect(findCountry('armenia')?.code).toBe('AM')
    expect(findCountry('GE')?.code).toBe('GE')
    const a = legalizationAnswer({ obywatelstwo: 'Armenia', temat: 'KRAZ agencja', today })
    expect(a).toMatch(/Armenia: jest jeszcze w swoim kraju/)
    expect(a).toMatch(/KRAZ/)
  })
})
