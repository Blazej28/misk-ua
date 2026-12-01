import { describe, expect, it } from 'vitest'
import { PDFDocument } from '@cantoo/pdf-lib'
import { decryptPdf, isEncryptedPdf, pdfPasswordCandidates } from '@/lib/documents/pdf-password'

async function encryptedPdf(password: string) {
  const d = await PDFDocument.create()
  d.addPage().drawText('Nota odsetkowa', { x: 50, y: 700 })
  d.encrypt({ userPassword: password, ownerPassword: 'owner-secret' })
  return d.save()
}

describe('PDF z hasłem', () => {
  it('hasła z danych firmy: najpierw ostatnie 4 cyfry NIP', () => {
    const c = pdfPasswordCandidates({ nip: '527-26-79-123', regon: '146270123', krs: '0000123456' })
    expect(c[0]).toBe('9123')
    expect(c).toContain('5272679123')
    expect(c).toContain('146270123')
    expect(c).toContain('123456')
    expect(new Set(c).size).toBe(c.length)
    expect(pdfPasswordCandidates({})).toEqual([])
  })
  it('rozpoznaje zaszyfrowany PDF i otwiera go właściwym hasłem', async () => {
    const enc = await encryptedPdf('9123')
    expect(isEncryptedPdf(enc)).toBe(true)
    expect(await decryptPdf(enc, ['0000', '1111'])).toBeNull()
    const plain = await decryptPdf(enc, ['0000', '9123'])
    expect(plain).not.toBeNull()
    expect(isEncryptedPdf(plain!)).toBe(false)
    expect((await PDFDocument.load(plain!)).getPageCount()).toBe(1)
  })
  it('zwykły PDF i zdjęcie nie są zaszyfrowane', async () => {
    const d = await PDFDocument.create()
    d.addPage()
    expect(isEncryptedPdf(await d.save())).toBe(false)
    expect(isEncryptedPdf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(false)
  })
})
