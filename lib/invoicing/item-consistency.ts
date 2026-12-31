import { isCorrectionKind } from './kinds'
/**
 * Czy zapisane pozycje faktury zgadzają się z jej sumami (audyt Billing Chaos 22.12.2026, CH-B01).
 * Faktura po przerwanym zapisie ma nagłówek z kwotami, ale nie ma pozycji albo ma ich część – takiej nie wolno
 * nadać numeru; tak samo korekcie, w której „po” minus „przed” nie daje kwoty korekty. Sumy zapisanych pozycji są co do grosza równe sumom faktury (calcInvoice rozkłada VAT na pozycje).
 */

interface Header {
  kind?: unknown
  correction_type?: unknown
  net_total?: unknown
  gross_total?: unknown
  order_total?: unknown
  corrected_invoice_id?: unknown
  corrected_ksef_number?: unknown
}
interface Item {
  is_before?: unknown
  net?: unknown
  gross?: unknown
}

const sum = (items: Item[], key: 'net' | 'gross') => items.reduce((a, i) => a + (Number(i[key]) || 0), 0)
const same = (a: number, b: unknown) => Math.abs(a - (Number(b) || 0)) < 0.005

/** Kwota korekty = pozycje „po korekcie” minus „przed korektą” (tak liczy ją buildInvoice). */
function correctionAddsUp(inv: Header, items: Item[]): boolean {
  const after = items.filter(i => !i.is_before)
  const before = items.filter(i => i.is_before)
  if (inv.order_total != null && !same(sum(after, 'gross'), inv.order_total)) return false
  // Korekta zaliczki: pozycje to zamówienie, a kwota korekty to różnica zaliczek
  if (inv.kind === 'KOR_ZAL') return true
  // Faktura z innego programu (numer KSeF): „przed” liczy się z jej podsumowania, które bywa inaczej zaokrąglone.
  // Dopuszczamy tyle, ile przyjmuje odczyt takiej faktury (lib/invoicing/ksef-correction-core.ts), netto i VAT razem.
  const outside = !inv.corrected_invoice_id && !!inv.corrected_ksef_number
  return (['net', 'gross'] as const).every(key => {
    const slack = outside ? 0.5 + Math.abs(sum(before, key)) * 0.02 : 0.005
    return Math.abs(sum(after, key) - sum(before, key) - (Number(inv[`${key}_total`]) || 0)) < slack
  })
}

/** Opis problemu po polsku albo null, gdy pozycje są kompletne. */
export function invoiceItemsProblem(inv: Header, items: Item[]): string | null {
  // Korekta danych (bez kwot) może nie mieć pozycji
  if (isCorrectionKind(inv.kind)) {
    if (inv.correction_type === 'non_amount') return null
    if (!items.length) return 'Korekta nie ma żadnej pozycji'
    return correctionAddsUp(inv, items) ? null : 'Różnica pozycji „po” i „przed” nie zgadza się z kwotą korekty'
  }
  const after = items.filter(i => !i.is_before)
  if (!after.length) return 'Faktura nie ma żadnej pozycji'
  // Zaliczkowa i końcowa: pozycje to całe zamówienie, a suma faktury to zaliczka albo reszta
  const ok =
    inv.kind === 'ZAL' || inv.kind === 'ROZ'
      ? inv.order_total == null || same(sum(after, 'gross'), inv.order_total)
      : same(sum(after, 'net'), inv.net_total) && same(sum(after, 'gross'), inv.gross_total)
  return ok ? null : 'Suma pozycji nie zgadza się z kwotą faktury'
}
