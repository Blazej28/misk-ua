import { describe, expect, it } from 'vitest'
import {
  attachmentRisk,
  blockMatches,
  FLOOD_LIMIT,
  ourRecipients,
  parseMailAuth,
  PROBE_LIMIT,
  probeBlockTarget,
  quarantineReasons,
  scanFileBytes,
  zipEntries,
  type MailAuth,
} from '@/lib/email/inbound-guard-core'

const PASS: MailAuth = { spf: 'pass', dkim: 'pass', dmarc: 'pass', known: true }
const NONE: MailAuth = { spf: 'none', dkim: 'none', dmarc: 'none', known: true }
const bytes = (s: string) => new Uint8Array(Buffer.from(s, 'latin1'))

/** Minimalny ZIP: nagłówek lokalny + katalog centralny z podanymi nazwami (bez treści). */
function fakeZip(names: string[], encrypted = false): Uint8Array {
  const parts: Buffer[] = [Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0])]
  for (const n of names) {
    const h = Buffer.alloc(46)
    h.writeUInt32LE(0x02014b50, 0)
    h.writeUInt16LE(encrypted ? 1 : 0, 8)
    h.writeUInt16LE(Buffer.byteLength(n), 28)
    parts.push(h, Buffer.from(n, 'latin1'))
  }
  return new Uint8Array(Buffer.concat(parts))
}

describe('ochrona poczty – załączniki po nazwie', () => {
  it('programy, skrypty, makra i podwójne rozszerzenia są niebezpieczne', () => {
    for (const f of [
      'faktura.exe',
      'Faktura.PDF.exe',
      'skan.js',
      'umowa.docm',
      'rachunek.xlsm',
      'a.lnk',
      'x.iso',
      'x.html',
    ])
      expect(attachmentRisk({ filename: f })?.level, f).toBe('danger')
    expect(attachmentRisk({ filename: 'faktura.exe.pdf' })?.level).toBe('danger')
    expect(attachmentRisk({ filename: 'faktura‮fdp.exe' })?.level).toBe('danger')
    expect(attachmentRisk({ filename: 'plik', content_type: 'application/x-msdownload' })?.level).toBe('danger')
  })
  it('archiwa to osobna kategoria, zwykłe dokumenty są bezpieczne', () => {
    expect(attachmentRisk({ filename: 'allegro.zip' })?.level).toBe('archive')
    expect(attachmentRisk({ filename: 'x.rar' })?.level).toBe('archive')
    for (const f of ['FV 12.2026.pdf', 'zdjecie.jpg', 'zestawienie.xlsx', 'umowa.docx', 'jpk.xml', 'dane.csv'])
      expect(attachmentRisk({ filename: f }), f).toBeNull()
  })
})

describe('ochrona poczty – weryfikacja nadawcy', () => {
  it('czyta SPF / DKIM / DMARC z Authentication-Results', () => {
    const a = parseMailAuth({
      'Authentication-Results':
        'amazonses.com; spf=pass smtp.mailfrom=x.pl; dkim=fail; dkim=pass header.i=@x.pl; dmarc=pass',
    })
    expect(a).toEqual({ spf: 'pass', dkim: 'fail', dmarc: 'pass', known: true })
    expect(parseMailAuth({ 'authentication-results': ['spf=fail', 'dmarc=fail'] }).dmarc).toBe('fail')
    expect(parseMailAuth(null).known).toBe(false)
    // podrobiony nagłówek dopisany przez nadawcę nie przykrywa wyniku serwera
    expect(
      parseMailAuth({ 'Authentication-Results': ['mx.resend; dmarc=fail header.from=bank.pl', 'x; dmarc=pass'] }).dmarc,
    ).toBe('fail')
    // DMARC pass dla innej domeny niż w From – nie liczy się
    expect(parseMailAuth({ 'Authentication-Results': 'mx; dmarc=pass header.from=evil.pl' }, 'jan@bank.pl').dmarc).toBe(
      'none',
    )
    expect(
      parseMailAuth({ 'Authentication-Results': 'mx; dmarc=pass header.from=bank.pl' }, 'jan@mail.bank.pl').dmarc,
    ).toBe('pass')
    expect(parseMailAuth({ subject: 'x' }).known).toBe(false)
  })
})

describe('ochrona poczty – kwarantanna', () => {
  const base = { fromEmail: 'jan@firma.pl', attachments: [{ filename: 'fv.pdf' }], auth: PASS, recentFromSender: 1 }
  it('zwykła faktura od potwierdzonego nadawcy przechodzi', () => {
    expect(quarantineReasons(base)).toEqual([])
    // brak nagłówka weryfikacji nie blokuje
    expect(quarantineReasons({ ...base, auth: { ...NONE, known: false } })).toEqual([])
  })
  it('niebezpieczny załącznik, podszycie, ZIP od niepotwierdzonego, zalew', () => {
    expect(quarantineReasons({ ...base, attachments: [{ filename: 'fv.pdf.exe' }] })).toHaveLength(1)
    expect(quarantineReasons({ ...base, auth: { ...PASS, dmarc: 'fail' } })[0]).toMatch(/podszywa/)
    expect(
      quarantineReasons({ ...base, auth: { spf: 'fail', dkim: 'none', dmarc: 'none', known: true } }),
    ).toHaveLength(1)
    expect(quarantineReasons({ ...base, attachments: [{ filename: 'a.zip' }], auth: NONE })[0]).toMatch(/Archiwum/)
    expect(quarantineReasons({ ...base, attachments: [{ filename: 'a.zip' }] })).toEqual([])
    expect(quarantineReasons({ ...base, recentFromSender: FLOOD_LIMIT })[0]).toMatch(/Zalew/)
    expect(quarantineReasons({ ...base, fromEmail: 'admin@misk.work', auth: NONE })[0]).toMatch(/od MiSK/)
  })
})

describe('ochrona poczty – zgadywanie adresów', () => {
  it('blokuje adres po PROBE_LIMIT różnych adresach, domenę firmową po wielu, gmail.com nigdy w całości', () => {
    expect(
      probeBlockTarget({ fromEmail: 'x@spam.pl', distinctFromSender: PROBE_LIMIT - 1, distinctFromDomain: 9 }),
    ).toBeNull()
    expect(probeBlockTarget({ fromEmail: 'x@spam.pl', distinctFromSender: PROBE_LIMIT, distinctFromDomain: 10 })).toBe(
      'x@spam.pl',
    )
    expect(probeBlockTarget({ fromEmail: 'x@spam.pl', distinctFromSender: 1, distinctFromDomain: 40 })).toBe('@spam.pl')
    expect(probeBlockTarget({ fromEmail: 'x@gmail.com', distinctFromSender: 1, distinctFromDomain: 400 })).toBeNull()
  })
  it('blokada domeny obejmuje subdomeny', () => {
    expect(blockMatches('A <a@mail.spam.pl>', '@spam.pl')).toBe(true)
    expect(blockMatches('a@nospam.pl', '@spam.pl')).toBe(false)
    expect(blockMatches('a@spam.pl', 'a@spam.pl')).toBe(true)
  })
  it('wybiera tylko adresy w naszych domenach', () => {
    expect(ourRecipients(['Kupcy <KUPCY@pl.misk.work>', 'x@gmail.com', 5], ['pl.misk.work'])).toEqual([
      'kupcy@pl.misk.work',
    ])
  })
})

describe('ochrona poczty – skaner zawartości', () => {
  it('łapie program udający dokument', () => {
    expect(scanFileBytes('faktura.pdf', bytes('MZ\x90\x00 program'))).toMatch(/program Windows/)
  })
  it('łapie PDF ze skryptem i /Launch, przepuszcza zwykły PDF (także z osadzonym XML Factur-X)', () => {
    expect(scanFileBytes('a.pdf', bytes('%PDF-1.7\n1 0 obj << /S /JavaScript /JS (app.alert(1)) >>'))).toMatch(/skrypt/)
    expect(scanFileBytes('a.pdf', bytes('%PDF-1.7\n1 0 obj << /OpenAction 5 0 R /JS 6 0 R >>'))).toMatch(/skrypt/)
    expect(scanFileBytes('a.pdf', bytes('%PDF-1.4\n<< /S /Launch /F (cmd.exe) >>'))).toMatch(/Launch/)
    expect(
      scanFileBytes(
        'a.pdf',
        bytes('%PDF-1.7\n<< /Type /EmbeddedFile /Subtype /text#2Fxml >> /OpenAction [3 0 R /Fit]'),
      ),
    ).toBeNull()
  })
  it('łapie Office z makrami (stary i nowy format)', () => {
    const ole = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.from('_VBA_PROJECT', 'utf16le')])
    expect(scanFileBytes('a.xls', new Uint8Array(ole))).toMatch(/makrami/)
    expect(scanFileBytes('a.xls', new Uint8Array(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3])))).toBeNull()
    expect(scanFileBytes('a.xlsx', fakeZip(['[Content_Types].xml', 'xl/vbaProject.bin']))).toMatch(/makrami/)
    expect(scanFileBytes('a.xlsx', fakeZip(['[Content_Types].xml', 'xl/workbook.xml']))).toBeNull()
  })
  it('ZIP: program w środku i hasło – zatrzymane; CSV/XML – przechodzi', () => {
    expect(zipEntries(fakeZip(['a.csv', 'b/c.xml'])).names).toEqual(['a.csv', 'b/c.xml'])
    expect(scanFileBytes('dane.zip', fakeZip(['zamowienia.csv', 'faktura.pdf.exe']))).toMatch(/niebezpieczny plik/)
    expect(scanFileBytes('dane.zip', fakeZip(['zamowienia.csv'], true))).toMatch(/hasłem/)
    expect(scanFileBytes('dane.zip', fakeZip(['zamowienia.csv', 'oferty.json']))).toBeNull()
    expect(scanFileBytes('x.rar', bytes('Rar!\x1a\x07\x00'))).toMatch(/RAR/)
  })
})
