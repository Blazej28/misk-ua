import { XMLParser } from 'fast-xml-parser'
import type { DocLine, DocParty, DocVatRow, DocVatSum, InvoiceDoc } from './types'

/**
 * Adapter e-faktury KSeF (struktura FA(2)/FA(3)) do wspólnego modelu InvoiceDoc.
 * Jedyne miejsce, które zna nazwy pól FA (P_13_x, P_14_xW, KursWalutyZ, Adnotacje…).
 * Działa w przeglądarce i na serwerze.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

const arr = <T>(v: T | T[] | undefined | null): T[] => (v == null ? [] : Array.isArray(v) ? v : [v])
const str = (v: Any): string | undefined => (v == null || v === '' ? undefined : String(v))
const num = (v: Any): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
/** Kwota z XML: toleruje przecinek dziesiętny (spotykany w plikach spoza KSeF) */
const dec = (v: Any): number => {
  const x = parseFloat(String(v ?? '').replace(',', '.'))
  return Number.isFinite(x) ? x : 0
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

function party(p: Any): DocParty {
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
    role: p.Rola ? (ROLE_LABELS[String(p.Rola)] ?? String(p.Rola)) : undefined,
  }
}

const VAT_FIELDS: Array<[string, string, string]> = [
  ['P_13_1', 'P_14_1', '20%'],
  ['P_13_2', 'P_14_2', '14%'],
  ['P_13_3', 'P_14_3', '7%'],
  ['P_13_4', 'P_14_4', 'ryczałt taksówki'],
  ['P_13_5', 'P_14_5', 'OSS'],
  ['P_13_6_1', '', '0% (kraj)'],
  ['P_13_6_2', '', '0% WDT'],
  ['P_13_6_3', '', '0% eksport'],
  ['P_13_7', '', 'без ПДВ'],
  ['P_13_8', '', 'не об’єкт ПДВ'],
  ['P_13_9', '', 'np. (art. 100 ust. 1 pkt 4)'],
  ['P_13_10', '', 'odwrotne obciążenie'],
  ['P_13_11', '', 'marża'],
]

/** Grupy stawek FA w kolejności pól P_13_x */
export const SUM_GROUPS = ['1', '2', '3', '4', '5', '6_1', '6_2', '6_3', '7', '8', '9', '10', '11'] as const
/** Grupy z podatkiem (mają P_14_x i, w fakturze walutowej, P_14_xW) */
export const TAXED_GROUPS = ['1', '2', '3', '4', '5'] as const

const parser = () =>
  new XMLParser({
    ignoreAttributes: false,
    removeNSPrefix: true,
    parseTagValue: false,
    trimValues: true,
  })

/** Rozpoznanie formatu bez pełnego odczytu: e-faktura FA ma korzeń <Faktura> z elementem <Fa>. */
export function isFa3(raw: Any): boolean {
  return !!raw?.Faktura?.Fa
}

/** Odczyt sparsowanego drzewa FA do InvoiceDoc (korzeń Faktura albo samo drzewo). */
export function fa3FromTree(raw: Any): InvoiceDoc {
  const f = raw?.Faktura ?? raw ?? {}
  const fa = f.Fa ?? {}
  const hdr = f.Naglowek ?? {}

  const lines: DocLine[] = arr(fa.FaWiersz).map((w: Any, i: number) => ({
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
    ...(str(w.GTU) ? { gtu: str(w.GTU) } : {}),
  }))

  const vatRows: DocVatRow[] = VAT_FIELDS.filter(([n]) => fa[n] != null).map(([n, v, label]) => ({
    rate: label,
    net: num(fa[n]),
    vat: v ? num(fa[v]) : 0,
  }))

  const sums: Record<string, DocVatSum> = {}
  for (const g of SUM_GROUPS) {
    if (fa[`P_13_${g}`] === undefined) continue
    const taxed = (TAXED_GROUPS as readonly string[]).includes(g)
    sums[g] = {
      net: dec(fa[`P_13_${g}`]),
      vat: taxed ? dec(fa[`P_14_${g}`]) : 0,
      vatHome: taxed && fa[`P_14_${g}W`] !== undefined ? dec(fa[`P_14_${g}W`]) : null,
    }
  }
  const fxRate = dec(fa.KursWalutyZ) || dec(arr(fa.FaWiersz)[0]?.KursWaluty) || null

  const buyerId = f.Podmiot2?.DaneIdentyfikacyjne ?? {}
  const sellerId = f.Podmiot1?.DaneIdentyfikacyjne ?? {}
  const ann = fa.Adnotacje ?? {}
  const zw = ann.Zwolnienie ?? {}

  const pay = fa.Platnosc
  const formCode = hdr.KodFormularza
  return {
    format: 'fa3',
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
          partial: arr(pay.ZaplataCzesciowa).map((z: Any) => ({
            amount: num(z?.KwotaZaplatyCzesciowej),
            date: str(z?.DataZaplatyCzesciowej),
          })),
          dueDates: arr(pay.TerminPlatnosci)
            .map((t: Any) => str(t?.Termin) ?? str(t))
            .filter(Boolean) as string[],
          method: pay.FormaPlatnosci
            ? (PAYMENT_METHODS[String(pay.FormaPlatnosci)] ?? String(pay.FormaPlatnosci))
            : str(pay.OpisPlatnosci),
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
    sums,
    fxRate,
    buyerIds: {
      idCountry: str(buyerId.KodKraju),
      euCode: str(buyerId.KodUE),
      euVat: str(buyerId.NrVatUE),
      otherId: str(buyerId.NrID),
    },
    sellerIds: { euCode: str(sellerId.KodUE), euVat: str(sellerId.NrVatUE) },
    annotations: {
      splitPayment: String(ann.P_18A ?? '') === '1',
      cashMethod: String(ann.P_16 ?? '') === '1',
      selfBilling: String(ann.P_17 ?? '') === '1',
      margin: String(ann.PMarzy?.P_PMarzy ?? '') === '1',
      reverseCharge: String(ann.P_18 ?? '') === '1',
      exemption: {
        type: zw.P_19B ? 'dyrektywa' : zw.P_19C ? 'inna' : 'ustawa',
        basis: str(zw.P_19A ?? zw.P_19B ?? zw.P_19C) ?? null,
      },
    },
  }
}

/** Odczyt XML FA(2)/FA(3). Zachowanie jak dawne parseFaXml: brak korzenia Faktura = drzewo czytane wprost. */
export function parseFa3(xml: string): InvoiceDoc {
  return fa3FromTree(parser().parse(xml))
}

export { parser as fa3Parser }
