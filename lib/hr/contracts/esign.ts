/**
 * Obieg podpisu umów Profilem Zaufanym (Kadry → Umowy).
 *
 * Profil Zaufany nie ma publicznego API dla firm prywatnych: podpis składa sama osoba na gov.pl
 * (usługa „Podpisz dokument elektronicznie”), logując się Profilem Zaufanym. Program pomaga
 * półautomatycznie: pobranie PDF → podpis na gov.pl → wgranie podpisanego pliku, potem link
 * dla pracownika, który robi to samo i odsyła plik z dwoma podpisami.
 */

export const PODPIS_ZAUFANY_URL = 'https://podpis.gov.pl/podpisz-dokument-elektronicznie/'
export const WERYFIKACJA_PODPISU_URL = 'https://moj.gov.pl/nforms/signer/upload?xFormsAppName=SIGNER&xFormsOrigin=EXTERNAL'

/** Ile dni ważny jest link dla pracownika. */
export const SHARE_DAYS = 14

/** Załącznik do e-maila tylko do tej wielkości (Resend przyjmuje do 40 MB, ale skrzynki często odrzucają duże). */
export const EMAIL_ATTACHMENT_MAX = 8 * 1024 * 1024

export type SignedFormat = 'pdf' | 'xml' | null

/**
 * Liczy podpisy elektroniczne w pliku:
 *  - PDF (PAdES): każdy podpis ma słownik z /ByteRange (pieczęci czasu dokumentu /DocTimeStamp nie liczymy),
 *  - XML (XAdES, „.xml” z gov.pl): każdy element ds:Signature.
 */
export function countSignatures(bytes: Uint8Array): { format: SignedFormat; count: number } {
  const text = latin1(bytes)
  const head = text.slice(0, 1024).trimStart()
  if (head.startsWith('%PDF') || text.slice(0, 1024).includes('%PDF-')) {
    const sigs = (text.match(/\/ByteRange\s*\[/g) ?? []).length
    const stamps = (text.match(/\/Type\s*\/DocTimeStamp/g) ?? []).length
    return { format: 'pdf', count: Math.max(0, sigs - stamps) }
  }
  if (head.startsWith('<')) {
    const count = (text.match(/<(?:[A-Za-z][\w.-]*:)?Signature[\s>]/g) ?? []).length
    return { format: 'xml', count }
  }
  return { format: null, count: 0 }
}

function latin1(bytes: Uint8Array) {
  let out = ''
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) out += String.fromCharCode(...bytes.subarray(i, i + step))
  return out
}

export const signaturesLabel = (n: number | null | undefined) =>
  !n ? '' : n === 1 ? '1 podpis (Profil Zaufany)' : `${n} podpisy (Profil Zaufany)`

/** Nazwa pliku wersji podpisanej: „Umowa_UZ_7_2026.pdf” → „Umowa_UZ_7_2026_podpis1.pdf” (rozszerzenie z wgranego pliku). */
export function signedFileName(original: string, uploaded: string, count: number) {
  const base = original
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/(_podpis\d+| – podpis \d+)$/, '')
    .slice(0, 180)
  const ext = uploaded.match(/\.[a-z0-9]{2,5}$/i)?.[0]?.toLowerCase() ?? '.pdf'
  return `${base}_podpis${count}${ext === '.xml' ? '.xml' : '.pdf'}`
}

/** Nazwa pliku bezpieczna dla magazynu i nagłówka pobierania: bez polskich znaków i spacji. */
export function safeStorageName(name: string, fallback = 'dokument.pdf') {
  const base = name.replace(/ł/g, 'l').replace(/Ł/g, 'L').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_')
  return base.slice(-120) || fallback
}

/** Tekst do WhatsAppa / e-maila dla pracownika. */
export function shareMessage(opts: { company: string; worker: string; url: string; days: number }) {
  return [
    `Dzień dobry ${opts.worker},`,
    `${opts.company} przesyła umowę do podpisu Profilem Zaufanym.`,
    `1. Otwórz link: ${opts.url}`,
    '2. Pobierz umowę, podpisz ją na gov.pl („Podpisz dokument elektronicznie”, logowanie Profilem Zaufanym).',
    '3. Wgraj podpisany plik na tej samej stronie.',
    `Link jest ważny ${opts.days} dni.`,
  ].join('\n')
}

/** Numer telefonu do linku wa.me: same cyfry, polski numer bez kierunkowego dostaje 48. */
export function waPhone(phone: string | null | undefined) {
  const digits = (phone ?? '').replace(/\D/g, '').replace(/^00/, '')
  if (!digits) return ''
  return digits.length === 9 ? `48${digits}` : digits
}
