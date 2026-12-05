import { XMLParser } from 'fast-xml-parser'

/**
 * Odczyt e-faktury KSeF (struktura FA(2)/FA(3)) do prostego obiektu,
 * z którego budujemy wizualizację do druku/PDF. Działa w przeglądarce i na serwerze.
 */

export interface FaParty {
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

export interface FaLine {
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
}

export interface FaVatRow {
  rate: string
  net: number
  vat: number
}

export interface FaInvoice {
  formCode?: string
  createdAt?: string
  kind?: string
  number?: string
  issueDate?: string
  issuePlace?: string
  saleDate?: string
  salePeriod?: { from?: string; to?: string }
  currency: string
  seller: FaParty
  buyer: FaParty
  others: FaParty[]
  lines: FaLine[]
  vatRows: FaVatRow[]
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
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

const arr = <T,>(v: T | T[] | undefined | null): T[] => (v == null ? [] : Array.isArray(v) ? v : [v])
const str = (v: Any): string | undefined => (v == null || v === '' ? undefined : String(v))
const num = (v: Any): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const PAYMENT_METHODS: Record<string, string> = {
  '1': 'gotówka',
  '2': 'karta',
  '3': 'bon',
  '4': 'czek',
  '5': 'kredyt',
  '6': 'przelew',
  '7': 'płatność mobilna',
}

const KIND_LABELS: Record<string, string> = {
  VAT: 'Faktura VAT',
  KOR: 'Faktura korygująca',
  ZAL: 'Faktura zaliczkowa',
  ROZ: 'Faktura rozliczeniowa',
  UPR: 'Faktura uproszczona',
  KOR_ZAL: 'Korekta faktury zaliczkowej',
  KOR_ROZ: 'Korekta faktury rozliczeniowej',
}

export function kindLabel(kind?: string) {
  return (kind && KIND_LABELS[kind]) || 'Faktura'
}

const ROLE_LABELS: Record<string, string> = {
  '1': 'Faktor',
  '2': 'Odbiorca',
  '3': 'Podmiot pierwotny',
  '4': 'Dodatkowy nabywca',
  '5': 'Wystawca faktury',
  '6': 'Dokonujący płatności',
  '7': 'JST – wystawca',
  '8': 'JST – odbiorca',
  '9': 'Członek grupy VAT – wystawca',
  '10': 'Członek grupy VAT – odbiorca',
  '11': 'Pracownik',
}

function party(p: Any): FaParty {
  if (!p) return {}
  const id = p.DaneIdentyfikacyjne ?? {}
  const adr = p.Adres ?? {}
  const contact = arr(p.DaneKontaktowe)[0] ?? {}
  return {
    nip: str(id.NIP),
    name: str(id.Nazwa),
    idOther: str(id.NrVatUE) ? `${str(id.KodUE) ?? ''}${str(id.NrVatUE)}` : str(id.NrID),
    address1: str(adr.AdresL1),
    address2: str(adr.AdresL2),
    country: str(adr.KodKraju),
    email: str(contact.Email),
    phone: str(contact.Telefon),
    role: p.Rola ? ROLE_LABELS[String(p.Rola)] ?? String(p.Rola) : undefined,
  }
}

const VAT_FIELDS: Array<[string, string, string]> = [
  ['P_13_1', 'P_14_1', '23% / 22%'],
  ['P_13_2', 'P_14_2', '8% / 7%'],
  ['P_13_3', 'P_14_3', '5%'],
  ['P_13_4', 'P_14_4', 'ryczałt taksówki'],
  ['P_13_5', 'P_14_5', 'OSS'],
  ['P_13_6_1', '', '0% (kraj)'],
  ['P_13_6_2', '', '0% WDT'],
  ['P_13_6_3', '', '0% eksport'],
  ['P_13_7', '', 'zw.'],
  ['P_13_8', '', 'np. (poza krajem)'],
  ['P_13_9', '', 'np. (art. 100 ust. 1 pkt 4)'],
  ['P_13_10', '', 'odwrotne obciążenie'],
  ['P_13_11', '', 'marża'],
]

export function parseFaXml(xml: string): FaInvoice {
  const parser = new XMLParser({
    ignoreAttributes: false,
    removeNSPrefix: true,
    parseTagValue: false,
    trimValues: true,
  })
  const doc = parser.parse(xml)
  const f = doc.Faktura ?? doc
  const fa = f.Fa ?? {}
  const hdr = f.Naglowek ?? {}

  const lines: FaLine[] = arr(fa.FaWiersz).map((w: Any, i: number) => ({
    no: str(w.NrWierszaFa) ?? String(i + 1),
    name: str(w.P_7) ?? '',
    unit: str(w.P_8A),
    qty: str(w.P_8B),
    unitNet: str(w.P_9A),
    unitGross: str(w.P_9B),
    discount: str(w.P_10),
    net: str(w.P_11),
    gross: str(w.P_11A),
    rate: str(w.P_12),
    ...(String(w.StanPrzed ?? '') === '1' ? { before: true } : {}),
  }))

  const vatRows: FaVatRow[] = VAT_FIELDS.filter(([n]) => fa[n] != null).map(([n, v, label]) => ({
    rate: label,
    net: num(fa[n]),
    vat: v ? num(fa[v]) : 0,
  }))

  const pay = fa.Platnosc
  const formCode = hdr.KodFormularza
  return {
    formCode: typeof formCode === 'object' ? str(formCode['#text']) : str(formCode),
    createdAt: str(hdr.DataWytworzeniaFa),
    kind: str(fa.RodzajFaktury),
    number: str(fa.P_2),
    issueDate: str(fa.P_1),
    issuePlace: str(fa.P_1M),
    saleDate: str(fa.P_6),
    salePeriod: fa.OkresFa ? { from: str(fa.OkresFa.P_6_Od), to: str(fa.OkresFa.P_6_Do) } : undefined,
    currency: str(fa.KodWaluty) ?? 'PLN',
    seller: party(f.Podmiot1),
    buyer: party(f.Podmiot2),
    others: arr(f.Podmiot3).map(party),
    lines,
    vatRows,
    totalGross: fa.P_15 != null ? num(fa.P_15) : undefined,
    payment: pay
      ? {
          paid: String(pay.Zaplacono) === '1',
          paidDate: str(pay.DataZaplaty),
          partial: arr(pay.ZaplataCzesciowa).map((z: Any) => ({ amount: num(z?.KwotaZaplatyCzesciowej), date: str(z?.DataZaplatyCzesciowej) })),
          dueDates: arr(pay.TerminPlatnosci)
            .map((t: Any) => str(t?.Termin) ?? str(t))
            .filter(Boolean) as string[],
          method: pay.FormaPlatnosci ? PAYMENT_METHODS[String(pay.FormaPlatnosci)] ?? String(pay.FormaPlatnosci) : str(pay.OpisPlatnosci),
          accounts: arr(pay.RachunekBankowy).map((r: Any) => ({ number: str(r.NrRB), bank: str(r.NazwaBanku) })),
        }
      : undefined,
    notes: arr(fa.DodatkowyOpis)
      .map((d: Any) => (d?.Klucz ? `${d.Klucz}: ${d.Wartosc ?? ''}` : str(d)))
      .filter(Boolean) as string[],
    wz: arr(fa.WZ)
      .map((w: Any) => str(w))
      .filter(Boolean) as string[],
    footer: str(arr(f.Stopka?.Informacje)[0]?.StopkaFaktury),
    registries: f.Stopka?.Rejestry
      ? { krs: str(f.Stopka.Rejestry.KRS), regon: str(f.Stopka.Rejestry.REGON), bdo: str(f.Stopka.Rejestry.BDO) }
      : undefined,
    correction:
      fa.PrzyczynaKorekty || fa.DaneFaKorygowanej
        ? {
            reason: str(fa.PrzyczynaKorekty),
            originalNumbers: arr(fa.DaneFaKorygowanej)
              .map((d: Any) => str(d?.NrFaKorygowanej))
              .filter(Boolean) as string[],
          }
        : undefined,
  }
}

/**
 * Link weryfikacyjny KSeF (kod QR I) — wg specyfikacji MF:
 * https://qr.ksef.mf.gov.pl/invoice/{NIP sprzedawcy}/{DD-MM-RRRR data wystawienia}/{SHA-256 pliku, base64url}
 * Format do potwierdzenia z aktualną dokumentacją KSeF 2.0 przed użyciem na wydruku.
 */
export function ksefVerificationUrl(sellerNip?: string | null, issueDate?: string | null, hashBase64?: string | null) {
  if (!sellerNip || !issueDate || !hashBase64) return null
  const [y, m, d] = issueDate.slice(0, 10).split('-')
  if (!y || !m || !d) return null
  const b64url = hashBase64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `https://qr.ksef.mf.gov.pl/invoice/${sellerNip}/${d}-${m}-${y}/${b64url}`
}
