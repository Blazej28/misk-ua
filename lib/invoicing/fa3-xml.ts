import { getVatRate, ossPercent } from './vat'
import { cleanNip, cleanAccount } from './validators'
import { thirdPartyErrors, type ThirdParty } from './third-parties'
import { customerNotes } from './internal-notes'
import { classifyTransaction } from './foreign-trade'
import { FT_ANNOTATIONS, FT_RATE_SOURCE } from './foreign-trade-country'
import { xmlEscape } from '@/lib/xml-text'
import { isCorrectionKind } from './kinds'
import { amountBeforeCorrection } from './advances-core'

/**
 * Generowanie e-faktury w strukturze FA(3) (schemat 1-0E, przestrzeń nazw
 * http://crd.gov.pl/wzor/2025/06/25/13775/) z faktury zapisanej w sales_invoices.
 * Kolejność elementów zgodna z XSD (sprawdzana testowo przez xmllint).
 */

export const FA3_NAMESPACE = 'http://crd.gov.pl/wzor/2025/06/25/13775/'
export const FA3_SYSTEM_CODE = 'FA (3)'
export const FA3_SCHEMA_VERSION = '1-0E'

export interface Fa3Seller {
  name?: string
  nip?: string
  address?: string
  postal_code?: string
  city?: string
  country?: string
  email?: string | null
  phone?: string | null
  /** Numer rejestrowy BDO (9 cyfr) — trafia do Stopka/Rejestry/BDO */
  bdo?: string | null
  /** Numer EORI sprzedawcy (Podmiot1/NrEORI) */
  eori?: string | null
}

export interface Fa3Item {
  is_before?: boolean
  name: string
  pkwiu?: string | null
  gtu?: string | null
  unit?: string | null
  quantity: number | string
  unit_price: number | string
  discount_pct?: number | string
  vat_rate: string
  net: number | string
  vat: number | string
  gross: number | string
}

export interface Fa3Invoice {
  kind: string
  number: string | null
  issue_date: string
  sale_date?: string | null
  place_of_issue?: string | null
  due_date?: string | null
  payment_method: string
  payment_status?: string
  bank_account?: string | null
  currency: string
  exchange_rate?: number | string | null
  calc_from: 'net' | 'gross'
  seller: Fa3Seller
  buyer_id_type: 'NIP' | 'UE' | 'OTHER' | 'NONE'
  buyer_nip?: string | null
  buyer_eu_code?: string | null
  buyer_tax_id?: string | null
  buyer_name?: string | null
  buyer_address?: string | null
  buyer_postal_code?: string | null
  buyer_city?: string | null
  buyer_country?: string | null
  buyer_email?: string | null
  gross_total: number | string
  vat_breakdown: { rate: string; net: number; vat: number; gross: number; vat_pln?: number }[]
  exemption_type?: string | null
  exemption_basis?: string | null
  split_payment?: boolean
  reverse_charge?: boolean
  cash_method?: boolean
  self_billing?: boolean
  margin_procedure?: string | null
  notes?: string | null
  corrected_number?: string | null
  corrected_issue_date?: string | null
  corrected_ksef_number?: string | null
  correction_reason?: string | null
  /** ZAL/ROZ: wartość brutto zamówienia */
  order_total?: number | string | null
  /** ROZ: rozliczane faktury zaliczkowe */
  advance_invoices?:
    { number: string | null; ksef_number: string | null; gross_total?: number | string | null }[] | null
  /** Warunki transakcji: umowa i zamówienie (Fa/WarunkiTransakcji) */
  contract_number?: string | null
  contract_date?: string | null
  order_number?: string | null
  order_date?: string | null
  /** Numer EORI nabywcy (Podmiot2/NrEORI) */
  buyer_eori?: string | null
  /** Podmioty trzecie (Podmiot3): odbiorca, JST, członek grupy VAT, płatnik… */
  third_parties?: ThirdParty[] | null
  /** KOR: dane nabywcy z faktury korygowanej (Fa/Podmiot2K) – gdy korekta zmienia nazwę lub adres nabywcy */
  corrected_buyer?: CorrectedBuyer | null
  /** Numery dokumentów WZ, z których wystawiono fakturę (Fa/WZ, najwyżej 1000) */
  wz_numbers?: string[] | null
  /** Sprzedaż zagraniczna (foreign-trade.ts): rodzaj transakcji, VIES i źródło kursu – do Fa/DodatkowyOpis */
  transaction_type?: string | null
  vies_status?: string | null
  vies_request_id?: string | null
  vies_checked_at?: string | null
  exchange_rate_date?: string | null
  exchange_rate_table?: string | null
  exchange_rate_source?: string | null
}

/**
 * Fa/DodatkowyOpis (klucz – wartość, najwyżej 256 znaków): adnotacja rodzaju transakcji (WDT, eksport, art. 28b),
 * numer konsultacji VIES i źródło kursu waluty – widoczne w wizualizacji KSeF u nabywcy.
 */
export function foreignTradeDescriptions(inv: Fa3Invoice, items: Fa3Item[]): { key: string; value: string }[] {
  const out: { key: string; value: string }[] = []
  if (inv.transaction_type) {
    const cls = classifyTransaction({
      ...inv,
      items: items.filter(i => !i.is_before).map(i => ({ vat_rate: getVatRate(i.vat_rate).code })),
    })
    for (const a of cls.annotations) if (a !== FT_ANNOTATIONS.reverse) out.push({ key: 'Adnotacja', value: a })
  }
  if (inv.buyer_id_type === 'UE' && inv.vies_status === 'valid')
    out.push({
      key: 'Weryfikacja VIES',
      value: `Numer VAT UE nabywcy aktywny${inv.vies_request_id ? `, nr konsultacji ${inv.vies_request_id}` : ''}${inv.vies_checked_at ? `, ${String(inv.vies_checked_at).slice(0, 10)}` : ''}`,
    })
  if (inv.currency !== 'PLN' && Number(inv.exchange_rate)) {
    const src =
      inv.exchange_rate_source === 'manual'
        ? 'kurs wpisany ręcznie'
        : inv.exchange_rate_source === 'original'
          ? 'kurs z faktury pierwotnej'
          : `kurs średni ${FT_RATE_SOURCE.short}${inv.exchange_rate_table ? ` ${inv.exchange_rate_table}` : ''}${inv.exchange_rate_date ? ` z ${inv.exchange_rate_date}` : ''}`
    out.push({ key: 'Kurs waluty', value: `1 ${inv.currency} = ${inv.exchange_rate} PLN (${src})` })
  }
  return out.map(d => ({ key: d.key.slice(0, 256), value: d.value.slice(0, 256) }))
}

/** Nabywca z faktury korygowanej (te same pola co na fakturze). */
export type CorrectedBuyer = Pick<
  Fa3Invoice,
  | 'buyer_id_type'
  | 'buyer_nip'
  | 'buyer_eu_code'
  | 'buyer_tax_id'
  | 'buyer_name'
  | 'buyer_address'
  | 'buyer_postal_code'
  | 'buyer_city'
  | 'buyer_country'
>

const norm = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim().toLowerCase()

/** Numer identyfikujący nabywcę (NIP / VAT UE / inny) – tego KSeF nie pozwala skorygować. */
export function buyerKey(b: CorrectedBuyer): string {
  if (b.buyer_id_type === 'NIP') return 'NIP:' + cleanNip(b.buyer_nip)
  if (b.buyer_id_type === 'UE')
    return 'UE:' + (b.buyer_eu_code ?? '').toUpperCase() + (b.buyer_tax_id ?? '').replace(/\s/g, '').toUpperCase()
  if (b.buyer_id_type === 'OTHER') return 'ID:' + (b.buyer_tax_id ?? '').trim().toUpperCase()
  return 'BRAK'
}

/** Czy korekta zmienia nazwę lub adres nabywcy (wtedy w XML jest Podmiot2K z danymi sprzed korekty). */
export function buyerDataChanged(now: CorrectedBuyer, before: CorrectedBuyer): boolean {
  return (
    norm(now.buyer_name) !== norm(before.buyer_name) ||
    norm(now.buyer_address) !== norm(before.buyer_address) ||
    norm(now.buyer_postal_code) !== norm(before.buyer_postal_code) ||
    norm(now.buyer_city) !== norm(before.buyer_city) ||
    (now.buyer_country || 'PL').toUpperCase() !== (before.buyer_country || 'PL').toUpperCase()
  )
}

const esc = xmlEscape

/** Kwota z 2 miejscami po przecinku (TKwotowy: bez wiodących zer, z minusem). */
export function amt(v: number | string | null | undefined): string {
  const n = Math.round(Number(v ?? 0) * 100) / 100
  const s = (Object.is(n, -0) ? 0 : n).toFixed(2)
  return s === '-0.00' ? '0.00' : s
}

/** Liczba z maks. `digits` miejscami, bez zbędnych zer (TIlosci 6, TKwotowy2 8). */
export function dec(v: number | string | null | undefined, digits: number): string {
  const n = Number(v ?? 0)
  let s = n.toFixed(digits)
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '')
  return s === '-0' ? '0' : s
}

function el(name: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return ''
  return `<${name}>${esc(value)}</${name}>`
}

const PAYMENT_FORM: Record<string, string> = { cash: '1', card: '2', transfer: '6' }
const PAYMENT_OTHER: Record<string, string> = { compensation: 'Kompensata', other: 'Inna' }

/** Grupy podsumowania z rozbicia VAT. */
function summary(inv: Fa3Invoice): string {
  const g = new Map<string, { net: number; vat: number; vatPln: number }>()
  for (const r of inv.vat_breakdown ?? []) {
    const grp = getVatRate(r.rate).group
    const cur = g.get(grp) ?? { net: 0, vat: 0, vatPln: 0 }
    cur.net += Number(r.net)
    cur.vat += Number(r.vat)
    cur.vatPln += Number(r.vat_pln ?? 0)
    g.set(grp, cur)
  }
  const foreign = inv.currency !== 'PLN'
  let out = ''
  // Stawki z podatkiem: P_13_x + P_14_x (+ P_14_xW w walucie obcej)
  for (const grp of ['1', '2', '3', '4']) {
    const v = g.get(grp)
    if (!v) continue
    out += el(`P_13_${grp}`, amt(v.net)) + el(`P_14_${grp}`, amt(v.vat))
    if (foreign) out += el(`P_14_${grp}W`, amt(v.vatPln))
  }
  // Procedura OSS (dział XII rozdz. 6a): P_13_5 + P_14_5 (bez wersji w PLN)
  const oss = g.get('5')
  if (oss) out += el('P_13_5', amt(oss.net)) + el('P_14_5', amt(oss.vat))
  for (const grp of ['6_1', '6_2', '6_3', '7', '8', '9', '10', '11']) {
    const v = g.get(grp)
    if (v) out += el(`P_13_${grp}`, amt(v.net))
  }
  return out
}

function address(
  country: string | null | undefined,
  l1: string | null | undefined,
  postal?: string | null,
  city?: string | null,
) {
  const line1 = (l1 ?? '').trim() || [postal, city].filter(Boolean).join(' ').trim()
  const line2 = (l1 ?? '').trim() ? [postal, city].filter(Boolean).join(' ').trim() : ''
  if (!line1) return ''
  return `<Adres>${el('KodKraju', (country || 'PL').toUpperCase())}${el('AdresL1', line1)}${el('AdresL2', line2)}</Adres>`
}

function contacts(email?: string | null, phone?: string | null) {
  if (!email && !phone) return ''
  return `<DaneKontaktowe>${el('Email', email)}${el('Telefon', phone)}</DaneKontaktowe>`
}

function buyerIdentification(inv: CorrectedBuyer): string {
  let id = ''
  if (inv.buyer_id_type === 'NIP') id = el('NIP', cleanNip(inv.buyer_nip))
  else if (inv.buyer_id_type === 'UE')
    id = el('KodUE', inv.buyer_eu_code?.toUpperCase()) + el('NrVatUE', inv.buyer_tax_id?.replace(/\s/g, ''))
  else if (inv.buyer_id_type === 'OTHER') {
    const cc = (inv.buyer_country || '').toUpperCase()
    id = (cc && cc !== 'PL' ? el('KodKraju', cc) : '') + el('NrID', inv.buyer_tax_id)
  } else id = el('BrakID', '1')
  return `<DaneIdentyfikacyjne>${id}${el('Nazwa', inv.buyer_name)}</DaneIdentyfikacyjne>`
}

/** Stawka pozycji: P_12 (TStawkaPodatku) albo P_12_XII (procent stawki kraju konsumenta w procedurze OSS); marża bez stawki. */
function rateTag(rate: string, tag: 'P_12' | 'P_12Z'): string {
  const oss = ossPercent(rate)
  if (oss !== null) return el(`${tag}_XII`, dec(oss, 6))
  const code = getVatRate(rate).code
  return code === 'marza' ? '' : el(tag, code)
}

/** Podmiot3 – kolejność elementów wg XSD: NrEORI?, DaneIdentyfikacyjne, Adres?, DaneKontaktowe?, Rola|RolaInna+OpisRoli, Udzial?, NrKlienta? */
function thirdParty(p: ThirdParty): string {
  let id = ''
  if (p.id_type === 'NIP') id = el('NIP', cleanNip(p.nip))
  else if (p.id_type === 'IDWEW') id = el('IDWew', p.nip)
  else if (p.id_type === 'UE') id = el('KodUE', p.eu_code) + el('NrVatUE', p.tax_id)
  else if (p.id_type === 'OTHER') id = el('KodKraju', p.eu_code) + el('NrID', p.tax_id)
  else id = el('BrakID', '1')
  const role =
    p.role === 'other'
      ? `<RolaInna>1</RolaInna>${el('OpisRoli', (p.role_other ?? '').slice(0, 256))}`
      : el('Rola', p.role)
  return (
    '<Podmiot3>' +
    `<DaneIdentyfikacyjne>${id}${el('Nazwa', p.name)}</DaneIdentyfikacyjne>` +
    address(p.country, p.address, p.postal_code, p.city) +
    contacts(p.email, p.phone) +
    role +
    (p.role === '4' && p.share ? el('Udzial', dec(p.share, 6)) : '') +
    el('NrKlienta', p.client_number) +
    '</Podmiot3>'
  )
}

/** Faktura zaliczkowa: zamówienie zamiast wierszy faktury (FaWiersz). */
function order(inv: Fa3Invoice, items: Fa3Item[]): string {
  const rows = [...items.filter(i => i.is_before), ...items.filter(i => !i.is_before)]
    .map((it, i) => {
      // Pozycja skorygowana do zera nie ma ceny jednostkowej (P_9AZ jest nieobowiązkowe)
      const zeroed = inv.kind === 'KOR_ZAL' && !Number(it.quantity)
      const qty = zeroed ? 0 : Number(it.quantity) || 1
      const netUnit = Number(it.net) / (qty || 1)
      return (
        '<ZamowienieWiersz>' +
        el('NrWierszaZam', i + 1) +
        el('P_7Z', it.name) +
        el('PKWiUZ', it.pkwiu) +
        el('P_8AZ', it.unit || 'szt.') +
        el('P_8BZ', dec(qty, 6)) +
        (zeroed ? '' : el('P_9AZ', dec(netUnit, 8))) +
        el('P_11NettoZ', amt(it.net)) +
        el('P_11VatZ', amt(it.vat)) +
        rateTag(it.vat_rate, 'P_12Z') +
        el('GTUZ', it.gtu) +
        (it.is_before ? el('StanPrzedZ', '1') : '') +
        '</ZamowienieWiersz>'
      )
    })
    .join('')
  return `<Zamowienie>${el('WartoscZamowienia', amt(inv.order_total))}${rows}</Zamowienie>`
}

function advances(inv: Fa3Invoice): string {
  return (inv.advance_invoices ?? [])
    .map(a =>
      a.ksef_number
        ? `<FakturaZaliczkowa>${el('NrKSeFFaZaliczkowej', a.ksef_number)}</FakturaZaliczkowa>`
        : `<FakturaZaliczkowa><NrKSeFZN>1</NrKSeFZN>${el('NrFaZaliczkowej', a.number)}</FakturaZaliczkowa>`,
    )
    .join('')
}

function line(it: Fa3Item, no: number, gross: boolean): string {
  const qty = Number(it.quantity)
  const price = Number(it.unit_price)
  const disc = Number(it.discount_pct ?? 0)
  const discountAmount = disc ? Math.round(qty * price * (disc / 100) * 100) / 100 : 0
  return (
    '<FaWiersz>' +
    el('NrWierszaFa', no) +
    el('P_7', it.name) +
    el('PKWiU', it.pkwiu) +
    el('P_8A', it.unit || 'szt.') +
    el('P_8B', dec(qty, 6)) +
    (gross ? el('P_9B', dec(price, 8)) : el('P_9A', dec(price, 8))) +
    (discountAmount ? el('P_10', dec(discountAmount, 2)) : '') +
    (gross ? el('P_11A', amt(it.gross)) : el('P_11', amt(it.net))) +
    rateTag(it.vat_rate, 'P_12') +
    el('GTU', it.gtu) +
    (it.is_before ? el('StanPrzed', '1') : '') +
    '</FaWiersz>'
  )
}

export interface Fa3Options {
  /** Czas wytworzenia (ISO); domyślnie teraz */
  createdAt?: string
  systemInfo?: string
}

export function buildFa3Xml(inv: Fa3Invoice, items: Fa3Item[], opts: Fa3Options = {}): string {
  const isKor = isCorrectionKind(inv.kind)
  // Korekta zaliczki ma zamówienie zamiast wierszy, korekta faktury końcowej – wiersze i listę zaliczek
  const isZal = inv.kind === 'ZAL' || inv.kind === 'KOR_ZAL'
  const isRoz = inv.kind === 'ROZ' || inv.kind === 'KOR_ROZ'
  const before = amountBeforeCorrection(inv)
  const created = (opts.createdAt ?? new Date().toISOString()).replace(/\.\d{3}Z$/, 'Z')
  const s = inv.seller ?? {}
  const paid = inv.payment_status === 'paid'
  const anyZw = items.some(i => !i.is_before && getVatRate(i.vat_rate).code === 'zw')
  const reverse = !!inv.reverse_charge || items.some(i => !i.is_before && getVatRate(i.vat_rate).code === 'oo')
  const sale = inv.sale_date && inv.sale_date !== inv.issue_date ? inv.sale_date : null
  const ordered = [...items.filter(i => i.is_before), ...items.filter(i => !i.is_before)]

  const MARGIN_TAG: Record<string, string> = {
    travel: 'P_PMarzy_2',
    used: 'P_PMarzy_3_1',
    art: 'P_PMarzy_3_2',
    antiques: 'P_PMarzy_3_3',
  }
  const anyMargin = items.some(i => !i.is_before && getVatRate(i.vat_rate).code === 'marza')
  const margin =
    anyMargin && inv.margin_procedure && MARGIN_TAG[inv.margin_procedure]
      ? `<PMarzy><P_PMarzy>1</P_PMarzy>${el(MARGIN_TAG[inv.margin_procedure], '1')}</PMarzy>`
      : '<PMarzy><P_PMarzyN>1</P_PMarzyN></PMarzy>'

  const exemption =
    anyZw && inv.exemption_basis
      ? `<P_19>1</P_19>${el(inv.exemption_type === 'dyrektywa' ? 'P_19B' : inv.exemption_type === 'inna' ? 'P_19C' : 'P_19A', inv.exemption_basis)}`
      : '<P_19N>1</P_19N>'

  const correction = isKor
    ? el('PrzyczynaKorekty', inv.correction_reason) +
      '<DaneFaKorygowanej>' +
      el('DataWystFaKorygowanej', inv.corrected_issue_date) +
      el('NrFaKorygowanej', inv.corrected_number) +
      (inv.corrected_ksef_number
        ? `<NrKSeF>1</NrKSeF>${el('NrKSeFFaKorygowanej', inv.corrected_ksef_number)}`
        : '<NrKSeFN>1</NrKSeFN>') +
      '</DaneFaKorygowanej>' +
      (inv.corrected_buyer && buyerDataChanged(inv, inv.corrected_buyer)
        ? '<Podmiot2K>' +
          buyerIdentification(inv.corrected_buyer) +
          address(
            inv.corrected_buyer.buyer_country,
            inv.corrected_buyer.buyer_address,
            inv.corrected_buyer.buyer_postal_code,
            inv.corrected_buyer.buyer_city,
          ) +
          '</Podmiot2K>'
        : '') +
      (before === null ? '' : el('P_15ZK', amt(before)))
    : ''

  let payment = ''
  {
    let p = ''
    if (paid)
      p += `<Zaplacono>1</Zaplacono>${el('DataZaplaty', isZal ? inv.sale_date || inv.issue_date : inv.issue_date)}`
    if (inv.due_date && !paid) p += `<TerminPlatnosci>${el('Termin', inv.due_date)}</TerminPlatnosci>`
    if (PAYMENT_FORM[inv.payment_method]) p += el('FormaPlatnosci', PAYMENT_FORM[inv.payment_method])
    else if (PAYMENT_OTHER[inv.payment_method])
      p += `<PlatnoscInna>1</PlatnoscInna>${el('OpisPlatnosci', PAYMENT_OTHER[inv.payment_method])}`
    const acc = cleanAccount(inv.bank_account)
    if (acc && inv.payment_method === 'transfer') p += `<RachunekBankowy>${el('NrRB', acc)}</RachunekBankowy>`
    if (p) payment = `<Platnosc>${p}</Platnosc>`
  }

  const trim = (v: string | null | undefined, n = 256) => (v ?? '').trim().slice(0, n)
  const contract =
    inv.contract_number?.trim() || inv.contract_date
      ? `<Umowy>${el('DataUmowy', inv.contract_date)}${el('NrUmowy', trim(inv.contract_number))}</Umowy>`
      : ''
  const orderRef =
    inv.order_number?.trim() || inv.order_date
      ? `<Zamowienia>${el('DataZamowienia', inv.order_date)}${el('NrZamowienia', trim(inv.order_number))}</Zamowienia>`
      : ''
  const terms = contract || orderRef ? `<WarunkiTransakcji>${contract}${orderRef}</WarunkiTransakcji>` : ''

  const notes = customerNotes(inv.notes)
  const bdo = /^\d{9}$/.test(String(s.bdo ?? '')) ? String(s.bdo) : ''
  const footerInfo = notes ? `<Informacje>${el('StopkaFaktury', notes.slice(0, 3500))}</Informacje>` : ''
  const footerRegistries = bdo ? `<Rejestry>${el('BDO', bdo)}</Rejestry>` : ''
  const footer = footerInfo || footerRegistries ? `<Stopka>${footerInfo}${footerRegistries}</Stopka>` : ''

  // JST/GV w Podmiot2 = 1, gdy fakturę odbiera jednostka podległa JST (rola 8) lub członek grupy VAT (rola 10)
  const parties = (inv.third_parties ?? []).slice(0, 100)
  const jst = parties.some(p => p.role === '8') ? '1' : '2'
  const gv = parties.some(p => p.role === '10') ? '1' : '2'

  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    `<Faktura xmlns="${FA3_NAMESPACE}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    '<Naglowek>' +
    `<KodFormularza kodSystemowy="${FA3_SYSTEM_CODE}" wersjaSchemy="${FA3_SCHEMA_VERSION}">FA</KodFormularza>` +
    '<WariantFormularza>3</WariantFormularza>' +
    el('DataWytworzeniaFa', created) +
    el('SystemInfo', opts.systemInfo ?? 'SuperKsiegowa') +
    '</Naglowek>' +
    '<Podmiot1>' +
    el('NrEORI', trim(s.eori)) +
    `<DaneIdentyfikacyjne>${el('NIP', cleanNip(s.nip))}${el('Nazwa', s.name)}</DaneIdentyfikacyjne>` +
    address(s.country, s.address, s.postal_code, s.city) +
    contacts(s.email, s.phone) +
    '</Podmiot1>' +
    '<Podmiot2>' +
    el('NrEORI', trim(inv.buyer_eori)) +
    buyerIdentification(inv) +
    address(inv.buyer_country, inv.buyer_address, inv.buyer_postal_code, inv.buyer_city) +
    contacts(inv.buyer_email, null) +
    `<JST>${jst}</JST><GV>${gv}</GV>` +
    '</Podmiot2>' +
    parties.map(thirdParty).join('') +
    '<Fa>' +
    el('KodWaluty', inv.currency) +
    el('P_1', inv.issue_date) +
    el('P_1M', inv.place_of_issue) +
    el('P_2', inv.number) +
    (inv.wz_numbers ?? [])
      .slice(0, 1000)
      .map(n => el('WZ', n.slice(0, 256)))
      .join('') +
    el('P_6', sale) +
    summary(inv) +
    el('P_15', amt(inv.gross_total)) +
    '<Adnotacje>' +
    el('P_16', inv.cash_method ? '1' : '2') +
    el('P_17', inv.self_billing ? '1' : '2') +
    el('P_18', reverse ? '1' : '2') +
    el('P_18A', inv.split_payment ? '1' : '2') +
    `<Zwolnienie>${exemption}</Zwolnienie>` +
    '<NoweSrodkiTransportu><P_22N>1</P_22N></NoweSrodkiTransportu>' +
    el('P_23', '2') +
    margin +
    '</Adnotacje>' +
    el('RodzajFaktury', isKor || isZal || isRoz || inv.kind === 'UPR' ? inv.kind : 'VAT') +
    correction +
    foreignTradeDescriptions(inv, items)
      .map(d => `<DodatkowyOpis>${el('Klucz', d.key)}${el('Wartosc', d.value)}</DodatkowyOpis>`)
      .join('') +
    (isRoz ? advances(inv) : '') +
    (isZal ? '' : ordered.map((it, i) => line(it, i + 1, inv.calc_from === 'gross')).join('')) +
    payment +
    terms +
    (isZal ? order(inv, items) : '') +
    '</Fa>' +
    footer +
    '</Faktura>'
  )
}

/** KSeF nie pozwala skorygować NIP nabywcy (XSD FA(3), Podmiot2K; interpretacja KIS 0114-KDIP1-1.4012.342.2026.1.AWY). */
export const NIP_CHANGE_ERROR =
  'Błędnego NIP nabywcy nie da się poprawić korektą. Wystaw korektę do zera (przyczyna „Błędny NIP nabywcy”), a potem nową fakturę z prawidłowym NIP.'

/** Kontrole, których XSD nie wyrazi, a KSeF odrzuci albo które są wymagane ustawą. */
export function checkFa3Invoice(inv: Fa3Invoice, items: Fa3Item[]): string[] {
  const errors: string[] = []
  if (!inv.number) errors.push('Faktura nie ma numeru (najpierw ją wystaw)')
  if (!cleanNip(inv.seller?.nip)) errors.push('Brak NIP sprzedawcy')
  if (!inv.seller?.name) errors.push('Brak nazwy sprzedawcy')
  if (!(inv.seller?.address || inv.seller?.city)) errors.push('Brak adresu sprzedawcy (uzupełnij kartę klienta)')
  if (inv.buyer_id_type === 'NIP' && cleanNip(inv.buyer_nip).length !== 10) errors.push('Nieprawidłowy NIP nabywcy')
  if (!inv.buyer_name) errors.push('Brak nazwy nabywcy')
  if (inv.currency !== 'PLN' && !Number(inv.exchange_rate)) errors.push('Brak kursu waluty')
  if (!isCorrectionKind(inv.kind) && !items.some(i => !i.is_before)) errors.push('Brak pozycji')
  if (inv.kind === 'ZAL' && !Number(inv.order_total)) errors.push('Brak wartości zamówienia (faktura zaliczkowa)')
  if (inv.kind === 'ROZ' && !(inv.advance_invoices ?? []).length) errors.push('Brak faktur zaliczkowych do rozliczenia')
  if (items.some(i => !i.is_before && getVatRate(i.vat_rate).code === 'marza') && !inv.margin_procedure)
    errors.push('Wybierz rodzaj procedury marży')
  if (inv.kind === 'UPR') {
    const limit = inv.currency === 'PLN' ? 450 : 100
    if (Number(inv.gross_total) > limit)
      errors.push(`Faktura uproszczona może opiewać na najwyżej ${limit} ${inv.currency === 'PLN' ? 'zł' : 'EUR'}`)
    if (inv.buyer_id_type !== 'NIP') errors.push('Faktura uproszczona wymaga NIP nabywcy')
  }
  if (isCorrectionKind(inv.kind) && (!inv.corrected_number || !inv.corrected_issue_date))
    errors.push('Brak danych faktury korygowanej')
  if (isCorrectionKind(inv.kind) && inv.corrected_buyer && buyerKey(inv) !== buyerKey(inv.corrected_buyer))
    errors.push(NIP_CHANGE_ERROR)
  if (items.some(i => !i.is_before && getVatRate(i.vat_rate).code === 'zw') && !inv.exemption_basis)
    errors.push('Brak podstawy zwolnienia z VAT')
  const ossItems = items.filter(i => !i.is_before && ossPercent(i.vat_rate) !== null)
  if (ossItems.length && ossItems.length !== items.filter(i => !i.is_before).length)
    errors.push('Faktura OSS może mieć tylko pozycje ze stawką OSS (wystaw krajową sprzedaż osobną fakturą)')
  const acc = cleanAccount(inv.bank_account)
  if (acc && (acc.length < 10 || acc.length > 34)) errors.push('Nieprawidłowy numer rachunku')
  errors.push(...thirdPartyErrors(inv.third_parties))
  return errors
}
