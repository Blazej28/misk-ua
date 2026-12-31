import { readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'
import { PDFDocument, degrees } from 'pdf-lib'
import { parsePlacements, placementMatrix, pngSize, stampPdf, viewToPdf } from '@/lib/stamps/pdf'
import { stampedName } from '@/lib/stamps/server'

// 2×1 px PNG (czerwony + przezroczysty)
const PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwH4QZGBgAJ/kE/E3QoQ4AAAAASUVORK5CYII=',
    'base64',
  ),
)
const ID = '11111111-1111-4111-8111-111111111111'
const box = { x: 0, y: 0, width: 600, height: 800 }

describe('pieczątki – położenie na stronie', () => {
  it('bez obrotu: lewy górny róg widoku to lewy górny róg strony', () => {
    expect(viewToPdf(0, 0, box, 0)).toEqual([0, 800])
    expect(viewToPdf(1, 1, box, 0)).toEqual([600, 0])
  })
  it('obrót 90/180/270: rogi widoku trafiają w rogi strony', () => {
    expect(viewToPdf(0, 0, box, 90)).toEqual([0, 0])
    expect(viewToPdf(1, 0, box, 90)).toEqual([0, 800])
    expect(viewToPdf(0, 0, box, 180)).toEqual([600, 0])
    expect(viewToPdf(0, 0, box, 270)).toEqual([600, 800])
  })
  it('macierz bez obrotu = przesunięcie i skala', () => {
    const m = placementMatrix({ x: 0.5, y: 0.75, w: 0.25, h: 0.1 }, box, 0)
    expect(m.map(v => Math.round(v * 100) / 100)).toEqual([150, 0, 0, 80, 300, 120])
  })
  it('odrzuca położenie poza stroną i obce identyfikatory', () => {
    expect(parsePlacements([{ stampId: ID, page: 0, x: 0.9, y: 0.1, w: 0.2, h: 0.1 }])).toBeNull()
    expect(parsePlacements([{ stampId: 'x', page: 0, x: 0.1, y: 0.1, w: 0.2, h: 0.1 }])).toBeNull()
    expect(parsePlacements([])).toBeNull()
    expect(parsePlacements([{ stampId: ID, page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.1 }])).toHaveLength(1)
  })
  it('wymiary PNG z nagłówka', () => {
    expect(pngSize(PNG)).toEqual({ width: 2, height: 1 })
    expect(pngSize(new Uint8Array([1, 2, 3]))).toBeNull()
  })
  it('wstawia obraz na wybraną stronę (także obróconą), oryginał bez zmian', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([600, 800])
    doc.addPage([600, 800]).setRotation(degrees(90))
    const src = await doc.save()
    const out = await stampPdf(
      src,
      [
        { stampId: ID, page: 0, x: 0.6, y: 0.8, w: 0.3, h: 0.1 },
        { stampId: ID, page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.1 },
      ],
      new Map([[ID, PNG]]),
    )
    const again = await PDFDocument.load(out)
    expect(again.getPageCount()).toBe(2)
    expect(out.length).toBeGreaterThan(src.length)
  })
  it('PDF zabezpieczony bez hasła do otwarcia (np. z wFirmy) – podpisuje i zapisuje bez zabezpieczenia', async () => {
    const src = new Uint8Array(readFileSync('tests/fixtures/stamps-zabezpieczony-bez-hasla.pdf'))
    await expect(PDFDocument.load(src)).rejects.toThrow(/encrypt/i)
    const out = await stampPdf(src, [{ stampId: ID, page: 0, x: 0.5, y: 0.8, w: 0.3, h: 0.1 }], new Map([[ID, PNG]]))
    const again = await PDFDocument.load(out)
    expect(again.getPageCount()).toBe(4)
  })
  it('nazwa wersji z pieczątką nie dubluje dopisku', () => {
    expect(stampedName('Umowa 7.pdf')).toBe('Umowa 7 – підписано печаткою.pdf')
    expect(stampedName('Umowa 7 – підписано печаткою.pdf')).toBe('Umowa 7 – підписано печаткою.pdf')
  })
})
