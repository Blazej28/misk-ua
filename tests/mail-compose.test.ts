import { describe, expect, it } from 'vitest'
import { buildMailBodies, htmlToPlain, prefixedSubject } from '@/lib/mail/compose'
import { inlineCidImages, parseRawMail, parseRecipientList } from '@/lib/mail/parse'

describe('Poczta – pomocnicze', () => {
  it('rozpoznaje listę adresatów i błędny adres', () => {
    expect(parseRecipientList('Jan Kowalski <jan@firma.pl>, ola@x.pl').list).toEqual([
      { name: 'Jan Kowalski', address: 'jan@firma.pl' },
      { name: null, address: 'ola@x.pl' },
    ])
    expect(parseRecipientList('jan@firma.pl; zly-adres').bad).toBe('zly-adres')
    expect(parseRecipientList('').list).toEqual([])
  })

  it('nie dokłada kolejnych prefiksów tematu', () => {
    expect(prefixedSubject('Re: Odp: Faktura 12/2026', 'Odp:')).toBe('Odp: Faktura 12/2026')
    expect(prefixedSubject('FW: oferta', 'PD:')).toBe('PD: oferta')
    expect(prefixedSubject('', 'Odp:')).toBe('Odp:')
  })

  it('buduje HTML z cytatem i ucieka znaki', () => {
    const b = buildMailBodies('Dzień dobry <b>\n\nPozdrawiam', 'Linia 1\nLinia 2')
    expect(b.html).toContain('Dzień dobry &lt;b&gt;')
    expect(b.html).toContain('<blockquote')
    expect(b.text).toContain('> Linia 2')
  })

  it('HTML → tekst do cytatu', () => {
    expect(htmlToPlain('<p>A&amp;B</p><script>x()</script><br>C')).toBe('A&B\n\nC')
  })

  it('obrazy cid: zamienia na data:', () => {
    const html = '<img src="cid:logo@x">'
    const out = inlineCidImages(html, [
      { contentId: 'logo@x', contentType: 'image/png', content: new Uint8Array([1, 2, 3]) },
    ])
    expect(out).toBe('<img src="data:image/png;base64,AQID">')
  })

  it('czyta surową wiadomość z załącznikiem', async () => {
    const raw = [
      'From: "Anna" <anna@firma.pl>',
      'To: jan@firma.pl',
      'Subject: Faktura',
      'Message-ID: <abc@firma.pl>',
      'MIME-Version: 1.0',
      'Content-Type: multipart/mixed; boundary="b1"',
      '',
      '--b1',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'W załączeniu faktura.',
      '--b1',
      'Content-Type: application/pdf; name="fv.pdf"',
      'Content-Disposition: attachment; filename="fv.pdf"',
      'Content-Transfer-Encoding: base64',
      '',
      'JVBERi0xLjQ=',
      '--b1--',
      '',
    ].join('\r\n')
    const p = await parseRawMail(new TextEncoder().encode(raw))
    expect(p.from).toEqual({ name: 'Anna', address: 'anna@firma.pl' })
    expect(p.messageId).toBe('<abc@firma.pl>')
    expect(p.attachments).toHaveLength(1)
    expect(p.attachments[0].filename).toBe('fv.pdf')
    expect(p.attachments[0].inline).toBe(false)
  })

  it('dokleja stopkę przed cytatem (HTML wizytówki i tekst)', () => {
    const b = buildMailBodies('Dzień dobry', 'stary mail', {
      html: '<table><tr><td>Jan Kowalski</td></tr></table>',
      text: '--\nJan Kowalski',
    })
    expect(b.html.indexOf('Jan Kowalski')).toBeGreaterThan(b.html.indexOf('Dzień dobry'))
    expect(b.html.indexOf('Jan Kowalski')).toBeLessThan(b.html.indexOf('<blockquote'))
    expect(b.text).toBe('Dzień dobry\n\n--\nJan Kowalski\n\n> stary mail')
    const bare = buildMailBodies('Hej', '', { html: '', text: '-- \nPozdrawiam' })
    expect(bare.html).toContain('Pozdrawiam')
    expect(buildMailBodies('Hej', '').text).toBe('Hej')
  })
})

describe('cleanQuote', () => {
  it('usuwa śmieci Outlooka z cytatu', async () => {
    const { cleanQuote } = await import('@/lib/mail/compose')
    const t =
      'Z poważaniem\r\nE: m.c@proneko.pl<mailto:m.c@proneko.pl>  \r\nW: www.proneko.pl<http://www.proneko.pl/>\r\n[cid:image001.jpg@01DD83CF.D28A70A0]\r\n\r\n\r\n\r\nLink: <https://a.pl/x>'
    expect(cleanQuote(t)).toBe('Z poważaniem\nE: m.c@proneko.pl\nW: www.proneko.pl\n\nLink: https://a.pl/x')
  })
})
