import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

const fixture = (name: string) => new Uint8Array(readFileSync(path.join(__dirname, 'fixtures', name)))

describe('cały e-mail jako zapytanie ofertowe', async () => {
  const { expandEmailFile, MSG_MIME } = await import('@/lib/invoicing/inquiry-email')
  const { inquiryMime, xlsxText } = await import('@/lib/invoicing/offer-ai')

  it('rozpoznaje .msg po rozszerzeniu', () => {
    expect(inquiryMime('', 'FW_ Budowa Centrum.msg')).toBe(MSG_MIME)
    expect(inquiryMime('application/octet-stream', 'x.MSG')).toBe(MSG_MIME)
  })

  it('czyta treść i załączniki z Outlooka (.msg), pomija nieobsługiwane', async () => {
    const e = await expandEmailFile(
      { bytes: fixture('zapytanie-outlook.msg'), mime: MSG_MIME, name: 'FW_ Budowa.msg' },
      inquiryMime,
    )
    expect(e.text).toContain('Temat: FW: Budowa Centrum - zapytanie')
    expect(e.text).toContain('proszę o wycenę posadzki z gresu')
    expect(e.attachments.map(a => a.name)).toEqual(['Przedmiar gresy.xlsx'])
    expect(xlsxText(e.attachments[0].bytes)).toBe('Gres 60x60 posadzka\tm2\t350')
    expect(e.skipped).toEqual(['archiwum.zip'])
  })

  it('rozpakowuje .eml z przekazanym e-mailem w środku, bez logo ze stopki', async () => {
    const e = await expandEmailFile(
      { bytes: fixture('zapytanie-fw.eml'), mime: 'message/rfc822', name: 'fw.eml' },
      inquiryMime,
    )
    expect(e.text).toContain('Przesyłam dalej.')
    expect(e.text).toContain('Proszę o wycenę malowania 120 m2.')
    expect(e.text).toContain('Anna Kowalska')
    expect(e.attachments.map(a => a.name)).toEqual(['p.xlsx'])
  })
})
