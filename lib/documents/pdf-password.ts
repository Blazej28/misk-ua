import { PDFDocument } from '@cantoo/pdf-lib'

/**
 * PDF-y chronione hasłem (np. noty odsetkowe z leasingu: „hasło = ostatnie cztery cyfry NIP Państwa firmy”).
 * Próbujemy haseł z danych firmy, a gdy żadne nie pasuje – użytkownik wpisuje hasło przy mailu.
 * Hasła nie są nigdzie zapisywane ani logowane.
 */

/** Czy plik to PDF z szyfrowaniem (słownik /Encrypt w pliku). */
export function isEncryptedPdf(bytes: Uint8Array): boolean {
  if (bytes.length < 5 || String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') return false
  // /Encrypt jest w trailerze albo w strumieniu odsyłaczy – szukamy w całym pliku (tekst latin1)
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('latin1').includes('/Encrypt')
}

const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')

/** Typowe hasła z danych firmy: NIP (cały, ostatnie 4/5/6, pierwsze 4/6), REGON, KRS. Bez dubli, w kolejności popularności. */
export function pdfPasswordCandidates(company: { nip?: unknown; regon?: unknown; krs?: unknown }): string[] {
  const out: string[] = []
  const add = (v: string) => v && !out.includes(v) && out.push(v)
  const nip = digits(company.nip)
  if (nip) {
    add(nip.slice(-4))
    add(nip)
    add(nip.slice(-5))
    add(nip.slice(-6))
    add(nip.slice(0, 4))
    add(nip.slice(0, 6))
  }
  const regon = digits(company.regon)
  if (regon) {
    add(regon)
    add(regon.slice(-4))
  }
  const krs = digits(company.krs)
  if (krs) {
    add(krs)
    add(krs.replace(/^0+/, ''))
    add(krs.slice(-4))
  }
  return out
}

/**
 * Otwiera PDF kolejnymi hasłami i zwraca kopię bez hasła (strony przeniesione do nowego pliku).
 * null – żadne hasło nie pasuje albo szyfrowania nie da się obsłużyć.
 */
export async function decryptPdf(bytes: Uint8Array, passwords: string[]): Promise<Uint8Array | null> {
  for (const password of passwords) {
    if (!password) continue
    let doc: PDFDocument
    try {
      doc = await PDFDocument.load(bytes, { password, ignoreEncryption: false })
    } catch {
      continue
    }
    try {
      const fresh = await PDFDocument.create()
      const pages = await fresh.copyPages(doc, doc.getPageIndices())
      for (const p of pages) fresh.addPage(p)
      return await fresh.save()
    } catch {
      return null
    }
  }
  return null
}

/**
 * PDF zabezpieczony tylko hasłem właściciela (blokada edycji/druku, np. faktury i umowy z wFirmy, wyciągi z banków):
 * otwiera się bez hasła, ale AI i pdf-lib widzą w nim zaszyfrowane strony. Zwraca kopię bez zabezpieczenia.
 * null – do otwarcia potrzebne jest prawdziwe hasło albo to nie jest poprawny PDF.
 */
export async function openPdfWithoutPassword(bytes: Uint8Array): Promise<Uint8Array | null> {
  let doc: PDFDocument
  try {
    doc = await PDFDocument.load(bytes, { password: '', ignoreEncryption: false, updateMetadata: false })
  } catch {
    return null
  }
  try {
    const fresh = await PDFDocument.create()
    const pages = await fresh.copyPages(doc, doc.getPageIndices())
    for (const p of pages) fresh.addPage(p)
    const title = doc.getTitle()
    if (title) fresh.setTitle(title)
    return await fresh.save()
  } catch {
    return null
  }
}
