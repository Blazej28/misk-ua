/** Lista mailingowa: import, źródło adresu, odczyt odpowiedzi, blokada drugiej wysyłki, tempo. */
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TEMPLATES,
  OFFER_FOOTER,
  addressKind,
  bouncedEmails,
  classifyReply,
  fillSender,
  queueBlock,
  renderTemplate,
  replyTop,
  rowsFromTable,
  rowsFromText,
  sendQuota,
  sourcePhrase,
  templateProblem,
} from '@/lib/mailing/core'

const reply = (text: string, subject = 'Re: Pytanie o zgodę na kontakt', from = 'biuro@firma.pl') =>
  classifyReply({ from, subject, text })

describe('import', () => {
  it('rozpoznaje kolumny po nagłówkach i pomija powtórki', () => {
    const { rows, skipped, duplicates } = rowsFromTable([
      [
        'Nr',
        'Agencja',
        'Miasto',
        'E-mail',
        'Status',
        'Strona / źródło kontaktu',
        'Uwagi',
        'Zgoda na oferty e-mailem',
        'Skąd i kiedy zgoda',
      ],
      [1, 'Agencja A', 'Gdynia', 'Biuro@A.pl', 'Do wysłania', 'lista PUP Gdynia', null, 'Brak', null],
      [2, 'Agencja B', '-', 'b@b.pl', '', 'b.pl', 'HoReCa', 'Tak', 'targi 10.12.2026'],
      [3, 'Agencja C', '', 'c@c.pl', '', 'c.pl', '', 'Sprzeciw', ''],
      [4, 'Powtórka', '', 'biuro@a.pl', '', '', '', '', ''],
      [5, 'Bez adresu', '', 'brak', '', '', '', '', ''],
    ])
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatchObject({
      email: 'biuro@a.pl',
      name: 'Agencja A',
      city: 'Gdynia',
      source: 'lista PUP Gdynia',
      consent: null,
    })
    expect(rows[1]).toMatchObject({
      city: null,
      source: 'b.pl',
      consent: 'yes',
      consentText: 'targi 10.12.2026',
      note: 'HoReCa',
    })
    expect(rows[2].consent).toBe('no')
    expect([skipped, duplicates]).toEqual([1, 1])
  })
  it('działa bez nagłówków i z wklejonym tekstem', () => {
    expect(
      rowsFromTable([
        ['Firma X', 'x@x.pl'],
        ['y@y.pl', 'Firma Y'],
      ]).rows.map(r => r.email),
    ).toEqual(['x@x.pl', 'y@y.pl'])
    expect(rowsFromText('a@a.pl; Jan <b@b.pl>\nA@a.pl', 'a.pl').map(r => r.email)).toEqual(['a@a.pl', 'b@b.pl'])
  })
  it('źródło adresu czyta się w zdaniu', () => {
    expect(sourcePhrase('https://adecco.com/pl-pl/')).toBe('ze strony adecco.com/pl-pl')
    expect(sourcePhrase('lista PUP Gdynia')).toBe('z listy PUP Gdynia')
    expect(sourcePhrase('z targów pracy')).toBe('z targów pracy')
    expect(sourcePhrase(null)).toBe('')
  })
  it('rodzaj adresu', () => {
    expect(addressKind('biuro.gdansk@x.pl')).toBe('general')
    expect(addressKind('rekrutacja@x.pl')).toBe('candidates')
    expect(addressKind('marcin.ciupka@x.pl')).toBe('personal')
    expect(addressKind('tychy.niepodleglosci@x.pl', 'Tychy')).toBe('general')
  })
})

describe('szablony', () => {
  const [ask, offer] = DEFAULT_TEMPLATES
  const contact = { email: 'biuro@a.pl', name: 'Agencja A', city: null, source: 'a.pl' }
  it('pytanie o zgodę ma źródło i nie ma pustych pól', () => {
    expect(templateProblem(ask)).toBeNull()
    const r = renderTemplate(ask, contact, { name: 'Jan Nowak', company: 'Moja Firma' })
    expect(r.text).toContain('Adres mam ze strony a.pl.')
    expect(r.text).not.toMatch(/\{\{|undefined/)
    expect(renderTemplate(ask, contact, { name: 'J', company: 'X sp. z o.o.' }).text).not.toContain('..')
  })
  it('nadawca i nasza firma to zwykły tekst, a pola z listy zostają', () => {
    const t = fillSender(ask, { name: 'Jan $& Nowak', company: 'X sp. z o.o.' })
    expect(t.body).toContain('nazywam się Jan $& Nowak i reprezentuję firmę X sp. z o.o.\n')
    expect(t.body).toContain('{{zrodlo}}')
    expect(t.body).not.toMatch(/nadawca|nasza_firma/)
    expect(templateProblem(t)).toBeNull()
  })
  it('pytanie o zgodę nie może być reklamą', () => {
    for (const x of ['https://a.pl', 'rabat dla Państwa', '65% taniej', 'tylko 99 zł'])
      expect(templateProblem({ ...ask, body: `${ask.body}\n${x}` })).toMatch(/nie może zawierać/)
    expect(templateProblem({ ...ask, body: 'Czy mogę napisać?' })).toMatch(/zrodlo/)
  })
  it('nieuzupełniona oferta nie wyjdzie, a gotowa zawsze mówi, jak się wypisać', () => {
    expect(templateProblem(offer)).toMatch(/nawiasach/)
    const t = { ...offer, body: 'Oferta: https://a.pl, rabat 65%' }
    expect(templateProblem(t)).toBeNull()
    expect(renderTemplate(t, contact, { name: 'J', company: 'M' }).text).toContain(OFFER_FOOTER)
  })
})

describe('odpowiedzi', () => {
  it.each([
    'TAK',
    'Tak.',
    'Dzień dobry,\n\ntak, proszę o ofertę.\n\nPozdrawiam\nAnna',
    'Wyrażamy zgodę',
    'Proszę o przesłanie oferty',
    'Zgadzamy się',
    'Prosimy o przesłanie oferty',
  ])('zgoda: %s', t => expect(reply(t)).toBe('yes'))
  it.each([
    'NIE',
    'Nie, dziękujemy',
    'Dzień dobry, nie jesteśmy zainteresowani.',
    'Proszę usunąć nasz adres',
    'Nie wyrażam zgody',
    'Proszę o usunięcie adresu z bazy',
    'Prosimy o usunięcie nas z listy',
    'Dzień dobry, proszę wykreślić mój adres.',
    'Prosimy więcej nie pisać',
    'Please remove us from your list',
  ])('odmowa: %s', t => expect(reply(t)).toBe('no'))
  it.each([
    'Tak, ale proszę zadzwonić',
    'A co to za firma?',
    'Tak? A skąd mają Państwo adres?',
    'Proszę pisać na adres inny@firma.pl',
    'Przekazuję do działu handlowego',
    '',
  ])('do przeczytania: %s', t => expect(reply(t)).toBe('other'))
  it('cytat naszego maila („proszę odpisać TAK”) nie jest zgodą', () => {
    const quote = '\n\nW dniu 30.12.2026 o 15:00 Jan Nowak napisał:\n> Jeśli tak, proszę odpisać TAK.'
    expect(replyTop(`Dziękuję za wiadomość.${quote}`)).toBe('Dziękuję za wiadomość.')
    expect(reply(`Dziękuję za wiadomość.${quote}`)).toBe('other')
    expect(reply(`NIE${quote}`)).toBe('no')
    expect(reply(`Tak${quote}`)).toBe('yes')
  })
  it('autoresponder i zwrot to nie odpowiedź firmy', () => {
    expect(reply('Tak, jestem na urlopie', 'Automatyczna odpowiedź: Pytanie')).toBe('auto')
    expect(reply('550 5.1.1 user unknown', 'Undelivered', 'MAILER-DAEMON@x.pl')).toBe('bounce')
    const known = new Set(['a@a.pl', 'b@b.pl'])
    expect(bouncedEmails('Final-Recipient: a@a.pl, 5.1.1', known)).toEqual(['a@a.pl'])
    expect(bouncedEmails('Delivery delayed: a@a.pl, will be retried', known)).toEqual([])
  })
})

describe('blokada drugiej wysyłki', () => {
  const c = { status: 'new' as const, source: 'a.pl', consentAt: null }
  it('historia blokuje, odmowa blokuje na zawsze', () => {
    expect(queueBlock(c, false)).toBeNull()
    expect(queueBlock(c, true)?.level).toBe('risk')
    expect(queueBlock({ ...c, status: 'asked' }, true)?.level).toBe('risk')
    expect(queueBlock({ ...c, status: 'refused' }, true)?.level).toBe('never')
    expect(queueBlock({ ...c, status: 'bounced' }, true)?.level).toBe('never')
    expect(queueBlock({ ...c, source: null }, false)?.level).toBe('never')
  })
})

describe('tempo', () => {
  const at = (s: string) => new Date(s)
  it('dni robocze 9–16 czasu polskiego, w limicie', () => {
    expect(sendQuota(at('2026-12-30T10:00:00Z'), 20, 0)).toBe(1)
    expect(sendQuota(at('2026-12-30T10:00:00Z'), 50, 0)).toBe(2)
    expect(sendQuota(at('2026-12-30T10:00:00Z'), 20, 20)).toBe(0)
    expect(sendQuota(at('2026-12-30T06:30:00Z'), 20, 0)).toBe(0)
    expect(sendQuota(at('2026-12-30T14:00:00Z'), 20, 0)).toBe(0)
    expect(sendQuota(at('2027-01-01T10:00:00Z'), 20, 0)).toBe(1) // w stanie wojennym święta są dniami roboczymi
    expect(sendQuota(at('2027-01-02T10:00:00Z'), 20, 0)).toBe(0) // sobota
  })
})
