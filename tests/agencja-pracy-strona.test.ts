import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isPublicApi } from '@/lib/auth/api-access'
import { demoBlockedApi } from '@/lib/demo/api-block'
import { embedConfig, embedMessage, embedSnippet, fieldsError } from '@/lib/work-agency/embed'
import { isSlug, jobFromOrder, jobHidden, parseSubmission, slugFor, toSlug } from '@/lib/work-agency/site'
import { SITE_TEXTS } from '@/lib/work-agency/site-texts'
import type { Order } from '@/lib/work-agency/core'

const today = '2026-12-30'
const person = { kind: 'candidate', name: 'Olena  Test', phone: '+48 500 000 000', consent: true }

describe('własna strona agencji: dane i zgłoszenia', () => {
  it('strony prowadzonej przez MiSK nie ma; identyfikator powstaje sam z nazwy', () => {
    expect(existsSync('app/praca')).toBe(false)
    expect(slugFor('Tashir')).toBe('tashir')
    for (const [n, x] of [['A'], ['Работа'], ['x'.repeat(80), 'a1b2c3'], ['Tashir', 'a1b2c3']])
      expect(isSlug(slugFor(n, x)), n).toBe(true)
  })

  it('identyfikator z nazwy', () => {
    expect(toSlug('Łódzka Agencja Pracy & Spółka')).toBe('lodzka-agencja-pracy-spolka')
    expect(isSlug('tashir')).toBe(true)
    for (const bad of ['ab', '-abc', 'abc-', 'A b c', 'abc/x', 'a'.repeat(41)]) expect(isSlug(bad)).toBe(false)
  })

  it('ogłoszenie widać tylko z numerem KRAZ, w terminie i przy otwartym zamówieniu', () => {
    const j = { published: true, expires_on: null, order_id: 'o' }
    expect(jobHidden(j, [{ id: 'o', status: 'active' }], '123', today)).toBeNull()
    expect(jobHidden(j, [{ id: 'o', status: 'closed' }], '123', today)).toBe('zamówienie zakończone')
    expect(jobHidden(j, [], null, today)).toBe('czeka na numer KRAZ')
    expect(jobHidden({ ...j, expires_on: '2026-12-29' }, [], '123', today)).toBe('minął termin')
    expect(jobHidden({ ...j, published: false }, [], '123', today)).toBe('wyłączone')
  })

  it('szkic z zamówienia nie zdradza klienta ani jego stawki', () => {
    const o = {
      id: 'o',
      job: 'Magazynier',
      client_name: 'Tajny Klient',
      client_rate: 60,
      worker_rate: 40,
      city: 'Łódź',
      service: 'temp',
      start_date: '2027-01-04',
    } as Order
    const j = JSON.stringify(jobFromOrder(o))
    expect(j).toContain('40 грн brutto')
    expect(j).not.toContain('Tajny')
    expect(j).not.toContain('60')
  })

  it('formularze: wymagane pola, zgoda, automat', () => {
    expect(parseSubmission(person)).toMatchObject({ kind: 'candidate', name: 'Olena Test' })
    expect(parseSubmission({ ...person, consent: 'on' })).toEqual({ error: 'consent' })
    expect(parseSubmission({ ...person, phone: '12' })).toEqual({ error: 'phone' })
    expect(parseSubmission({ ...person, email: 'zły' })).toEqual({ error: 'email' })
    expect(parseSubmission({ ...person, website: 'http://spam' })).toEqual({ spam: true })
    expect(parseSubmission({ ...person, kind: 'company' })).toEqual({ error: 'company' })
    expect(parseSubmission({ ...person, kind: 'company', company: 'F', job: 'Spawacz', headcount: '4' })).toMatchObject(
      {
        kind: 'company',
        headcount: 4,
      },
    )
  })

  it('każdy język ma wszystkie teksty', () => {
    const keys = Object.keys(SITE_TEXTS.pl).sort()
    for (const t of Object.values(SITE_TEXTS)) {
      expect(Object.keys(t).sort()).toEqual(keys)
      expect(Object.values(t).every(Boolean)).toBe(true)
    }
  })

  it('fragment na własnej stronie: ustawienia, własne teksty i wiadomość bez klucza', () => {
    expect(embedConfig(null)).toMatchObject({ layout: 'list', fields: [], show: { jobs: true, langs: true } })
    const c = embedConfig({
      layout: 'cards',
      show: { jobs: false, obce: true },
      fields: [
        { key: 'Promocja świąteczna', value: ' Premia ' },
        { key: 'promocja swiateczna', value: 'druga' },
        { key: 'telefon', value: 'x' },
      ],
    })
    expect(c.show.jobs).toBe(false)
    expect(c.show).not.toHaveProperty('obce')
    expect(c.layout).toBe('cards')
    expect(c.fields).toEqual([{ key: 'promocja-swiateczna', value: 'Premia' }])
    expect(fieldsError({ fields: [{ key: 'telefon' }] })).toContain('zajęta')
    expect(fieldsError({ fields: [{ key: 'a' }, { key: 'A' }] })).toContain('powtarza')
    expect(fieldsError({ fields: [{ key: ' ' }] })).toContain('nazwę')
    expect(fieldsError({ fields: c.fields })).toBeNull()
    const m = embedMessage('https://pl.misk.work', 'tashir', c.fields)
    expect(m).toContain(embedSnippet('https://pl.misk.work', 'tashir'))
    expect(m).toContain('promocja-swiateczna')
    expect(m).not.toContain('x-misk-key')
  })

  it('skrypt fragmentu wstawia dane tylko jako tekst i nie używa ciasteczek', () => {
    const js = readFileSync('public/agencja.js', 'utf8')
    expect(js).not.toMatch(
      /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|document\.cookie|localStorage/,
    )
    expect(js).not.toMatch(/credentials: 'include'/)
  })

  it('trasa publiczna tylko pod adresem strony; w demo fragmentu nie można włączyć', () => {
    expect(isPublicApi('POST', '/api/public/agencja-pracy/tashir')).toBe(true)
    expect(isPublicApi('DELETE', '/api/public/agencja-pracy/tashir')).toBe(false)
    expect(isPublicApi('GET', '/api/agencja-pracy/strona')).toBe(false)
    expect(demoBlockedApi('PUT', '/api/agencja-pracy/strona')).toBe(true)
    expect(demoBlockedApi('POST', '/api/agencja-pracy/ogloszenia')).toBe(false)
  })
})
