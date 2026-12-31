import { describe, expect, it } from 'vitest'
import { PDFDocument } from '@cantoo/pdf-lib'
import { rewriteCompatible } from '@/lib/hr/contracts/generator'
import { isEncryptedPdf } from '@/lib/documents/pdf-password'

const latin1 = (b: Uint8Array) => Buffer.from(b).toString('latin1')

describe('PDF umowy do podpisu na podpis.gov.pl', () => {
  it('zdejmuje hasło właściciela (pusty hasło do otwarcia) i zapisuje bez strumieni obiektów', async () => {
    const doc = await PDFDocument.create()
    doc.addPage().drawText('Umowa zlecenie')
    doc.encrypt({
      userPassword: '',
      ownerPassword: 'tajne',
      permissions: { printing: 'highResolution', modifying: false },
    })
    const locked = await doc.save()
    expect(isEncryptedPdf(locked)).toBe(true)
    const fixed = await rewriteCompatible(locked)
    expect(fixed).not.toBeNull()
    expect(isEncryptedPdf(fixed!)).toBe(false)
    expect(latin1(fixed!)).not.toContain('/ObjStm')
    expect(latin1(fixed!)).toMatch(/\/ID \[/)
    expect((await PDFDocument.load(fixed!)).getPageCount()).toBe(1)
  })

  it('PDF z prawdziwym hasłem do otwarcia zostaje bez zmian (null)', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    doc.encrypt({ userPassword: 'abc', ownerPassword: 'tajne' })
    expect(await rewriteCompatible(await doc.save())).toBeNull()
  })
})
