import { APP_TIME_ZONE, DEFAULT_VAT_RATE } from '@/lib/country'
import { type CalcFrom } from '@/lib/invoicing/calc'
import { type AdvanceRef, type SalesInvoiceItem, type SalesInvoiceListRow } from '@/components/invoicing/api'
import type { InvoiceSource } from '@/lib/modules/invoice-source'
import type { ThirdParty } from '@/lib/invoicing/third-parties'
import {
  MISTAKE_REASON,
  NIP_FIX_REASON,
  PRICE_MISTAKE_REASON,
  QUANTITY_MISTAKE_REASON,
  RATE_MISTAKE_REASON,
} from '@/lib/invoicing/nip-fix'

/** Edytor faktury sprzedaży: typy formularza, pusta pozycja, projekt w uwagach (bez Reacta). */

export const daysFrom = (a: string, b: string) =>
  Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86_400_000)

export interface Settings {
  default_payment_days: number
  default_payment_method: string
  default_place_of_issue: string | null
  default_calc_from: CalcFrom
  default_notes: string | null
  invoice_language?: string | null
}
export interface BankAccount {
  id: string
  name: string | null
  account_number: string
  bank_name: string | null
  currency: string
  is_default: boolean
}
export interface Product {
  id: string
  name: string
  unit: string
  net_price: number
  vat_rate: string
  pkwiu: string | null
  gtu: string | null
  currency: string
  category?: string | null
  description?: string | null
  department_id?: string | null
}

export type Form = {
  issue_date: string
  sale_date: string
  due_date: string
  place_of_issue: string
  contract_number: string
  contract_date: string
  order_number: string
  order_date: string
  buyer_eori: string
  third_parties: ThirdParty[]
  payment_method: string
  payment_status: 'unpaid' | 'paid'
  bank_account_id: string
  currency: string
  exchange_rate: string
  exchange_rate_date: string
  exchange_rate_table: string
  /** Skąd kurs: 'nbp' (pobrany), 'manual' (wpisany), 'original' (korekta) */
  exchange_rate_source: string
  /** Sprzedaż zagraniczna: rodzaj transakcji i wynik VIES (foreign-trade-panel.tsx) */
  transaction_type: string
  vies_status: string
  vies_checked_at: string
  vies_request_id: string
  vies_name: string
  vies_address: string
  vies_sig: string
  calc_from: CalcFrom
  buyer_id_type: 'NIP' | 'UE' | 'OTHER' | 'NONE'
  buyer_nip: string
  buyer_eu_code: string
  buyer_tax_id: string
  buyer_name: string
  buyer_address: string
  buyer_postal_code: string
  buyer_city: string
  buyer_country: string
  buyer_email: string
  exemption_type: string
  exemption_basis: string
  split_payment: boolean
  /** Link „Zapłać” i kod QR do przelewu na fakturze */
  payment_link: boolean
  cash_method: boolean
  self_billing: boolean
  margin_procedure: string
  /** Procedura OSS: 'services' (usługi) albo 'goods' (towary wysyłane do konsumenta) */
  oss_supply: string
  notes: string
  correction_type: 'amount' | 'non_amount'
  correction_reason: string
  /** Seria numeracji (wzór); pusty = główna */
  number_pattern: string
  /** Język faktury: 'pl', 'en', 'de' albo dwujęzyczna 'pl-de' / 'pl-en' / 'pl-cs' */
  doc_language: string
}

/** Dzisiejsza data w kraju wersji: w UTC między północą a 1:00 (latem 2:00) byłby jeszcze wczorajszy dzień. */
export const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: APP_TIME_ZONE })
/** Najczęstsze przyczyny korekty: jedno kliknięcie ustawia przyczynę, rodzaj i (przy zwrocie) pozycje. */
/** Wybór na początku korekty: co użytkownik chce zrobić z fakturą. */
export type CorrectionMode = 'zero' | 'amount' | 'data'
export const CORRECTION_MODES: { key: CorrectionMode; label: string; hint: string }[] = [
  { key: 'zero', label: 'Do zera', hint: 'Faktura wystawiona pomyłkowo albo na zły NIP. Razem z korektą daje 0 грн.' },
  { key: 'amount', label: 'Zmiana kwoty', hint: 'Rabat, zwrot części, zła cena, ilość albo stawka VAT.' },
  { key: 'data', label: 'Zmiana danych lub opisu', hint: 'Nazwa, adres albo nazwa pozycji. Kwoty bez zmian.' },
]
export const CORRECTION_PRESETS: { label: string; reason: string; type: 'amount' | 'non_amount'; zero?: boolean }[] = [
  { label: 'Wystawiona pomyłkowo', reason: MISTAKE_REASON, type: 'amount', zero: true },
  { label: 'Zwrot całości', reason: 'Zwrot całości towaru/usługi', type: 'amount', zero: true },
  { label: 'Zwrot części', reason: 'Zwrot części towaru', type: 'amount' },
  { label: 'Rabat', reason: 'Rabat udzielony po wystawieniu faktury', type: 'amount' },
  { label: 'Błędna cena', reason: PRICE_MISTAKE_REASON, type: 'amount' },
  { label: 'Błędna ilość', reason: QUANTITY_MISTAKE_REASON, type: 'amount' },
  { label: 'Błędna stawka VAT', reason: RATE_MISTAKE_REASON, type: 'amount' },
  { label: 'Nazwa / adres nabywcy', reason: 'Pomyłka w nazwie lub adresie nabywcy', type: 'non_amount' },
  { label: 'Błędny NIP nabywcy', reason: NIP_FIX_REASON, type: 'amount', zero: true },
]

export const emptyItem = (): SalesInvoiceItem => ({
  name: '',
  unit: 'szt.',
  quantity: '1',
  unit_price: '',
  discount_pct: '0',
  vat_rate: DEFAULT_VAT_RATE,
})
export const s = (v: unknown) => (v === null || v === undefined ? '' : String(v))

export interface ProjectOption {
  id: string
  name: string
  contract_number: string | null
  status: string
}
export const PROJECT_LINE = /^Projekt: .*$/m
/** Uwagi z wpisem „Projekt: …” (zastępuje poprzedni wpis albo go usuwa). */
export function notesWithProject(notes: string, project: ProjectOption | null) {
  const line = project
    ? `Projekt: ${project.name}${project.contract_number ? ` (umowa ${project.contract_number})` : ''}`
    : ''
  if (PROJECT_LINE.test(notes)) {
    return notes
      .replace(PROJECT_LINE, line)
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  }
  if (!line) return notes
  return notes.trim() ? `${notes.trimEnd()}\n${line}` : line
}

export interface InvoiceEditorProps {
  companyId: string
  /** Edycja istniejącej faktury */
  invoiceId?: string
  /** Nowa korekta tej faktury */
  correctId?: string
  /** correctId wskazuje fakturę sprzedaży pobraną z KSeF (id albo numer KSeF) */
  correctFromKsef?: boolean
  /** Rodzaj nowej faktury (VAT, ZAL – zaliczkowa, ROZ – końcowa) */
  initialKind?: string
  /** Faktura końcowa do tej zaliczki: kopiuje nabywcę i zamówienie */
  fromAdvanceId?: string
  /** Nowa faktura dla nabywcy o tym NIP (np. abonament z „Rozliczeń aplikacji”) */
  initialBuyerNip?: string
  /** Nowa faktura z oferty albo z jednej lub kilku видаткових накладних (identyfikatory po przecinku): kopiuje nabywcę, pozycje i projekt */
  fromOfferId?: string
  /** „Wystaw ponownie”: nowy szkic z nabywcą, pozycjami i ustawieniami tej faktury (daty dzisiejsze) */
  copyFromId?: string
  /** copyFromId wskazuje fakturę sprzedaży pobraną z KSeF (wystawioną poza aplikacją) */
  copyFromKsef?: boolean
  /** Korekta: od razu „Błędny NIP nabywcy” (korekta do zera) */
  nipFix?: boolean
  /** Kopia w miejsce faktury z błędnym NIP: data sprzedaży i kurs jak w oryginale, nabywca do wpisania od nowa */
  replaceBuyer?: boolean
  /** Faktura z opłat Przechowalni opon (identyfikatory opłat po przecinku): nabywca i pozycje brutto */
  fromTireChargeIds?: string
  /** Faktura z modułu branżowego (np. zlecenie serwisowe): źródło i identyfikatory po przecinku */
  fromModule?: { source: InvoiceSource; ids: string }
  /** Faktura biura za obsługę klienta (Fakturowanie biura): pozycje wyliczone za miesiąc z cennika klienta */
  fromOfficeService?: { clientId: string; month?: string }
}

export type AdvanceRow = SalesInvoiceListRow & {
  vat_breakdown: AdvanceRef['vat_breakdown']
  order_total: number | null
}
