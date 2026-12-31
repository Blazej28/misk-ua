import { describe, expect, it } from 'vitest'
import { matchDemoKind, matchNeeds, staffFromText } from '@/lib/demo/match'
import { contactPatch, lastNeeds, parseContactRequest, shouldAskForContact, type LeadRow } from '@/lib/demo/contact'
import { GUEST_LEAD_NAME } from '@/lib/demo/guest'
import { FIRST_PROMPT_SECONDS, SECOND_PROMPT_SECONDS, promptDue } from '@/lib/demo/contact-timer'
import { analyzeNeeds, modulesFor } from '@/lib/demo/personalize'

const lead = (o: Partial<LeadRow> = {}): LeadRow => ({
  id: 'l1',
  name: GUEST_LEAD_NAME,
  email: '',
  phone: null,
  demo_kind: 'fop2',
  consent_contact: false,
  ...o,
})

describe('„Czym się zajmujesz?”: dobór demo', () => {
  it.each([
    ['Маю кондитерську у Львові та 4 працівників', 'fop2', true],
    ['Продаж і монтаж кондиціонерів', 'fop3', true],
    ['ТОВ, ремонт офісів', 'tov', true],
    ['Ведемо бухгалтерський облік: бухгалтерське бюро, 40 клієнтів', 'biuro', true],
    ['Бухгалтерские услуги для ФЛП', 'biuro', true],
    ['Салон краси', 'fop2', false],
    ['Кав’ярня в центрі', 'fop2', false],
    ['Інтернет-магазин одягу', 'fop3', false],
    ['Будівництво приватних будинків: будуємо самі', 'tov', false],
  ])('%s → %s', (text, kind, exact) => {
    expect(matchDemoKind(text)).toEqual({ kind, exact })
  })

  it('пошук бухгалтера – це не бюро, а порожній опис нічого не вгадує', () => {
    expect(matchDemoKind('Шукаю бухгалтера для салону краси')?.kind).toBe('fop2')
    expect(matchDemoKind('добрий день')).toBeNull()
    expect(matchNeeds('')).toMatchObject({ kind: null, features: [] })
  })

  it('кількість працівників із цифр і слів', () => {
    expect(staffFromText('маю 14 постійних працівників')).toBe(14)
    expect(staffFromText('двоє водіїв')).toBe(2)
    expect(staffFromText('маю 5 авто')).toBeNull()
  })
})

describe('funkcje z opisu', () => {
  it('kalendarz wizyt i Allegro są w programie, więc nie ma ich na liście „napiszemy dla Ciebie”', () => {
    const a = analyzeNeeds('календар візитів, продажі на Prom, рахунки в євро')
    expect(a.existing.map(f => f.id)).toEqual(expect.arrayContaining(['bookings', 'online_sales']))
    expect(a.missing).toEqual([])
    expect(modulesFor(['bookings', 'recipes'])).toEqual(expect.arrayContaining(['bookings', 'recipes']))
  })
})

describe('okienko „Porozmawiajmy o Twojej firmie”', () => {
  it('wymaga poprawnego kontaktu i zgody', () => {
    expect(parseContactRequest({ contact: '', consent: true })).toHaveProperty('error')
    expect(parseContactRequest({ contact: 'abc', consent: true })).toHaveProperty('error')
    expect(parseContactRequest({ contact: '050 123 45 67' })).toHaveProperty('error')
    expect(
      parseContactRequest({ contact: '050 123 45 67', consent: true, callTime: 'toString', name: 'Jan\nX' }),
    ).toEqual({
      name: 'Jan X',
      email: null,
      phone: '+380501234567',
      needs: '',
      callTime: 'any',
    })
  })

  it('uzupełnia leada gościa i nie gubi wcześniejszych opisów', () => {
    const before = lead({ personalization: [{ at: 'a', needs: 'salon' }] })
    const r = parseContactRequest({ contact: '0501234567', consent: true, needs: 'grafik', callTime: 'morning' })
    if ('error' in r) throw new Error(r.error)
    const p = contactPatch(before, r, 'teraz')
    expect(p).toMatchObject({ name: '+380501234567', phone: '+380501234567', consent_contact: true, status: 'new' })
    expect(p.personalization).toHaveLength(2)
    expect(lastNeeds(p as unknown as LeadRow)).toBe('grafik')
  })

  it('sam telefon nie kasuje imienia ani e-maila podanych wcześniej', () => {
    const r = parseContactRequest({ contact: '0501234567', consent: true })
    if ('error' in r) throw new Error(r.error)
    const p = contactPatch(lead({ name: 'Anna', email: 'a@example.test' }), r, 'teraz')
    expect(p).toMatchObject({ name: 'Anna', email: 'a@example.test' })
  })

  it('samo pokazuje się tylko gościom bez kontaktu', () => {
    expect(shouldAskForContact(lead())).toBe(true)
    expect(shouldAskForContact(null)).toBe(false)
    expect(shouldAskForContact(lead({ consent_contact: true, phone: '+380501234567' }))).toBe(false)
    expect(shouldAskForContact(lead({ source_user_id: 'u1' }))).toBe(false)
  })

  it('po 3 minutach, potem raz po kolejnych 15 i koniec', () => {
    expect(promptDue({ seconds: FIRST_PROMPT_SECONDS - 5, shown: 0 })).toBe(false)
    expect(promptDue({ seconds: FIRST_PROMPT_SECONDS, shown: 0 })).toBe(true)
    expect(promptDue({ seconds: FIRST_PROMPT_SECONDS + 5, shown: 1 })).toBe(false)
    expect(promptDue({ seconds: SECOND_PROMPT_SECONDS, shown: 1 })).toBe(true)
    expect(promptDue({ seconds: 99_999, shown: 2 })).toBe(false)
    expect(promptDue({ seconds: 99_999, shown: 0, done: true })).toBe(false)
  })
})
