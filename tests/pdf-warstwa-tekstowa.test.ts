import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { drawTextLayer } from '@/lib/invoicing/pdf-text-layer'
import { readPdfText } from '@/lib/pdf/text'

const FONT = readFileSync(join(process.cwd(), 'lib/hr/contracts/fonts/LiberationSans-Regular.ttf'))

describe('PDF faktury: tekst do zaznaczenia i skopiowania', () => {
  it('numer rachunku, NIP, kwota i polskie litery są w pliku, w miejscu z podglądu', async () => {
    const pdf = await PDFDocument.create()
    pdf.registerFontkit(fontkit)
    const font = await pdf.embedFont(FONT, { subset: true })
    const page = pdf.addPage([595.28, 841.89])
    await drawTextLayer(
      page,
      font,
      [
        { text: 'Zażółć gęślą jaźń sp. z o.o.', x: 0.1, y: 0.1, w: 0.3, h: 0.015 },
        { text: '61 1090 1014 0000 0712 1981 2874', x: 0.1, y: 0.5, w: 0.4, h: 0.015 },
        { text: 'NIP 1234563218', x: 0.6, y: 0.1, w: 0.2, h: 0.015 },
        { text: '1 230,00 zł', x: 0.6, y: 0.5, w: 0.15, h: 0.015 },
        { text: 'Рахунок', x: 0.6, y: 0.6, w: 0.15, h: 0.015 },
      ],
      { x: 0, top: 841.89, width: 595.28, height: 841.89 },
    )
    const { pages } = await readPdfText(await pdf.save())
    const text = pages[0].map(i => i.s).join('|')
    for (const s of [
      'Zażółć gęślą jaźń sp. z o.o.',
      '61 1090 1014 0000 0712 1981 2874',
      'NIP 1234563218',
      '1 230,00 zł',
      'Рахунок',
    ])
      expect(text).toContain(s)
    const iban = pages[0].find(i => i.s.startsWith('61'))!
    expect(iban.x).toBe(60) // 0,1 szerokości strony, zaokrąglone przy odczycie
    expect(iban.y).toBeGreaterThan(405)
    expect(iban.y).toBeLessThan(421)
  })
})
