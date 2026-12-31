/**
 * Pola osoby w Kadrach potrzebne do ZUS: cyfry 5 i 6 kodu tytułu ubezpieczenia (prawo do emerytury lub renty,
 * stopień niepełnosprawności), ulgi w FP i FGŚP, inny tytuł do ubezpieczeń (tylko zdrowotna, zgłoszenie ZZA)
 * i dokument tożsamości dla cudzoziemca bez PESEL.
 */

export const PENSION_RIGHTS = [
  { value: '0', label: 'brak' },
  { value: '1', label: 'ustalone prawo do emerytury' },
  { value: '2', label: 'ustalone prawo do renty' },
] as const

export const DISABILITY_LEVELS = [
  { value: '0', label: 'brak' },
  { value: '1', label: 'lekki' },
  { value: '2', label: 'umiarkowany' },
  { value: '3', label: 'znaczny' },
] as const

export const FP_RELIEFS = [
  { value: 'unemployed_50', label: 'zatrudnienie bezrobotnego 50+ (12 miesięcy)', months: 12 },
  {
    value: 'after_parental',
    label: 'powrót z urlopu macierzyńskiego, rodzicielskiego lub wychowawczego (36 miesięcy)',
    months: 36,
  },
  { value: 'under_30', label: 'pierwsza praca – skierowany bezrobotny do 30 lat (12 miesięcy)', months: 12 },
] as const

export const ID_DOC_TYPES = [
  { value: '1', label: 'dowód osobisty' },
  { value: '2', label: 'paszport' },
] as const

const digit = (v: unknown, max: number) => (typeof v === 'string' && /^\d$/.test(v) && Number(v) <= max ? v : '0')
export const pensionDigit = (v: unknown) => digit(v, 2)
export const disabilityDigit = (v: unknown) => digit(v, 3)

/** Czy ulga w FP i FGŚP obejmuje miesiąc rozliczenia (do miesiąca „do” włącznie). */
export function fpReliefActive(relief: unknown, until: unknown, month: string): boolean {
  if (!FP_RELIEFS.some(r => r.value === relief)) return false
  if (typeof until !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(until)) return true
  return month <= until.slice(0, 7)
}

export interface PersonId {
  /** typ identyfikatora w raportach: P – PESEL, 1 – dowód osobisty, 2 – paszport */
  type: 'P' | '1' | '2'
  number: string
}

/** PESEL, a gdy go nie ma – dokument tożsamości z Kadr. */
export function personId(p: {
  pesel?: string | null
  id_doc_type?: string | null
  id_doc_number?: string | null
}): PersonId | null {
  const pesel = (p.pesel ?? '').replace(/\D/g, '')
  if (pesel.length === 11) return { type: 'P', number: pesel }
  const num = (p.id_doc_number ?? '').replace(/\s/g, '').toUpperCase()
  if ((p.id_doc_type === '1' || p.id_doc_type === '2') && num) return { type: p.id_doc_type, number: num.slice(0, 11) }
  return null
}
