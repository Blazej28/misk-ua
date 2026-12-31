/**
 * Grupy użytkowników do statystyk aktywności: kto (rola w firmie), w jakiej firmie (forma prawna)
 * i przy jakiej księgowości. Liczone przy raporcie z aktualnych danych osoby i firmy, więc obejmują
 * też dane zebrane przed dodaniem grup.
 */

export type SegmentDim = 'rola' | 'forma' | 'ksiegowosc' | 'rola_forma' | 'rola_ksiegowosc'

export const SEGMENT_DIMS: { id: SegmentDim; label: string }[] = [
  { id: 'rola', label: 'Rola (właściciel, księgowa, administracja…)' },
  { id: 'rola_forma', label: 'Rola × forma firmy (np. księgowa przy JDG)' },
  { id: 'rola_ksiegowosc', label: 'Rola × księgowość (np. księgowa przy pełnej)' },
  { id: 'forma', label: 'Forma firmy (JDG, spółka osobowa, kapitałowa)' },
  { id: 'ksiegowosc', label: 'Rodzaj księgowości (KPiR, ryczałt, pełna)' },
]

const ROLE_GROUP: Record<string, string> = {
  company_owner: 'Właściciel',
  client: 'Właściciel',
  company_admin: 'Administracja firmy',
  accountant: 'Księgowa',
  accountant_admin: 'Księgowa',
  hr: 'Kadry',
  invoicer: 'Fakturzysta',
  viewer: 'Podgląd',
}

/** Rola osoby w tej firmie (company_users), a bez firmy – rodzaj konta. */
export function roleGroup(companyRole: string | null | undefined, accountRole: string | null | undefined): string {
  return ROLE_GROUP[companyRole || ''] ?? ROLE_GROUP[accountRole || ''] ?? 'Inna rola'
}

const OSOBOWE = new Set(['spolka_cywilna', 'spolka_jawna', 'spolka_partnerska', 'spolka_komandytowa'])
const KAPITALOWE = new Set(['spolka_zoo', 'spolka_akcyjna', 'prosta_spolka_akcyjna', 'spolka_komandytowo_akcyjna'])

export interface CompanyKind {
  legal_form: string | null
  accounting_records: string | null
  tax_form: string | null
}

export function formGroup(c: CompanyKind | null | undefined): string {
  if (!c) return 'Bez firmy'
  const f = c.legal_form
  if (f === 'jdg') return 'JDG'
  if (f && OSOBOWE.has(f)) return 'Spółka osobowa'
  if (f && KAPITALOWE.has(f)) return 'Spółka kapitałowa'
  if (f === 'inna') return 'Inna forma'
  // bez formy prawnej: podatek CIT oznacza spółkę kapitałową
  if (c.tax_form && /^(cit_|estonski)/.test(c.tax_form)) return 'Spółka kapitałowa'
  return 'Forma nie podana'
}

export function booksGroup(c: CompanyKind | null | undefined): string {
  if (!c) return 'Bez firmy'
  switch (c.accounting_records) {
    case 'pelna_ksiegowosc':
      return 'Pełna księgowość'
    case 'kpir':
      return 'KPiR'
    case 'ewidencja_przychodow':
      return 'Ryczałt'
    case 'brak':
      return 'Bez ewidencji'
  }
  // brak wpisu: wnioskujemy z formy prawnej i podatku
  if (formGroup(c) === 'Spółka kapitałowa') return 'Pełna księgowość'
  if (c.tax_form === 'ryczalt') return 'Ryczałt'
  if (c.tax_form === 'skala' || c.tax_form === 'liniowy' || c.tax_form === 'kpir') return 'KPiR'
  return 'Księgowość nie podana'
}

export function segmentOf(dim: SegmentDim, role: string, company: CompanyKind | null | undefined): string {
  switch (dim) {
    case 'rola':
      return role
    case 'forma':
      return formGroup(company)
    case 'ksiegowosc':
      return booksGroup(company)
    case 'rola_forma':
      return `${role} · ${formGroup(company)}`
    case 'rola_ksiegowosc':
      return `${role} · ${booksGroup(company)}`
    default:
      return role
  }
}

export const NAV_VIA_LABEL: Record<string, string> = {
  menu: 'menu',
  naglowek: 'nagłówek / skróty',
  strona: 'przycisk na stronie',
  wstecz: 'wstecz',
  inne: 'inaczej',
}
