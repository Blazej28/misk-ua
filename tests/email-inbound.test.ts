import crypto from 'crypto'
// SK: domeny adresów firm są inne niż w PL (tylko dokumenty.mojasuperksiegowa.pl, bez catch-all) – testy domen PL pominięte.
import { IS_UA } from '@/lib/country'
import { describe, expect, it } from 'vitest'
import {
  attachmentType,
  bareEmail,
  companySlug,
  defaultInboxCandidates,
  validateCustomLocal,
  fromHeader,
  replySubject,
  newInboxToken,
  pickAttachments,
  isReadableByAi,
  emailBodyText,
  TOKEN_RE,
  tokensFromRecipients,
  verifySvixSignature,
} from '@/lib/email/inbound-core'

const D = 'faktury.mojasuperksiegowa.pl'

describe('faktury z maila – adres firmy', () => {
  it('adres domyślny: nazwa firmy + 6 losowych znaków (bez nazwy 10 znaków)', () => {
    for (let i = 0; i < 50; i++) {
      expect(newInboxToken()).toMatch(/^[a-z2-9]{10}$/)
      const t = newInboxToken('KUPCY Sp. z o.o.')
      expect(t).toMatch(/^kupcy-[a-z2-9]{6}$/)
      expect(t).toMatch(TOKEN_RE)
    }
  })
  it('adres pierwszy: sama nazwa, przy dublu nazwa z 3 cyframi', () => {
    const c = defaultInboxCandidates('KUPCY Sp. z o.o.')
    expect(c[0]).toBe('kupcy')
    expect(c[1]).toMatch(/^kupcy-[0-9]{3}$/)
    expect(c.at(-1)).toMatch(/^kupcy-[a-z2-9]{6}$/)
    expect(defaultInboxCandidates('Demo')[0]).toMatch(/^demo-/) // zarezerwowane → od razu z cyframi
    expect(defaultInboxCandidates('')[0]).toMatch(/^[a-z2-9]{10}$/)
  })
  it('nazwa firmy w adresie', () => {
    expect(companySlug('Łódzka Stal S.A.')).toBe('lodzka-stal')
    expect(companySlug('SMAKOL spółka z o.o.')).toBe('smakol')
    expect(companySlug('Przedsiębiorstwo Usługowo Handlowe Kowalski')).toBe('przedsiebiorstwo')
    expect(companySlug('!!!')).toBe('')
    expect(companySlug('KUPCY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ')).toBe('kupcy')
    expect(companySlug('Malowanie Wnętrz')).toBe('malowanie-wnetrz')
    expect(companySlug('Malowanie Wnętrz Sp. z o.o.')).toBe('malowanie-wnetrz')
    expect(companySlug('BUDREX SPÓŁKA AKCYJNA')).toBe('budrex')
    expect(companySlug('P.H.U. „ALFA” Jan Kowalski')).toBe('alfa')
    expect(companySlug('PPHU Beta Jan Nowak')).toBe('beta')
    expect(companySlug('Kowalski i Wspólnicy spółka jawna')).toBe('kowalski')
  })
  it('własny adres: zasady i zarezerwowane nazwy', () => {
    expect(validateCustomLocal(' Kupcy ')).toEqual({ local: 'kupcy' })
    expect(validateCustomLocal('kupcy@faktury.mojasuperksiegowa.pl')).toEqual({ local: 'kupcy' })
    expect(validateCustomLocal('fach.owcy-2')).toEqual({ local: 'fach.owcy-2' })
    expect(validateCustomLocal('ab')).toHaveProperty('error')
    expect(validateCustomLocal('-kupcy')).toHaveProperty('error')
    expect(validateCustomLocal('fach..owcy')).toHaveProperty('error')
    expect(validateCustomLocal('fachówcy')).toHaveProperty('error')
    expect(validateCustomLocal('fach+owcy')).toHaveProperty('error')
    expect(validateCustomLocal('kontakt')).toHaveProperty('error')
  })
  it.skipIf(IS_UA)('wyciąga tokeny tylko z naszej domeny', () => {
    expect(
      tokensFromRecipients(
        [
          'Faktury <ABCDEFGH23@faktury.mojasuperksiegowa.pl>',
          'kontakt@mojasuperksiegowa.pl',
          'abcdefgh23+x@' + D,
          'kupcy@' + D,
          'a@' + D,
          5,
        ],
        D,
      ),
      // kontakt@mojasuperksiegowa.pl → skrzynka firmy MiSK (CATCH_ALL_DOMAINS)
    ).toEqual(['abcdefgh23', 'kontakt', 'kupcy'])
  })
  it.skipIf(IS_UA)('przyjmuje adresy w nowej i starej domenie', () => {
    expect(
      tokensFromRecipients([
        'dopieszczanie@pl.misk.work',
        'Kupcy <KUPCY@dokumenty.mojasuperksiegowa.pl>',
        'firma@de.misk.work',
        'obcy@misk.work',
      ]),
    ).toEqual(['dopieszczanie', 'kupcy'])
  })
  it.skipIf(IS_UA)('stary adres skrzynki MiSK (misk-kontakt@) trafia do nowej (kontakt@)', () => {
    expect(tokensFromRecipients(['misk-kontakt@pl.misk.work', 'kontakt@pl.misk.work'])).toEqual(['kontakt'])
    expect(tokensFromRecipients(['Misk-Kontakt+x@pl.misk.work'])).toEqual(['kontakt'])
  })
  it.skipIf(IS_UA)('każdy adres w mojasuperksiegowa.pl trafia do skrzynki firmy MiSK', () => {
    expect(tokensFromRecipients(['Kontakt <kontakt@mojasuperksiegowa.pl>'])).toEqual(['kontakt'])
    expect(tokensFromRecipients(['bd@mojasuperksiegowa.pl', 'misk-kontakt@pl.misk.work'])).toEqual(['kontakt'])
    expect(tokensFromRecipients(['x@dokumenty.mojasuperksiegowa.pl'])).toEqual([])
  })
  it('bareEmail', () => {
    expect(bareEmail('Jan K <Jan@Firma.PL>')).toBe('jan@firma.pl')
    expect(bareEmail(' a@b.pl ')).toBe('a@b.pl')
  })
})

describe('faktury z maila – załączniki', () => {
  it('rozpoznaje typ po rozszerzeniu, gdy nagłówek jest ogólny', () => {
    expect(attachmentType({ filename: 'FV 12.PDF', content_type: 'application/octet-stream' })).toBe('application/pdf')
    expect(attachmentType({ filename: 'x.jpg', content_type: 'image/jpg' })).toBe('image/jpeg')
  })
  it('rozpoznaje Excel i Word po rozszerzeniu', () => {
    expect(attachmentType({ filename: 'Przychody 2026.xlsx', content_type: 'application/octet-stream' })).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    expect(isReadableByAi({ filename: 'a.xlsx', content_type: null })).toBe(false)
    expect(isReadableByAi({ filename: 'a.pdf', content_type: null })).toBe(true)
  })
  it('treść maila z HTML zamienia na tekst', () => {
    expect(
      emailBodyText({ html: '<p>Dzień dobry,</p><p>w załączniku &amp; więcej<br>Pozdrawiam</p><style>p{}</style>' }),
    ).toBe('Dzień dobry,\nw załączniku & więcej\nPozdrawiam')
    expect(emailBodyText({ text: ' Treść ', html: '<p>x</p>' })).toBe('Treść')
  })
  it('pomija logo w stopce, za duże pliki i nieznane typy', () => {
    const picked = pickAttachments([
      { id: '1', filename: 'fv.pdf', content_type: 'application/pdf', size: 50_000 },
      { id: '2', filename: 'logo.png', content_type: 'image/png', content_disposition: 'inline', size: 4_000 },
      { id: '3', filename: 'skan.jpg', content_type: 'image/jpeg', size: 900_000 },
      {
        id: '4',
        filename: 'umowa.docx',
        content_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      },
      { id: '5', filename: 'big.pdf', content_type: 'application/pdf', size: 40 * 1024 * 1024 },
      { id: '6', filename: 'program.exe', content_type: 'application/octet-stream' },
      { id: '7', filename: 'Przychody 2026.xlsx', content_type: 'application/octet-stream', size: 20_000 },
    ])
    expect(picked.map(a => a.id)).toEqual(['1', '3', '4', '7'])
  })
})

describe('faktury z maila – podpis webhooka', () => {
  const key = crypto.randomBytes(24)
  const secret = 'whsec_' + key.toString('base64')
  const body = '{"type":"email.received"}'
  const now = 1_780_000_000_000
  const ts = String(Math.floor(now / 1000))
  const sig = (b: string, t = ts) => 'v1,' + crypto.createHmac('sha256', key).update(`msg_1.${t}.${b}`).digest('base64')

  it('przyjmuje poprawny podpis (także jeden z kilku)', () => {
    expect(verifySvixSignature(body, { id: 'msg_1', timestamp: ts, signature: sig(body) }, secret, now)).toBe(true)
    expect(
      verifySvixSignature(body, { id: 'msg_1', timestamp: ts, signature: `v1,AAAA ${sig(body)}` }, secret, now),
    ).toBe(true)
  })
  it('odrzuca zmienioną treść, stary znacznik czasu i brak nagłówków', () => {
    expect(verifySvixSignature(body + ' ', { id: 'msg_1', timestamp: ts, signature: sig(body) }, secret, now)).toBe(
      false,
    )
    const old = String(Math.floor(now / 1000) - 600)
    expect(verifySvixSignature(body, { id: 'msg_1', timestamp: old, signature: sig(body, old) }, secret, now)).toBe(
      false,
    )
    expect(verifySvixSignature(body, { id: null, timestamp: ts, signature: sig(body) }, secret, now)).toBe(false)
  })
})

describe('faktury z maila – odpowiedź nadawcy', () => {
  it('temat z „Re:” bez podwajania', () => {
    expect(replySubject('Faktura 12/2026')).toBe('Re: Faktura 12/2026')
    expect(replySubject('RE: Faktura')).toBe('RE: Faktura')
    expect(replySubject('')).toBe('Re: faktura')
  })
  it('nagłówek From bez znaków psujących nagłówek', () => {
    expect(fromHeader('KUPCY "Sp. z o.o."\r\nBcc: x@y.pl', 'abc@' + D)).toBe(
      '"KUPCY Sp. z o.o. Bcc: x@y.pl" <abc@' + D + '>',
    )
    expect(fromHeader('', 'abc@' + D)).toBe('abc@' + D)
  })
})

import { isSenderBlocked, normalizeBlockedSender } from '@/lib/email/inbound-core'

describe('zablokowani nadawcy', () => {
  it('normalizuje adres i domenę', () => {
    expect(normalizeBlockedSender('Jan <Jan@BAT.pl>')).toEqual({ sender: 'jan@bat.pl' })
    expect(normalizeBlockedSender('bat.pl')).toEqual({ sender: '@bat.pl' })
    expect(normalizeBlockedSender('@bat.pl')).toEqual({ sender: '@bat.pl' })
    expect('error' in normalizeBlockedSender('bat')).toBe(true)
  })
  it('blokuje adres, domenę i subdomenę, ale nie podobne domeny', () => {
    expect(isSenderBlocked('jan@bat.pl', ['jan@bat.pl'])).toBe(true)
    expect(isSenderBlocked('ola@bat.pl', ['jan@bat.pl'])).toBe(false)
    expect(isSenderBlocked('"BAT" <faktury@mail.bat.pl>', ['@bat.pl'])).toBe(true)
    expect(isSenderBlocked('x@combat.pl', ['@bat.pl'])).toBe(false)
  })
})
