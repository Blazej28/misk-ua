import { describe, expect, it } from 'vitest'
import { PDFDocument } from '@cantoo/pdf-lib'
import { cleanErrorDetail, cleanErrorMessage } from '@/lib/errors/report-core'
import { isEncryptedPdf, openPdfWithoutPassword } from '@/lib/documents/pdf-password'
import { checkPdf } from '@/lib/bank/pdf'

describe('dziennik błędów użytkowników', () => {
  it('czyści treść komunikatu', () => {
    expect(cleanErrorMessage('  PDF  jest\n zabezpieczony ')).toBe('PDF jest zabezpieczony')
    expect(cleanErrorMessage(new Error('x'))).toBe('x')
    expect(cleanErrorMessage('')).toBeNull()
    expect(cleanErrorMessage('a'.repeat(5000))?.length).toBe(1000)
  })
  it('szczegóły: tylko obiekt, krótko', () => {
    expect(cleanErrorDetail(null)).toBeNull()
    expect(cleanErrorDetail(['a'])).toBeNull()
    expect(cleanErrorDetail({ plik: '/x.js:1', pusty: null })).toEqual({ plik: '/x.js:1' })
    const big = cleanErrorDetail({ a: 'x'.repeat(1500), b: 'y'.repeat(1500) })!
    expect(big.a.length + big.b.length).toBe(2000)
  })
})

describe('PDF z samą blokadą edycji (np. z wFirmy)', () => {
  it('otwiera bez hasła i przepuszcza dalej, a z hasłem do otwarcia odrzuca', async () => {
    const make = async (userPassword: string) => {
      const doc = await PDFDocument.create()
      doc.addPage([200, 200]).drawText('Faktura FBV 1/2026', { x: 10, y: 100, size: 10 })
      doc.encrypt({ userPassword, ownerPassword: 'wlasciciel', permissions: { modifying: false } })
      return doc.save()
    }
    const locked = await make('')
    expect(isEncryptedPdf(locked)).toBe(true)
    const open = await openPdfWithoutPassword(locked)
    expect(open).not.toBeNull()
    expect(isEncryptedPdf(open!)).toBe(false)
    expect(checkPdf(open!)).toBeNull()

    const secret = await make('tajne')
    expect(await openPdfWithoutPassword(secret)).toBeNull()
    expect(checkPdf(secret)).toMatch(/пароля для відкриття/)
  })
})
