/**
 * Umowy firmy (Moje dokumenty → Umowy): kategorie i wspólne typy dla ekranu i API.
 * Wpisy z „Umowy” są w tabeli company_contracts; umowy z projektów, z Kadr i leasingi
 * pokazujemy z ich własnych tabel (bez kopiowania), z linkiem do miejsca, gdzie się je edytuje.
 */

export const CONTRACT_CATEGORIES = [
  { key: 'lease', label: 'Najem i leasing', hint: 'Najem lokalu, biura, magazynu, sprzętu; leasingi z „Leasingi”' },
  {
    key: 'client',
    label: 'Umowy z klientami',
    hint: 'Umowy sprzedaży i zlecenia od klientów, także umowy z projektów',
  },
  {
    key: 'supplier',
    label: 'Dostawcy i media',
    hint: 'Prąd, woda, gaz, śmieci, telefon, internet, ubezpieczenia, stali dostawcy',
  },
  { key: 'employee', label: 'Umowy z pracownikami', hint: 'Umowy z Kadr (o pracę, zlecenia, o dzieło, B2B)' },
  {
    key: 'own',
    label: 'Dokumenty własne',
    hint: 'Umowa spółki, KRS, regulaminy, pełnomocnictwa, inne dokumenty firmy',
  },
  { key: 'other', label: 'Inne', hint: 'Wszystko, co nie pasuje do pozostałych kategorii' },
] as const

export type ContractCategory = (typeof CONTRACT_CATEGORIES)[number]['key']
/** Kategorie, które można wybrać przy umowie dodanej w „Umowy” (pracownicy są tylko z Kadr). */
export type OwnContractCategory = Exclude<ContractCategory, 'employee'>
export const OWN_CATEGORY_KEYS: OwnContractCategory[] = ['lease', 'client', 'supplier', 'own', 'other']

export const categoryLabel = (c: string | null | undefined) =>
  c === 'policy' ? 'Polisy' : (CONTRACT_CATEGORIES.find(x => x.key === c)?.label ?? 'Inne')

export const UTILITIES = [
  { key: 'power', label: 'Prąd' },
  { key: 'water', label: 'Woda i ścieki' },
  { key: 'gas', label: 'Gaz' },
  { key: 'heating', label: 'Ogrzewanie' },
  { key: 'waste', label: 'Śmieci' },
  { key: 'phone', label: 'Telefon' },
  { key: 'internet', label: 'Internet' },
  { key: 'insurance', label: 'Ubezpieczenie' },
  { key: 'other', label: 'Inne' },
] as const
export type Utility = (typeof UTILITIES)[number]['key']
export const utilityLabel = (u: string | null | undefined) => UTILITIES.find(x => x.key === u)?.label ?? null

export const PERIODS = [
  { key: 'once', label: 'jednorazowo' },
  { key: 'month', label: 'miesięcznie' },
  { key: 'quarter', label: 'kwartalnie' },
  { key: 'year', label: 'rocznie' },
] as const
export type AmountPeriod = (typeof PERIODS)[number]['key']
export const periodLabel = (p: string | null | undefined) => PERIODS.find(x => x.key === p)?.label ?? null

/** Skąd pochodzi umowa na liście. */
export type ContractSource = 'own' | 'project' | 'hr' | 'hr_employment' | 'lease' | 'policy' | 'document'
export const SOURCE_LABELS: Record<ContractSource, string> = {
  own: 'Umowy',
  project: 'Projekt',
  hr: 'Kadry',
  hr_employment: 'Kadry',
  lease: 'Leasingi',
  policy: 'Moje polisy',
  document: 'Moje dokumenty',
}

/** Jeden wiersz listy „Umowy” – bez względu na to, gdzie umowa jest zapisana. */
export interface ContractRow {
  id: string
  source: ContractSource
  /** Kategoria umów, 'policy' (Polisy) albo własna teczka 'f:<uuid>'. */
  category: ContractCategory | 'policy' | `f:${string}`
  utility: Utility | null
  title: string
  counterparty_name: string | null
  counterparty_nip: string | null
  contract_number: string | null
  contract_date: string | null
  valid_from: string | null
  valid_to: string | null
  amount: number | null
  amount_period: AmountPeriod | null
  project_id: string | null
  project_name: string | null
  notes: string | null
  file_name: string | null
  has_file: boolean
  /** Gdzie umowę się edytuje (dla umów spoza „Umowy”). */
  href: string | null
  created_at: string | null
  /** Bezpośredni adres pliku (dokumenty z „Moje dokumenty”). */
  file_url?: string | null
  /** Dokumenty z „Moje dokumenty” przypięte do tej umowy. */
  documents?: { id: string; file_name: string; file_url: string | null }[]
}

/** Ile dni do końca umowy (ujemne = po terminie); null = bez daty końca. */
export function daysToEnd(validTo: string | null | undefined, today: string): number | null {
  if (!validTo) return null
  return Math.round((Date.parse(validTo + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 86_400_000)
}
