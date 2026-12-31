import { createHash } from 'crypto'

/**
 * Suma kontrolna zaksięgowanego dowodu (łańcuch w roku obrotowym, po numerach pozycji dziennika).
 * Hash liczymy z treści dowodu, jego zapisów i hasha poprzedniego dowodu. Zmiana czegokolwiek w bazie
 * poza aplikacją (albo usunięcie dowodu) przerywa łańcuch i pokazuje to kontrola przy zamknięciu miesiąca.
 */
export interface HashableEntry {
  company_id: string
  year: number
  entry_no: number | null
  journal: string
  doc_number: string
  doc_date: string
  booking_date: string
  description: string
  counterparty_nip?: string | null
  lines: { account_number: string; side: string; amount: number | string }[]
}

export function entryHash(e: HashableEntry, prevHash: string | null): string {
  const lines = e.lines.map(l => `${l.account_number}|${l.side}|${Number(l.amount).toFixed(2)}`).sort()
  const payload = [
    prevHash ?? '',
    e.company_id,
    e.year,
    e.entry_no ?? '',
    e.journal,
    e.doc_number,
    e.doc_date,
    e.booking_date,
    e.description,
    e.counterparty_nip ?? '',
    ...lines,
  ].join('\n')
  return createHash('sha256').update(payload, 'utf8').digest('hex')
}
