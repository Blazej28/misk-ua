import { describe, expect, it } from 'vitest'
import { countSignatures, safeStorageName, signedFileName, waPhone, shareMessage } from '@/lib/hr/contracts/esign'
import { isPublicApi } from '@/lib/auth/api-access'

const bytes = (s: string) => new TextEncoder().encode(s)

describe('podpis umowy Profilem Zaufanym', () => {
  it('liczy podpisy w PDF (PAdES), bez pieczęci czasu dokumentu', () => {
    expect(countSignatures(bytes('%PDF-1.7\n1 0 obj<<>>endobj'))).toEqual({ format: 'pdf', count: 0 })
    expect(countSignatures(bytes('%PDF-1.7\n<</Type /Sig /ByteRange [0 10 20 30]>>'))).toEqual({
      format: 'pdf',
      count: 1,
    })
    const two =
      '%PDF-1.7\n<</Type /Sig /ByteRange [0 1 2 3]>>\n%%EOF\n<</Type /Sig /ByteRange[0 1 2 3]>>\n<</Type /DocTimeStamp /ByteRange [0 1 2 3]>>'
    expect(countSignatures(bytes(two)).count).toBe(2)
  })

  it('liczy podpisy w XML (XAdES z gov.pl)', () => {
    const xml =
      '<?xml version="1.0"?><ds:Signature xmlns:ds="x"><ds:SignatureValue/><ds:SignatureProperties/></ds:Signature>'
    expect(countSignatures(bytes(xml))).toEqual({ format: 'xml', count: 1 })
    expect(countSignatures(bytes(xml + '<Signature Id="2"></Signature>')).count).toBe(2)
  })

  it('nieznany plik', () => {
    expect(countSignatures(bytes('PK\u0003\u0004'))).toEqual({ format: null, count: 0 })
  })

  it('nazwy wersji', () => {
    expect(signedFileName('Umowa_UZ_7_2026_Yurii_Bilash.pdf', 'pobrany (1).pdf', 1)).toBe(
      'Umowa_UZ_7_2026_Yurii_Bilash_podpis1.pdf',
    )
    expect(signedFileName('Umowa_UZ_7_2026_Yurii_Bilash_podpis1.pdf', 'x.XML', 2)).toBe(
      'Umowa_UZ_7_2026_Yurii_Bilash_podpis2.xml',
    )
    expect(signedFileName('Umowa UZ 3-2026 – podpis 1.pdf', 'x.pdf', 2)).toBe('Umowa UZ 3-2026_podpis2.pdf')
    expect(safeStorageName('Umowa Łukasz Żółć.pdf')).toBe('Umowa_Lukasz_Zolc.pdf')
  })

  it('numer do WhatsAppa i treść wiadomości', () => {
    expect(waPhone('060 010 02 00')).toBe('380600100200')
    expect(waPhone('+380 600-100-200')).toBe('380600100200')
    expect(waPhone('0038063123456')).toBe('38063123456')
    expect(waPhone(null)).toBe('')
    expect(shareMessage({ company: 'Firma', worker: 'Jan', url: 'https://x/podpis/t', days: 14 })).toContain(
      'https://x/podpis/t',
    )
  })

  it('link dla pracownika działa bez logowania, tylko z tokenem', () => {
    expect(isPublicApi('GET', '/api/public/contract-sign/abcDEF123_-abcdefghij')).toBe(true)
    expect(isPublicApi('POST', '/api/public/contract-sign/abcDEF123_-abcdefghij')).toBe(true)
    expect(isPublicApi('DELETE', '/api/public/contract-sign/abc')).toBe(false)
    expect(isPublicApi('POST', '/api/hr/contracts/esign')).toBe(false)
  })
})
