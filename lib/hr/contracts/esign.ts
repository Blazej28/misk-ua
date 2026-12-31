/**
 * Obieg podpisu umów Profilem Zaufanym (Kadry → Umowy).
 *
 * Profil Zaufany nie ma publicznego API dla firm prywatnych: podpis składa sama osoba na gov.pl
 * (usługa „Podpisz dokument elektronicznie”), logując się Profilem Zaufanym. Program pomaga
 * półautomatycznie: pobranie PDF i otwarcie gov.pl jednym przyciskiem → podpis → wgranie podpisanego pliku, potem link
 * dla pracownika, który robi to samo i odsyła plik z dwoma podpisami.
 */

export { PODPIS_ZAUFANY_URL } from '@/lib/gov/open-signer'
export const WERYFIKACJA_PODPISU_URL =
  'https://moj.gov.pl/nforms/signer/upload?xFormsAppName=SIGNER&xFormsOrigin=EXTERNAL'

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

/** Najkrótszy podpis CMS w PDF (hex): prawdziwy podpis z certyfikatem ma kilka KB, atrapa – kilka bajtów. */
const MIN_CMS_HEX = 1000

/**
 * Podpisy, które mają budowę prawdziwego podpisu (E-09): sama fraza /ByteRange albo <Signature> to za mało.
 *  - PDF: /ByteRange [0 b c d] wskazuje w pliku miejsce na podpis <…> (c+d ≤ długość pliku), a w nim
 *    podpis CMS (DER – zaczyna się od 30…) o długości co najmniej ~500 bajtów,
 *  - XML: element Signature z wartością podpisu (SignatureValue, base64) i certyfikatem (X509Certificate).
 * Kryptografii nie sprawdzamy (to robi gov.pl – link „Sprawdź podpis”), ale atrapa z samym słowem nie przejdzie.
 */
export function validSignatures(bytes: Uint8Array): { format: SignedFormat; count: number } {
  const counted = countSignatures(bytes)
  if (!counted.format || !counted.count) return counted
  const text = latin1(bytes)
  if (counted.format === 'pdf') {
    let count = 0
    for (const m of text.matchAll(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)) {
      const [a, b, c, d] = m.slice(1, 5).map(Number)
      if (a !== 0 || b <= 0 || c <= b || c + d > bytes.length) continue
      const gap = text.slice(b, c)
      if (!gap.startsWith('<') || !gap.endsWith('>')) continue
      const hex = gap.slice(1, -1).replace(/0+$/, '')
      if (hex.length < MIN_CMS_HEX || !/^30[0-9a-fA-F]+$/.test(hex)) continue
      count++
    }
    const stamps = (text.match(/\/Type\s*\/DocTimeStamp/g) ?? []).length
    return { format: 'pdf', count: Math.max(0, count - stamps) }
  }
  const blocks = text.split(/<(?:[A-Za-z][\w.-]*:)?Signature[\s>]/).slice(1)
  const count = blocks.filter(
    b =>
      /<(?:[A-Za-z][\w.-]*:)?SignatureValue[^>]*>\s*[A-Za-z0-9+/=\s]{100,}</.test(b) &&
      /<(?:[A-Za-z][\w.-]*:)?X509Certificate[^>]*>\s*[A-Za-z0-9+/=\s]{100,}</.test(b),
  ).length
  return { format: 'xml', count }
}

/**
 * Kolejny podpis PAdES dopisuje się na końcu pliku (inaczej wcześniejszy podpis byłby nieważny), więc plik z podpisem
 * pracownika musi zaczynać się od pliku z podpisem firmy. Inny dokument z dwoma podpisami nie przejdzie (E-09).
 */
export function extendsSignedPdf(previous: Uint8Array, next: Uint8Array): boolean {
  if (next.length <= previous.length) return false
  for (let i = 0; i < previous.length; i++) if (previous[i] !== next[i]) return false
  return true
}

const tagText = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<(?:[A-Za-z][\\w.-]*:)?${tag}(?:\\s[^>]*)?>([A-Za-z0-9+/=\\s]+)<`, 'g'))].map(m =>
    m[1].replace(/\s+/g, ''),
  )
/** Elementy Signature: wartość podpisu i skróty podpisanych treści (DigestValue). */
const signatureBlocks = (xml: string) =>
  xml
    .split(/<(?:[A-Za-z][\w.-]*:)?Signature[\s>]/)
    .slice(1)
    .map(b => ({ value: tagText(b, 'SignatureValue')[0] ?? '', digests: tagText(b, 'DigestValue') }))
    .filter(b => b.value)

/**
 * Czy podpisany plik XML dotyczy dokumentu firmy (audyt 360, SEC-12): dwa dowolne podpisy to za mało.
 *  - `previousHashes` – skróty (base64) pliku, do którego odsyłają podpisy,
 *  - poprzedni plik XML z podpisem firmy: nowy musi zachować jej podpisy i mieć nowy podpis pod tą samą treścią.
 * false = nie udało się powiązać (inny dokument albo nieznany układ pliku), więc umowę sprawdza człowiek.
 */
export function xmlSignsDocument(previous: Uint8Array, previousHashes: readonly string[], next: Uint8Array): boolean {
  const known = new Set(previousHashes)
  const blocks = signatureBlocks(latin1(next))
  if (countSignatures(previous).format !== 'xml') return blocks.some(b => b.digests.some(d => known.has(d)))
  const before = signatureBlocks(latin1(previous))
  const values = new Set(before.map(b => b.value))
  if (!before.every(b => blocks.some(n => n.value === b.value))) return false
  for (const b of before) for (const d of b.digests) known.add(d)
  return blocks.some(b => !values.has(b.value) && b.digests.some(d => known.has(d)))
}

/** Plik z dwoma podpisami, którego program nie powiązał z umową firmy: podpisy są, ale umowę zatwierdza człowiek. */
export const needsSignatureReview = (d: { e_signatures?: number | null; signed?: boolean | null }) =>
  (d.e_signatures ?? 0) >= 2 && d.signed === false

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
  const base = name
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w.-]+/g, '_')
    .replace(/_+/g, '_')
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

/** Numer telefonu do linku wa.me: same cyfry, numer krajowy bez kierunkowego dostaje 380. */
export function waPhone(phone: string | null | undefined) {
  const digits = (phone ?? '').replace(/\D/g, '').replace(/^00/, '')
  if (!digits) return ''
  if (digits.length === 9) return `380${digits}`
  return /^0\d{9}$/.test(digits) ? `38${digits}` : digits
}
