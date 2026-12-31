import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { buildTextPdf } from '@/lib/documents/text-pdf'

const dir = path.join(process.cwd(), 'lib/hr/contracts/fonts')
const fonts = {
  regular: fs.readFileSync(path.join(dir, 'LiberationSans-Regular.ttf')),
  bold: fs.readFileSync(path.join(dir, 'LiberationSans-Bold.ttf')),
}

describe('PDF z zaznaczonego tekstu maila', () => {
  it('polskie, słowackie i ukraińskie znaki, długi tekst na kilku stronach', async () => {
    const text = `Zażółć gęślą jaźń. Ťažký kôň. Привіт, як справи? ${'Bardzo długie zdanie do zawinięcia w kilku liniach. '.repeat(400)}\n\nOstatni akapit z słowemmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmbezspacji.`
    const bytes = await buildTextPdf({
      title: 'Re: Oferta – budowa',
      meta: ['od: Jan <jan@firma.pl> · 10.12.2026'],
      text,
      fonts,
      creator: 'MiSK',
    })
    const doc = await PDFDocument.load(bytes)
    expect(doc.getPageCount()).toBeGreaterThan(1)
    expect(doc.getTitle()).toBe('Re: Oferta – budowa')
  })
})
