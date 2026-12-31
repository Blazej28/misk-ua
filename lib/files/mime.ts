/**
 * Typ pliku z rozszerzenia nazwy.
 * Safari (i niektóre foldery w Windows) przy przeciąganiu z dysku podaje pusty albo ogólny typ
 * (np. „application/octet-stream”), przez co poprawny PDF był odrzucany jako „nieobsługiwany”.
 */
const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  txt: 'text/plain',
  xml: 'application/xml',
  zip: 'application/zip',
}

/** Typy, które przeglądarki podają, gdy nie znają pliku. */
const GENERIC = new Set(['', 'application/octet-stream', 'application/x-download', 'binary/octet-stream'])

/** Typ MIME z rozszerzenia nazwy pliku albo null. */
export function mimeFromName(name: string): string | null {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  return MIME_BY_EXT[ext] ?? null
}

/**
 * Typ pliku do sprawdzenia i zapisu: podany przez przeglądarkę, a gdy jest pusty, ogólny
 * albo spoza `allowed` — odgadnięty z rozszerzenia (tylko jeśli ten mieści się w `allowed`).
 */
export function effectiveMime(file: { name: string; type: string }, allowed?: readonly string[]): string {
  const ok = (t: string) => !allowed || allowed.includes(t)
  if (!GENERIC.has(file.type) && ok(file.type)) return file.type
  const guess = mimeFromName(file.name)
  return guess && ok(guess) ? guess : file.type
}

/** Ten sam plik z poprawionym typem (bez zmiany zawartości), gdy przeglądarka podała zły. */
export function withEffectiveMime(file: File, allowed?: readonly string[]): File {
  const type = effectiveMime(file, allowed)
  return type === file.type ? file : new File([file], file.name, { type, lastModified: file.lastModified })
}

/**
 * Typ pliku z pierwszych bajtów zawartości (PDF, JPG, PNG, WEBP, HEIC, XML) albo null.
 * Faktury pobrane z zagranicznych portali (Amazon, Google, Meta, AliExpress…) i załączniki z maili
 * często mają ogólny typ („application/octet-stream”) albo nazwę bez rozszerzenia – wtedy decyduje zawartość.
 */
export function sniffMime(bytes: Uint8Array): string | null {
  if (!bytes?.length) return null
  const ascii = (from: number, len: number) => String.fromCharCode(...bytes.subarray(from, from + len))
  // PDF: nagłówek „%PDF” bywa poprzedzony kilkoma bajtami śmieci (dopuszczalne do 1 KB)
  const head = ascii(0, Math.min(bytes.length, 1024))
  if (head.startsWith('%PDF') || (head.indexOf('%PDF-') >= 0 && head.indexOf('%PDF-') < 1024)) return 'application/pdf'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes[0] === 0x89 && ascii(1, 3) === 'PNG') return 'image/png'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp'
  if (ascii(4, 4) === 'ftyp' && /^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(ascii(8, 4))) return 'image/heic'
  const text = head.replace(/^﻿|^\xEF\xBB\xBF/, '').trimStart()
  if (
    text.startsWith('<?xml') ||
    /^<([A-Za-z_][\w.-]*:)?(Invoice|CreditNote|CrossIndustryInvoice|Faktura|FatturaElettronica)\b/.test(text)
  )
    return 'application/xml'
  return null
}

/**
 * Typ do odczytu: rozpoznany z zawartości pliku, gdy to obsługiwany format (pusty, ogólny albo błędny typ
 * z portalu nie psuje odczytu), inaczej podany.
 */
export function contentMime(
  declared: string | null | undefined,
  bytes: Uint8Array,
  supported: readonly string[],
): string {
  const d = String(declared ?? '')
    .toLowerCase()
    .split(';')[0]
    .trim()
  const norm = d === 'image/jpg' ? 'image/jpeg' : d === 'text/xml' ? 'application/xml' : d
  const sniffed = sniffMime(bytes)
  if (sniffed && supported.includes(sniffed)) return sniffed
  if (supported.includes(norm)) return norm
  return sniffed ?? norm
}

/** Tekst e-faktury XML (UBL / Peppol, XRechnung, ZUGFeRD-CII, FatturaPA, KSeF) do odczytu przez AI – bez osadzonych plików base64. */
export function xmlInvoiceText(bytes: Uint8Array, max = 60_000): string {
  return new TextDecoder('utf-8')
    .decode(bytes)
    .replace(/^\uFEFF/, '')
    .replace(/>\s*[A-Za-z0-9+/=\r\n]{2000,}\s*</g, '>[plik]<')
    .replace(/>\s+</g, '><')
    .slice(0, max)
}

/** Czy XML to e-faktura (UBL / Peppol, XRechnung, ZUGFeRD-CII, FatturaPA albo FA z KSeF), a nie inny plik XML. */
export function isEInvoiceXml(bytes: Uint8Array): boolean {
  const head = new TextDecoder('utf-8').decode(bytes.subarray(0, 4096))
  return (
    /<([A-Za-z_][\w.-]*:)?(Invoice|CreditNote|CrossIndustryInvoice|FatturaElettronica)\b/.test(head) ||
    /<([A-Za-z_][\w.-]*:)?Faktura\b[^>]*crd\.gov\.pl/.test(head)
  )
}

/** Formaty, z których AI czyta faktury: PDF, zdjęcia (JPG, PNG, WEBP) i e-faktury XML. */
export const INVOICE_FILE_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/xml',
] as const

/**
 * Typ pliku faktury do odczytu przez AI (z zawartości, gdy typ podany jest ogólny albo błędny) albo null,
 * gdy to nie PDF, zdjęcie ani e-faktura XML. Dla zdjęć HEIC zwraca „image/heic” (trzeba zapisać jako JPG).
 */
export function invoiceFileType(declared: string | null | undefined, bytes: Uint8Array): string | null {
  const t = contentMime(declared, bytes, INVOICE_FILE_TYPES)
  if (t === 'application/xml') return isEInvoiceXml(bytes) ? t : null
  if (t === 'image/heic') return t
  return (INVOICE_FILE_TYPES as readonly string[]).includes(t) ? t : null
}
