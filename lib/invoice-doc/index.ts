import { fa3FromTree, fa3Parser, isFa3 } from './fa3'
import type { InvoiceDoc, InvoiceDocFormat } from './types'

export type * from './types'
export { parseFa3, SUM_GROUPS, TAXED_GROUPS } from './fa3'

/** Rozpoznaje format dokumentu; null = nieznany (nie e-faktura FA). */
export function invoiceDocFormat(xml: string | null | undefined): InvoiceDocFormat | null {
  if (!xml) return null
  try {
    return isFa3(fa3Parser().parse(xml)) ? 'fa3' : null
  } catch {
    return null
  }
}

/**
 * Jedno wejście odczytu treści faktury: XML → InvoiceDoc.
 * Zwraca null, gdy pliku nie da się odczytać albo format jest nieznany – konsument sam decyduje o zapasie.
 */
export function readInvoiceDoc(xml: string | null | undefined): InvoiceDoc | null {
  if (!xml) return null
  try {
    const raw = fa3Parser().parse(xml)
    return isFa3(raw) ? fa3FromTree(raw) : null
  } catch {
    return null
  }
}
