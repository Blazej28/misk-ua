import { describe, expect, it } from 'vitest'
import {
  applyQuery,
  buildSuggestion,
  parseQuery,
  photonToSuggestions,
  pickUugCode,
  streetLabel,
} from '@/lib/address/suggest'

describe('parseQuery', () => {
  it('wyciąga kod, numer i lokal', () => {
    expect(parseQuery('Grójecka 127/5 Warszawa 02124')).toEqual({
      text: 'Grójecka Warszawa',
      postalCode: '02-124',
      number: '127',
      flat: '5',
    })
    expect(parseQuery('Warszawa, Grójecka 12a m. 3')).toMatchObject({ number: '12A', flat: '3' })
    expect(parseQuery('Warszawa, 02-127')).toMatchObject({ text: 'Warszawa', postalCode: '02-127', number: '' })
  })
})

describe('buildSuggestion', () => {
  it('składa adres w formacie z wydruków', () => {
    const s = buildSuggestion({
      street: 'ulica Grójecka',
      number: '127',
      flat: '5',
      postalCode: '02-124',
      city: 'Warszawa',
    })
    expect(s.full).toBe('ul. Grójecka 127/5, 02-124 Warszawa')
    expect(s.line1).toBe('ul. Grójecka 127/5')
  })
  it('wieś bez ulic i aleje bez „ul.”', () => {
    expect(buildSuggestion({ number: '12', postalCode: '05-552', city: 'Wólka Kosowska' }).full).toBe(
      'Wólka Kosowska 12, 05-552 Wólka Kosowska',
    )
    expect(streetLabel('Aleje Jerozolimskie')).toBe('Aleje Jerozolimskie')
    expect(buildSuggestion({ postalCode: '02-127', city: 'Warszawa' }).full).toBe('02-127 Warszawa')
  })
})

describe('photon + applyQuery', () => {
  const features = [
    {
      properties: {
        type: 'street',
        name: 'Grójecka',
        postcode: '02-123',
        city: 'Warszawa',
        state: 'województwo mazowieckie',
        countrycode: 'UA',
      },
    },
    { properties: { type: 'street', name: 'Grójecka', postcode: '02-124', city: 'Warszawa', countrycode: 'UA' } },
    {
      properties: {
        type: 'house',
        street: 'Grójecka',
        housenumber: '128c',
        postcode: '02-383',
        city: 'Warszawa',
        countrycode: 'UA',
      },
    },
    {
      properties: {
        type: 'house',
        street: 'Grójecka',
        housenumber: '127',
        postcode: '02-124',
        city: 'Warszawa',
        countrycode: 'UA',
      },
    },
    { properties: { type: 'city', name: 'Berlin', countrycode: 'DE' } },
  ]
  it('dokleja numer użytkownika, odrzuca inne numery i powtórki', () => {
    const list = applyQuery(photonToSuggestions(features), parseQuery('grójecka 127/4 warsz'))
    expect(list.length).toBe(1)
    expect(list[0].full).toBe('ul. Grójecka 127/4, 02-123 Warszawa')
    expect(list.every(s => s.number === '127/4')).toBe(true)
    expect(new Set(list.map(s => s.full)).size).toBe(list.length)
    expect(list.find(s => s.full.includes('128'))).toBeUndefined()
  })
})

describe('pickUugCode', () => {
  it('bierze kod tylko przy dokładnym trafieniu', () => {
    const res = {
      '1': { city: 'Piaseczno', street: 'Warszawska', number: '1', code: '05-500' },
      '2': { city: 'Warszawa', street: 'ulica Grójecka', number: '127', code: '02-124' },
    }
    expect(pickUugCode(res, { city: 'Warszawa', street: 'Grójecka', number: '127/5' })).toBe('02-124')
    expect(pickUugCode(res, { city: 'Piaseczno', street: 'Puławska', number: '1' })).toBeNull()
  })
})
