/**
 * Typy faktur w KSeF z punktu widzenia firmy (subjectType w zapytaniu o metadane):
 * - Subject1 – firma jest sprzedawcą (sprzedaż),
 * - Subject2 – firma jest nabywcą (zakupy),
 * - Subject3 – firma jest „podmiotem innym” (np. odbiorca, płatnik, faktor, członek grupy VAT),
 * - SubjectAuthorized – firma jest „podmiotem upoważnionym” (np. organ egzekucyjny, przedstawiciel podatkowy).
 *
 * Faktury podmiotu innego / upoważnionego nie są automatycznie kosztem ani VAT do odliczenia:
 * czekają w Zakupach na decyzję („Przenieś do zakupów” albo „Ukryj”).
 */
export type KsefSubject = 'Subject1' | 'Subject2' | 'Subject3' | 'SubjectAuthorized'
export type KsefOtherRole = 'Subject3' | 'SubjectAuthorized'

export const KSEF_SUBJECTS: KsefSubject[] = ['Subject1', 'Subject2', 'Subject3', 'SubjectAuthorized']
export const KSEF_OTHER_ROLES: KsefOtherRole[] = ['Subject3', 'SubjectAuthorized']

export const KSEF_SUBJECT_LABEL: Record<KsefSubject, string> = {
  Subject1: 'Sprzedaż',
  Subject2: 'Zakupy',
  Subject3: 'Podmiot inny',
  SubjectAuthorized: 'Podmiot upoważniony',
}

export const isOtherRole = (s: string | null | undefined): s is KsefOtherRole =>
  s === 'Subject3' || s === 'SubjectAuthorized'

/** Ustawienie z kreatora: NULL albo pusta lista = wszystkie typy. Nieznane wartości są pomijane. */
export function normalizeSubjects(v: unknown): KsefSubject[] | null {
  if (!Array.isArray(v)) return null
  const out = KSEF_SUBJECTS.filter(s => v.includes(s))
  return out.length ? out : null
}
