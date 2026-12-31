/**
 * Jeden model treści faktury (przegląd architektury A3-05): pozycje, sumy VAT, terminy, kurs, strony.
 * Konsumenci (JPK, kursy walut, terminy płatności, podział na projekty, PKD, kopia faktury) czytają ten model,
 * a nie XML. Każdy format ma swój adapter (dziś FA(2)/FA(3) z KSeF: fa3.ts); nowy format = nowy adapter.
 */

export interface DocParty {
  nip?: string
  name?: string
  idOther?: string
  address1?: string
  address2?: string
  country?: string
  email?: string
  phone?: string
  role?: string
}

export interface DocLine {
  no: string
  name: string
  unit?: string
  qty?: string
  unitNet?: string
  unitGross?: string
  discount?: string
  net?: string
  gross?: string
  rate?: string
  /** Faktura korygująca: wiersz ze stanem sprzed korekty (StanPrzed = 1). */
  before?: boolean
  /** Kod GTU pozycji (JPK), np. GTU_12 */
  gtu?: string
}

export interface DocVatRow {
  rate: string
  net: number
  vat: number
}

export type InvoiceDocFormat = 'fa3'

/** Suma jednej grupy stawek (FA: P_13_x netto, P_14_x VAT, P_14_xW VAT w walucie krajowej). */
export interface DocVatSum {
  net: number
  vat: number
  /** VAT w walucie krajowej podany w dokumencie (faktura walutowa); null, gdy dokument go nie podaje */
  vatHome: number | null
}

export interface InvoiceDoc {
  /** Format źródłowy: FA(2)/FA(3) z KSeF; kolejne (UBL/Peppol) dochodzą jako adaptery w lib/invoice-doc */
  format: InvoiceDocFormat
  formCode?: string
  createdAt?: string
  kind?: string
  number?: string
  issueDate?: string
  issuePlace?: string
  saleDate?: string
  salePeriod?: { from?: string; to?: string }
  currency: string
  seller: DocParty
  buyer: DocParty
  others: DocParty[]
  lines: DocLine[]
  vatRows: DocVatRow[]
  totalGross?: number
  payment?: {
    paid?: boolean
    paidDate?: string
    /** Zapłaty częściowe (ZnacznikZaplatyCzesciowej) */
    partial?: { amount: number; date?: string }[]
    dueDates: string[]
    method?: string
    accounts: { number?: string; bank?: string }[]
  }
  notes: string[]
  /** Numery dokumentów magazynowych WZ, na podstawie których wystawiono fakturę (Fa/WZ) */
  wz: string[]
  footer?: string
  registries?: { krs?: string; regon?: string; bdo?: string }
  correction?: { reason?: string; originalNumbers: string[] }
  /** Sumy wg grup stawek (klucze jak w FA: '1' 23/22%, '2' 8/7%, '3' 5%, '4' taksówki, '5' OSS, '6_1'…'11'); tylko grupy obecne w dokumencie */
  sums: Record<string, DocVatSum>
  /** Kurs waluty podany w dokumencie (FA: KursWalutyZ, inaczej KursWaluty pierwszej pozycji); null, gdy brak */
  fxRate: number | null
  /** Identyfikatory nabywcy spoza NIP: kraj identyfikatora, kod kraju UE + numer VAT UE, inny numer */
  buyerIds: { idCountry?: string; euCode?: string; euVat?: string; otherId?: string }
  /** Identyfikatory sprzedawcy z UE (kod kraju UE + numer VAT UE) */
  sellerIds: { euCode?: string; euVat?: string }
  /** Adnotacje faktury */
  annotations: {
    splitPayment: boolean
    cashMethod: boolean
    selfBilling: boolean
    margin: boolean
    /** Odwrotne obciążenie (FA: Adnotacje/P_18 = 1) */
    reverseCharge: boolean
    /** Podstawa zwolnienia z VAT: przepis ustawy, dyrektywy albo inna */
    exemption: { type: 'ustawa' | 'dyrektywa' | 'inna'; basis: string | null }
  }
}
