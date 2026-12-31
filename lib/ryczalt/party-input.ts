import { BASIS_LABEL, normNip } from './book-split'

/** Pola wpisu na liście podmiotów powiązanych (wspólna walidacja: KPiR → Ustawienia PIT i „Firmy powiązane”). */
export interface PartyFields {
  counterparty_name: string
  counterparty_nip: string | null
  related: boolean
  basis_code: string
  basis_note: string | null
  valid_from: string
  valid_to: string | null
}

export function parsePartyInput(
  p: Record<string, unknown>,
): { ok: true; fields: PartyFields } | { ok: false; error: string } {
  const bad = (error: string) => ({ ok: false as const, error })
  const name = String(p.counterparty_name ?? '')
    .trim()
    .slice(0, 256)
  const nip = normNip(String(p.counterparty_nip ?? ''))
  const from = String(p.valid_from ?? '')
  const to = String(p.valid_to ?? '') || null
  const basis = String(p.basis_code ?? '')
  if (!name) return bad('Podaj nazwę kontrahenta')
  if (nip && !/^[0-9A-Z]{4,20}$/.test(nip)) return bad('Nieprawidłowy NIP')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return bad('Podaj datę, od której jest powiązanie')
  if (to && (!/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from)) return bad('Data „do” nie może być wcześniejsza niż „od”')
  if (!Object.hasOwn(BASIS_LABEL, basis)) return bad('Wybierz podstawę powiązania')
  const note =
    String(p.basis_note ?? '')
      .trim()
      .slice(0, 500) || null
  if (basis === 'inne' && !note) return bad('Opisz podstawę powiązania')
  return {
    ok: true,
    fields: {
      counterparty_name: name,
      counterparty_nip: nip,
      related: p.related !== false,
      basis_code: basis,
      basis_note: note,
      valid_from: from,
      valid_to: to,
    },
  }
}
