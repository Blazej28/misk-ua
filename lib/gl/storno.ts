import type { GlEntryInput, GlLineInput } from './auto'

/**
 * Storno zaksięgowanego dowodu (UoR art. 25: błąd w zaksięgowanym dowodzie poprawia się nowym zapisem).
 *  - czerwone: te same strony, kwoty ze znakiem minus – obroty kont nie rosną,
 *  - czarne: strony zamienione (Wn ↔ Ma), kwoty dodatnie.
 */
export type StornoKind = 'red' | 'black'

export interface StornoSource {
  id: string
  entry_no: number | null
  journal: string
  doc_number: string
  doc_date: string
  description: string
  counterparty_nip: string | null
  counterparty_name: string | null
  lines: GlLineInput[]
}

export function stornoEntry(
  src: StornoSource,
  opts: { kind: StornoKind; bookingDate: string; reason: string },
): GlEntryInput & { reversal_of: string } {
  const lines: GlLineInput[] = src.lines.map(l => ({
    account_number: l.account_number,
    side: opts.kind === 'red' ? l.side : l.side === 'Wn' ? 'Ma' : 'Wn',
    amount: opts.kind === 'red' ? -l.amount : l.amount,
    description: l.description ?? null,
    counterparty_nip: l.counterparty_nip ?? null,
    counterparty_name: l.counterparty_name ?? null,
    settlement_doc: l.settlement_doc ?? null,
    due_date: l.due_date ?? null,
  }))
  const pos = src.entry_no ? `poz. ${src.entry_no}, ` : ''
  return {
    journal: 'PK',
    doc_number: `ST/${src.doc_number}`.slice(0, 200),
    doc_date: opts.bookingDate,
    booking_date: opts.bookingDate,
    description:
      `Storno ${opts.kind === 'red' ? 'czerwone' : 'czarne'} (${pos}${src.doc_number}): ${opts.reason}`.slice(0, 500),
    counterparty_nip: src.counterparty_nip,
    counterparty_name: src.counterparty_name,
    source_key: null,
    reversal_of: src.id,
    lines,
  }
}
