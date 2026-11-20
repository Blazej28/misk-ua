// Formy prawne firm, formy opodatkowania dochodu i formy ewidencji.
// Jedno źródło prawdy dla formularzy firm, API i migracji SQL (scripts/018-formy-opodatkowania.sql).

export type LegalForm =
  | 'jdg'
  | 'spolka_cywilna'
  | 'spolka_jawna'
  | 'spolka_partnerska'
  | 'spolka_komandytowa'
  | 'spolka_komandytowo_akcyjna'
  | 'spolka_zoo'
  | 'spolka_akcyjna'
  | 'prosta_spolka_akcyjna'
  | 'inna'

export const LEGAL_FORM_LABELS: Record<LegalForm, string> = {
  jdg: 'Jednoosobowa działalność gospodarcza (JDG)',
  spolka_cywilna: 'Spółka cywilna',
  spolka_jawna: 'Spółka jawna',
  spolka_partnerska: 'Spółka partnerska',
  spolka_komandytowa: 'Spółka komandytowa',
  spolka_komandytowo_akcyjna: 'Spółka komandytowo-akcyjna',
  spolka_zoo: 'Spółka z o.o.',
  spolka_akcyjna: 'Spółka akcyjna',
  prosta_spolka_akcyjna: 'Prosta spółka akcyjna',
  inna: 'Inna (fundacja, stowarzyszenie, spółdzielnia…)',
}

export const LEGAL_FORMS = Object.keys(LEGAL_FORM_LABELS) as LegalForm[]

export type CompanyTaxForm =
  | 'skala'
  | 'liniowy'
  | 'ryczalt'
  | 'karta_podatkowa'
  | 'cit_19'
  | 'cit_9'
  | 'estonski_cit'
  | 'not_set'

export const COMPANY_TAX_FORM_LABELS: Record<CompanyTaxForm, string> = {
  skala: 'Skala podatkowa (12% / 32%)',
  liniowy: 'Podatek liniowy 19%',
  ryczalt: 'Ryczałt od przychodów ewidencjonowanych',
  karta_podatkowa: 'Karta podatkowa (tylko kontynuacja)',
  cit_19: 'CIT 19%',
  cit_9: 'CIT 9% (mały podatnik)',
  estonski_cit: 'Estoński CIT (ryczałt od dochodów spółek)',
  not_set: 'Nie ustawiono',
}

export const COMPANY_TAX_FORM_SHORT: Record<CompanyTaxForm, string> = {
  skala: 'Skala',
  liniowy: 'Liniowy 19%',
  ryczalt: 'Ryczałt',
  karta_podatkowa: 'Karta podatkowa',
  cit_19: 'CIT 19%',
  cit_9: 'CIT 9%',
  estonski_cit: 'Estoński CIT',
  not_set: 'Nie ustawiono',
}

export const COMPANY_TAX_FORMS = Object.keys(COMPANY_TAX_FORM_LABELS) as CompanyTaxForm[]

const PIT_FORMS: CompanyTaxForm[] = ['skala', 'liniowy', 'ryczalt']
const CIT_FORMS: CompanyTaxForm[] = ['cit_19', 'cit_9', 'estonski_cit']

/**
 * Formy opodatkowania dostępne dla danej formy prawnej.
 * Spółki cywilne, jawne i partnerskie są transparentne: podatek płacą wspólnicy, a forma
 * dotyczy wspólników. Spółka jawna może być podatnikiem CIT (brak informacji o wspólnikach
 * albo estoński CIT). Spółki komandytowe i kapitałowe płacą CIT.
 */
export const TAX_FORMS_BY_LEGAL_FORM: Record<LegalForm, CompanyTaxForm[]> = {
  jdg: [...PIT_FORMS, 'karta_podatkowa'],
  spolka_cywilna: PIT_FORMS,
  spolka_jawna: [...PIT_FORMS, ...CIT_FORMS],
  spolka_partnerska: ['skala', 'liniowy'],
  spolka_komandytowa: CIT_FORMS,
  spolka_komandytowo_akcyjna: CIT_FORMS,
  spolka_zoo: CIT_FORMS,
  spolka_akcyjna: CIT_FORMS,
  prosta_spolka_akcyjna: CIT_FORMS,
  inna: ['cit_19', 'cit_9'],
}

export function taxFormsFor(legalForm: LegalForm | null | undefined): CompanyTaxForm[] {
  if (!legalForm || !(legalForm in TAX_FORMS_BY_LEGAL_FORM)) {
    return [...PIT_FORMS, 'karta_podatkowa', ...CIT_FORMS]
  }
  return TAX_FORMS_BY_LEGAL_FORM[legalForm]
}

/** Czy w spółce transparentnej forma dotyczy wspólników (pokazujemy podpowiedź w formularzu). */
export function isPartnerTaxed(legalForm: LegalForm | null | undefined, taxForm: CompanyTaxForm): boolean {
  return (
    (legalForm === 'spolka_cywilna' || legalForm === 'spolka_jawna' || legalForm === 'spolka_partnerska') &&
    PIT_FORMS.includes(taxForm)
  )
}

export type AccountingRecords = 'kpir' | 'ewidencja_przychodow' | 'pelna_ksiegowosc' | 'brak'

export const ACCOUNTING_RECORDS_LABELS: Record<AccountingRecords, string> = {
  kpir: 'KPiR (podatkowa księga przychodów i rozchodów)',
  ewidencja_przychodow: 'Ewidencja przychodów (ryczałt)',
  pelna_ksiegowosc: 'Pełna księgowość (księgi rachunkowe)',
  brak: 'Brak ewidencji (karta podatkowa)',
}

export const ACCOUNTING_RECORDS = Object.keys(ACCOUNTING_RECORDS_LABELS) as AccountingRecords[]

const CAPITAL_OR_CIT: LegalForm[] = [
  'spolka_komandytowa',
  'spolka_komandytowo_akcyjna',
  'spolka_zoo',
  'spolka_akcyjna',
  'prosta_spolka_akcyjna',
  'inna',
]

/** Formy ewidencji, które mają sens dla danej formy prawnej i opodatkowania. */
export function recordsFor(legalForm: LegalForm | null | undefined, taxForm: CompanyTaxForm): AccountingRecords[] {
  if (taxForm === 'ryczalt') return ['ewidencja_przychodow']
  if (taxForm === 'karta_podatkowa') return ['brak']
  if (CIT_FORMS.includes(taxForm) || (legalForm && CAPITAL_OR_CIT.includes(legalForm))) return ['pelna_ksiegowosc']
  if (legalForm === 'spolka_partnerska') return ['kpir', 'pelna_ksiegowosc']
  // JDG, s.c., sp.j. na skali/liniowym: KPiR, a po przekroczeniu limitu (2 mln EUR) pełna księgowość.
  return ['kpir', 'pelna_ksiegowosc']
}

export function defaultRecordsFor(legalForm: LegalForm | null | undefined, taxForm: CompanyTaxForm): AccountingRecords | null {
  if (taxForm === 'not_set') return null
  return recordsFor(legalForm, taxForm)[0]
}

/** Stawki ryczałtu od przychodów ewidencjonowanych (art. 12 ustawy o ryczałcie). */
export const RYCZALT_RATES = [2, 3, 5.5, 8.5, 10, 12, 14, 15, 17] as const

export function isLegalForm(v: unknown): v is LegalForm {
  return typeof v === 'string' && v in LEGAL_FORM_LABELS
}
export function isCompanyTaxForm(v: unknown): v is CompanyTaxForm {
  return typeof v === 'string' && v in COMPANY_TAX_FORM_LABELS
}
export function isAccountingRecords(v: unknown): v is AccountingRecords {
  return typeof v === 'string' && v in ACCOUNTING_RECORDS_LABELS
}
export function isRyczaltRate(v: unknown): v is number {
  return typeof v === 'number' && (RYCZALT_RATES as readonly number[]).includes(v)
}

/** Odczyt wartości z bazy, także sprzed migracji ('vat', 'kpir'). */
export function normalizeTaxForm(v: unknown): CompanyTaxForm {
  if (isCompanyTaxForm(v)) return v
  return 'not_set'
}

/** Rozpoznanie formy prawnej po nazwie (np. po pobraniu danych z rejestru). Zwraca null, gdy nie wiadomo. */
export function guessLegalForm(name: string | null | undefined): LegalForm | null {
  const n = (name || '').toLowerCase()
  if (!n) return null
  if (/sp\.?\s*z\s*o\.?\s*o|spółka z ograniczoną/.test(n)) return 'spolka_zoo'
  if (/prosta spółka akcyjna|\bp\.?s\.?a\.?$/.test(n)) return 'prosta_spolka_akcyjna'
  if (/komandytowo-akcyjna|\bs\.?k\.?a\.?$/.test(n)) return 'spolka_komandytowo_akcyjna'
  if (/spółka komandytowa|sp\.\s*k\.?$|\bsp\.?k\.?$/.test(n)) return 'spolka_komandytowa'
  if (/spółka akcyjna|\bs\.a\.?$|\bsa$/.test(n)) return 'spolka_akcyjna'
  if (/spółka jawna|sp\.\s*j\.?$|\bsp\.?j\.?$/.test(n)) return 'spolka_jawna'
  if (/spółka partnerska|sp\.\s*p\.?$|\bsp\.?p\.?$/.test(n)) return 'spolka_partnerska'
  if (/spółka cywilna|\bs\.\s*c\.?$|\bs\.c\.?$/.test(n)) return 'spolka_cywilna'
  return null
}

/** Mapowanie formy prawnej z GUS (pole FormaPrawna / opis) na naszą wartość. */
export function legalFormFromGus(text: string | null | undefined): LegalForm | null {
  const t = (text || '').toLowerCase()
  if (!t) return null
  if (t.includes('osoba fizyczna') || t.includes('osoby fizyczne prowadzące')) return 'jdg'
  return guessLegalForm(t)
}

/**
 * Walidacja pól podatkowych z żądania API. Pola undefined są pomijane (nie zmieniamy ich),
 * null czyści wartość. Zwraca pola gotowe do zapisu w companies albo komunikat błędu.
 */
export function parseTaxFields(input: {
  legalForm?: unknown
  taxForm?: unknown
  ryczaltRate?: unknown
  accountingRecords?: unknown
}): { fields: Record<string, unknown>; error?: string } {
  const fields: Record<string, unknown> = {}

  if (input.legalForm !== undefined) {
    if (input.legalForm !== null && input.legalForm !== '' && !isLegalForm(input.legalForm)) {
      return { fields, error: 'Nieznana forma prawna' }
    }
    fields.legal_form = input.legalForm || null
  }

  if (input.taxForm !== undefined) {
    // Stare wartości z poprzedniej wersji formularza.
    const raw = input.taxForm === 'vat' || input.taxForm === 'kpir' || input.taxForm == null ? 'not_set' : input.taxForm
    if (!isCompanyTaxForm(raw)) return { fields, error: 'Nieznana forma opodatkowania' }
    const legal = fields.legal_form as LegalForm | null | undefined
    if (raw !== 'not_set' && legal && !taxFormsFor(legal).includes(raw)) {
      return { fields, error: `Forma „${COMPANY_TAX_FORM_LABELS[raw]}” nie jest dostępna dla: ${LEGAL_FORM_LABELS[legal]}` }
    }
    fields.tax_form = raw
    if (raw !== 'ryczalt') fields.ryczalt_rate = null
    if (input.taxForm === 'kpir' && input.accountingRecords === undefined) fields.accounting_records = 'kpir'
  }

  if (input.ryczaltRate !== undefined && fields.ryczalt_rate === undefined) {
    const rate = input.ryczaltRate === null || input.ryczaltRate === '' ? null : Number(input.ryczaltRate)
    if (rate !== null && !isRyczaltRate(rate)) return { fields, error: 'Nieprawidłowa stawka ryczałtu' }
    fields.ryczalt_rate = rate
  }

  if (input.accountingRecords !== undefined) {
    if (input.accountingRecords !== null && input.accountingRecords !== '' && !isAccountingRecords(input.accountingRecords)) {
      return { fields, error: 'Nieznana forma ewidencji' }
    }
    fields.accounting_records = input.accountingRecords || null
  }

  return { fields }
}
