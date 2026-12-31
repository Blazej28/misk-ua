import { ksefQrBase } from '@/lib/ksef/environment'
import type { DocLine, DocParty, DocVatRow, InvoiceDoc } from '@/lib/invoice-doc'

/**
 * Odczyt e-faktury KSeF (FA(2)/FA(3)) – warstwa zgodności. Model i adapter są w lib/invoice-doc
 * (InvoiceDoc, readInvoiceDoc); tu zostają dawne nazwy typów i pomocnicze funkcje wydruku KSeF.
 */
export { parseFa3 as parseFaXml } from '@/lib/invoice-doc'
export type FaParty = DocParty
export type FaLine = DocLine
export type FaVatRow = DocVatRow
export type FaInvoice = InvoiceDoc

const KIND_LABELS: Record<string, string> = {
  VAT: 'Faktura VAT',
  KOR: 'Faktura korygująca',
  ZAL: 'Faktura zaliczkowa',
  ROZ: 'Faktura rozliczeniowa',
  UPR: 'Faktura uproszczona',
  KOR_ZAL: 'Korekta faktury zaliczkowej',
  KOR_ROZ: 'Korekta faktury rozliczeniowej',
}

export function kindLabel(kind?: string) {
  return (kind && KIND_LABELS[kind]) || 'Faktura'
}

/**
 * Link weryfikacyjny KSeF (kod QR I) — wg specyfikacji MF:
 * https://qr.ksef.mf.gov.pl/invoice/{NIP sprzedawcy}/{DD-MM-RRRR data wystawienia}/{SHA-256 pliku, base64url}
 * Format do potwierdzenia z aktualną dokumentacją KSeF 2.0 przed użyciem na wydruku.
 */
export function ksefVerificationUrl(sellerNip?: string | null, issueDate?: string | null, hashBase64?: string | null) {
  if (!sellerNip || !issueDate || !hashBase64) return null
  const [y, m, d] = issueDate.slice(0, 10).split('-')
  if (!y || !m || !d) return null
  const b64url = hashBase64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${ksefQrBase()}/invoice/${sellerNip}/${d}-${m}-${y}/${b64url}`
}
