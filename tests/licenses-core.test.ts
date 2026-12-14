import { describe, expect, it } from 'vitest'
import {
  cleanLicenseInput,
  guessLicenseType,
  licenseManualFromForm,
  licenseStatus,
  mentionsLicense,
  reminderDates,
  sortLicenses,
} from '@/lib/licenses/core'
import { LICENSE_WORDS } from '@/lib/licenses/texts'
import { detectKind, rankActions, availableActions } from '@/lib/documents/next-actions-core'
import { documentTypeFor } from '@/lib/whatsapp/actions/document'
import { effectiveFolder } from '@/lib/contracts/folders'

describe('licencje – status i przypomnienia', () => {
  it('status wg daty końca', () => {
    expect(licenseStatus(null, '2026-12-14')).toBe('indefinite')
    expect(licenseStatus('2026-12-13', '2026-12-14')).toBe('expired')
    expect(licenseStatus('2026-12-14', '2026-12-14')).toBe('expiring')
    expect(licenseStatus('2027-02-12', '2026-12-14')).toBe('expiring')
    expect(licenseStatus('2027-02-13', '2026-12-14')).toBe('valid')
  })

  it('przypomnienia 60/30/7 dni przed końcem, tylko przyszłe', () => {
    expect(reminderDates('2027-06-30', '2026-12-14')).toEqual([
      { date: '2027-05-01', days: 60 },
      { date: '2027-05-31', days: 30 },
      { date: '2027-06-23', days: 7 },
    ])
    expect(reminderDates('2026-12-30', '2026-12-14')).toEqual([{ date: '2026-12-23', days: 7 }])
    expect(reminderDates('2026-12-01', '2026-12-14')).toEqual([])
    expect(reminderDates(null, '2026-12-14')).toEqual([])
  })

  it('kolejność: najbliższy koniec, bezterminowe na końcu', () => {
    const s = sortLicenses([
      { name: 'B', validUntil: null },
      { name: 'A', validUntil: '2028-01-01' },
      { name: 'C', validUntil: '2027-01-01' },
    ])
    expect(s.map(x => x.name)).toEqual(['C', 'A', 'B'])
  })
})

describe('licencje – formularz', () => {
  it('nazwa wymagana, daty poprawne i w kolejności', () => {
    expect(cleanLicenseInput({ name: ' ' })).toEqual({ ok: false, error: 'name' })
    expect(cleanLicenseInput({ name: 'X', valid_until: '2026-13-01' })).toEqual({ ok: false, error: 'dates' })
    expect(cleanLicenseInput({ name: 'X', valid_from: '2027-01-02', valid_until: '2027-01-01' })).toEqual({
      ok: false,
      error: 'order',
    })
    const r = cleanLicenseInput({ name: ' Licencja  GITD ', type: 'transport', number: ' 123 ', valid_until: '' })
    expect(r).toEqual({
      ok: true,
      value: {
        name: 'Licencja GITD',
        type: 'transport',
        number: '123',
        issuer: null,
        validFrom: null,
        validUntil: null,
        notes: null,
      },
    })
    expect(
      cleanLicenseInput({ name: 'X', type: 'zly' }).ok && cleanLicenseInput({ name: 'X', type: 'zly' }),
    ).toMatchObject({
      value: { type: 'other' },
    })
  })

  it('pola z formularza z plikiem', () => {
    const fd = new FormData()
    fd.append('licenseName', 'Koncesja')
    fd.append('licenseType', 'concession')
    fd.append('licenseValidUntil', '2030-01-01')
    fd.append('licenseValidFrom', 'zła')
    expect(licenseManualFromForm(fd)).toEqual({
      name: 'Koncesja',
      type: 'concession',
      number: undefined,
      issuer: undefined,
      validFrom: undefined,
      validUntil: '2030-01-01',
      notes: undefined,
    })
  })
})

describe('licencje – rozpoznawanie', () => {
  it('rodzaj licencji z nazwy i wydawcy', () => {
    expect(guessLicenseType('Ліцензія на перевезення вантажів, Укртрансбезпека', LICENSE_WORDS.types)).toBe('transport')
    expect(guessLicenseType('Microsoft 365 Business', LICENSE_WORDS.types)).toBe('software')
    expect(guessLicenseType('Концесія на будівництво дороги', LICENSE_WORDS.types)).toBe('concession')
    expect(guessLicenseType('Coś innego', LICENSE_WORDS.types)).toBe('other')
    expect(mentionsLicense('Скан_ЛІЦЕНЗІЯ.pdf', LICENSE_WORDS.keywords)).toBe(true)
  })

  it('„Co z tym zrobić?”: rodzaj licencja i akcja „Dodaj do Licencji”', () => {
    expect(detectKind({ documentType: 'license', fileName: 'x.pdf' })).toEqual({ kind: 'license', confident: true })
    expect(detectKind({ documentType: 'other', fileName: 'ліцензія-перевезення.pdf' }).kind).toBe('license')
    const avail = availableActions({
      canInvoice: true,
      canProtocols: true,
      canHr: true,
      canPolicies: true,
      canLicenses: true,
      canFolders: true,
      canProjects: true,
      inMail: false,
      allPdf: true,
      allReadable: true,
      many: false,
    })
    expect(rankActions([{ kind: 'license', confident: true }], avail).top[0]).toBe('license')
    expect(avail.includes('license')).toBe(true)
  })

  it('rodzaj dokumentu z odczytu AI i dopisku; teczka „Licencje”', () => {
    expect(documentTypeFor({ kind: 'license', companyRole: 'none' }, '')).toBe('license')
    expect(documentTypeFor({ kind: 'other', companyRole: 'unclear' }, 'ліцензія на перевезення')).toBe('license')
    expect(documentTypeFor({ kind: 'invoice', companyRole: 'buyer' }, 'рахунок за ліцензію')).toBe('cost_invoice')
    expect(effectiveFolder({ type: 'license' })).toEqual({ key: 'licenses', auto: true })
  })
})
