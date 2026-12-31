import { describe, expect, it } from 'vitest'
import { senderName, spamReasons } from '@/lib/email/spam-core'
import type { MailAuth } from '@/lib/email/inbound-guard-core'

const PASS: MailAuth = { spf: 'pass', dkim: 'pass', dmarc: 'pass', known: true }
const UNKNOWN: MailAuth = { spf: 'unknown', dkim: 'unknown', dmarc: 'unknown', known: false }
const check = (from: string, subject: string, body: string, auth = PASS) => spamReasons({ from, subject, body, auth })

// Prawdziwe oszustwa z 18 i 21.12.2026 (skrócone)
const META_1 = `Meta \nBusiness Integrity &amp; Policy Enforcement \n
Recipient: Firma Testowa Page Administrator
This message is to inform you of the outcome of a recent compliance review conducted on your Page. During this review, certain content was identified as non-compliant with Meta policies.
Violations confirmed
3 trademark-related violations
You may submit an appeal if you believe this determination was made in error.
Recommended response timeframe: within 24–48 hours.
Submit Appeal
Failure to take action may result in enforcement measures, including restrictions to Page visibility.
© 2026 Meta Platforms, Inc.1601 Willow Road, Menlo Park, CA 94025`
const META_2 = `Meta\nNotice of Copyright and Intellectual Property Violation\n
Dear Firma Testowa,
Confirmed copyright infringement or other policy violations may result in content removal.
Critical Reminder:You have 24 hours to submit an appeal. After this period we will make the final decision to permanently suspend the Firma Testowa page and deactivate the ad account`

describe('filtr spamu – zatrzymuje oszustwa', () => {
  it('podszywanie się pod Meta z obcych domen, nawet z poprawnym SPF/DKIM/DMARC', () => {
    const r = check('a@uczelnia.edu.in', 'Final Warning from Facebook: Immediate Action Required', META_1)
    expect(r[0]).toContain('Meta / Facebook')
    expect(r[0]).toContain('uczelnia.edu.in')
    expect(check('b@uczelnia.edu.ng', 'Follow Up on Your Page Content Documentation', META_2, UNKNOWN)).not.toEqual([])
  })
  it('polskie oszustwa: bank, kurier, urząd w nazwie nadawcy', () => {
    expect(
      check('mBank <info@bezpieczne-logowanie.xyz>', 'Ważne', 'Twoje konto zostanie zablokowane. Potwierdź dane.'),
    ).not.toEqual([])
    expect(check('InPost <x@paczki24.top>', 'Paczka', 'Paczka wstrzymana, wymagana dopłata 1,99 zł.')).not.toEqual([])
    expect(
      check('Urząd Skarbowy <us@podatki-zwrot.com>', 'Zwrot', 'Zweryfikuj dane karty w ciągu 24 godzin.'),
    ).not.toEqual([])
  })
  it('oszustwa bez marki: dwa zwroty z jednej grupy', () => {
    expect(check('x@y.com', 'Hello', 'I recorded you with your webcam. Send 900 USD in bitcoin.')).not.toEqual([])
    expect(check('x@y.com', 'Notice', 'Your mailbox is full. Your password will expire today.')).not.toEqual([])
  })
})

describe('filtr spamu – przepuszcza zwykłe maile', () => {
  it('prawdziwy nadawca marki, także z subdomeny', () => {
    expect(check('Facebook <security@facebookmail.com>', 'Final Warning from Facebook', META_1)).toEqual([])
    expect(check('Google <no-reply@accounts.google.com>', 'Alert', 'Verify your account within 24 hours')).toEqual([])
  })
  it('podobna domena to nie domena marki', () => {
    expect(check('Meta <x@notfacebook.com>', 'Final Warning from Facebook', META_1)).not.toEqual([])
  })
  it('sama nazwa marki nie wystarcza', () => {
    expect(
      check('Agencja <biuro@agencja.pl>', 'Faktura za reklamy Facebook 12/2026', 'W załączniku faktura za Meta Ads.'),
    ).toEqual([])
    expect(
      check('Sklep <s@sklep.pl>', 'Twoja przesyłka InPost', 'Paczka czeka w paczkomacie. Odbierz w ciągu 48 godzin.'),
    ).toEqual([])
    expect(check('Jan <jan@x.pl>', 'Meta projektu', 'Meta jest blisko, konto projektu zamykamy w piątek.')).toEqual([])
  })
  it('wezwanie do zapłaty i zwykłe ponaglenie', () => {
    expect(
      check(
        'Leasing <windykacja@leasing.pl>',
        'Ostateczne wezwanie do zapłaty',
        'Prosimy o wpłatę w ciągu 7 dni. Przelew na konto w mBank. Brak wpłaty: dostęp do usługi zostanie zablokowany.',
      ),
    ).toEqual([])
  })
  it('klient przesyła dalej podejrzany mail z pytaniem do księgowej', () => {
    const fwd = `Co to jest?\n\n---------- Forwarded message ---------\nFrom: Meta <x@y.edu>\n${META_1}`
    expect(check('Klient <klient@op.pl>', 'Fwd: Final Warning from Facebook: Immediate Action Required', fwd)).toEqual(
      [],
    )
  })
  it('pusty mail', () => {
    expect(spamReasons({ from: '', subject: '', body: null, auth: UNKNOWN })).toEqual([])
  })
})

it('senderName: nazwa z nagłówka From', () => {
  expect(senderName('"mBank" <a@b.pl>')).toBe('mBank')
  expect(senderName('a@b.pl')).toBe('')
})
