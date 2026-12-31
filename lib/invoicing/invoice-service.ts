import { TAX_ID_T, isValidUaCompanyCode, isValidUaTaxId } from '@/lib/country/ua/ids'
import { APP_TIME_ZONE } from '@/lib/country'
import crypto from 'crypto'
import { snapshotInvoicePrint } from './print-snapshot'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  advanceBreakdown,
  calcInvoice,
  num,
  round2,
  correctionBreakdown,
  subtractBreakdown,
  sumBreakdown,
  type CalcFrom,
  type VatBreakdownRow,
} from './calc'
import { formatInvoiceNumber, issueDateConflict, numberPeriod, DEFAULT_PROFORMA_PATTERN } from './numbering'
import { getVatRate, isOssRate, isVatRateCode } from './vat'
import { ossCountryCode } from './oss'
import { lastInSequence, usedSeqFloor } from './ksef-numbering'

const todayWarsaw = () => new Intl.DateTimeFormat('sv-SE', { timeZone: APP_TIME_ZONE }).format(new Date())
import { numberingContext, resolveSeries } from './number-series'
import { cleanNip, cleanAccount } from './validators'
import { cleanInvoiceLanguage } from './bilingual'
import { cleanThirdParties, thirdPartyErrors } from './third-parties'
import {
  classifyTransaction,
  cleanTransactionType,
  isClassificationConfirmed,
  type ClassificationInput,
  type ItemKind,
} from './foreign-trade'
import { FT_RATE_SOURCE, FT_T } from './foreign-trade-country'
import { buyerKey, NIP_CHANGE_ERROR, type CorrectedBuyer } from './fa3-xml'
import { sleep } from '@/lib/utils'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { invoiceItemsProblem } from './item-consistency'
import { isWdtOnly, rateDateError } from './mpp-rate'
import { shareLinkExpiry } from './share-link'
import { safeErrorText } from '@/lib/security/safe-error'
import { alreadySettledError, issueWithAdvances, settledAdvances } from './advance-lock'
import { allRows } from '@/lib/supabase/fetch-all'
import { correctionKindOf, isCorrectionKind } from './kinds'
import { advanceStates } from './advance-corrections'

/** Korekta nie może zmienić NIP nabywcy (KSeF) – wtedy korekta do zera i nowa faktura. */
async function correctionNipError(invoiceId: string): Promise<string | null> {
  const supabase = createServiceRoleClient()
  const cols = 'buyer_id_type, buyer_nip, buyer_eu_code, buyer_tax_id'
  const { data: inv } = await supabase
    .from('sales_invoices')
    .select(`kind, company_id, corrected_invoice_id, corrected_ksef_number, ${cols}`)
    .eq('id', invoiceId)
    .maybeSingle()
  if (!inv || !isCorrectionKind(inv.kind)) return null
  if (!inv.corrected_invoice_id) {
    if (!inv.corrected_ksef_number) return null
    const { ksefOriginalBuyer } = await import('./ksef-correction')
    const buyer = await ksefOriginalBuyer(String(inv.company_id), String(inv.corrected_ksef_number))
    return buyer && buyerKey(inv as CorrectedBuyer) !== buyerKey(buyer) ? NIP_CHANGE_ERROR : null
  }
  const { data: orig } = await supabase
    .from('sales_invoices')
    .select(`kind, ${cols}`)
    .eq('id', inv.corrected_invoice_id)
    .maybeSingle()
  if (!orig) return null
  if (inv.kind !== correctionKindOf(orig.kind))
    return 'Ten szkic korekty zapisano przed zmianą w programie. Otwórz go, sprawdź kwoty i zapisz ponownie.'
  return buyerKey(inv as CorrectedBuyer) !== buyerKey(orig as CorrectedBuyer) ? NIP_CHANGE_ERROR : null
}

/**
 * Zapis faktur wystawianych w aplikacji (tabele sales_invoices + sales_invoice_items).
 * Wszystko po stronie serwera; trasy API sprawdzają wcześniej dostęp do firmy.
 */

export const INVOICE_KINDS = ['VAT', 'KOR', 'KOR_ZAL', 'KOR_ROZ', 'ZAL', 'ROZ', 'UPR', 'PRO'] as const
export type InvoiceKind = (typeof INVOICE_KINDS)[number]

export { LOCKED_KSEF_STATUSES } from './invoice-lock'

export interface ItemInput {
  product_id?: string | null
  name: string
  pkwiu?: string | null
  gtu?: string | null
  unit?: string
  quantity: number | string
  unit_price: number | string
  discount_pct?: number | string
  vat_rate: string
  is_before?: boolean
  /** Towar / usługa z cennika (invoice_products.kind) – tylko do klasyfikacji transakcji, nie zapisywane */
  supply_kind?: ItemKind | null
}

export interface InvoiceInput {
  company_id: string
  kind?: InvoiceKind
  issue_date: string
  sale_date?: string | null
  place_of_issue?: string | null
  /** Warunki transakcji (FA(3)): numer/data umowy i zamówienia, EORI nabywcy */
  contract_number?: string | null
  contract_date?: string | null
  order_number?: string | null
  order_date?: string | null
  buyer_eori?: string | null
  /** Podmioty trzecie (FA(3) Podmiot3), zob. third-parties.ts */
  third_parties?: unknown
  due_date?: string | null
  payment_method?: string
  payment_status?: 'unpaid' | 'partial' | 'paid'
  paid_amount?: number | string
  bank_account_id?: string | null
  currency?: string
  exchange_rate?: number | string | null
  exchange_rate_date?: string | null
  exchange_rate_table?: string | null
  /** Skąd kurs: 'nbp' (pobrany automatycznie) albo 'manual' (wpisany ręcznie) */
  exchange_rate_source?: string | null
  /** Rodzaj transakcji (foreign-trade.ts): domestic, wdt, export, services_eu, services_non_eu, domestic_rc */
  transaction_type?: string | null
  /** Wynik sprawdzenia numeru VAT UE nabywcy w VIES */
  vies_status?: string | null
  vies_checked_at?: string | null
  vies_request_id?: string | null
  vies_name?: string | null
  vies_address?: string | null
  /** Potwierdzenie klasyfikacji przez księgową (ustawia trasa API, nie formularz) */
  classification_confirmed_at?: string | null
  classification_fingerprint?: string | null
  calc_from?: CalcFrom
  buyer_id_type?: 'NIP' | 'UE' | 'OTHER' | 'NONE'
  buyer_nip?: string | null
  buyer_eu_code?: string | null
  buyer_tax_id?: string | null
  buyer_name?: string | null
  buyer_address?: string | null
  buyer_postal_code?: string | null
  buyer_city?: string | null
  buyer_country?: string | null
  buyer_email?: string | null
  exemption_type?: string | null
  exemption_basis?: string | null
  split_payment?: boolean
  /** Link „Zapłać” i kod QR do przelewu na fakturze */
  payment_link?: boolean
  /** 'pl' albo dwujęzyczna: 'pl-de', 'pl-en', 'pl-cs' */
  doc_language?: string | null
  reverse_charge?: boolean
  cash_method?: boolean
  self_billing?: boolean
  margin_procedure?: string | null
  /** Procedura OSS: 'services' (usługi) albo 'goods' (towary wysyłane do konsumenta); kraj = buyer_country */
  oss_supply?: string | null
  notes?: string | null
  /** Seria numeracji (wzór), gdy firma ma kilka, np. „OBE/{NR}/{MM}/{RRRR}”; brak = główna */
  number_pattern?: string | null
  corrected_invoice_id?: string | null
  /** Korekta faktury pobranej z KSeF (bez corrected_invoice_id): numer KSeF faktury korygowanej */
  corrected_ksef_number?: string | null
  /** Kwoty „przed” z faktury z KSeF; ustawia tylko serwer (prepareInvoiceInput) */
  corrected_booked?: VatBreakdownRow[] | null
  correction_type?: 'amount' | 'non_amount' | null
  correction_reason?: string | null
  /** Korekta zaliczki: stan faktury zaliczkowej przed korektą; ustawia tylko serwer (prepareInvoiceInput) */
  corrected_advance?: { gross: number; breakdown: VatBreakdownRow[] } | null
  /** ZAL: otrzymana zaliczka brutto; KOR_ZAL: zaliczka po korekcie */
  advance_amount?: number | string | null
  /** ROZ: identyfikatory rozliczanych faktur zaliczkowych */
  advance_invoice_ids?: string[]
  /** ROZ: dane zaliczek wczytane przez serwer (resolveAdvances); KOR_ROZ: zaliczki z faktury końcowej */
  advance_refs?: AdvanceRef[]
  items: ItemInput[]
}

export interface AdvanceRef {
  id: string
  number: string | null
  issue_date: string
  ksef_number: string | null
  gross_total: number
  vat_breakdown: VatBreakdownRow[]
}

/** Wczytuje wystawione faktury zaliczkowe firmy do rozliczenia fakturą końcową. */
export async function resolveAdvances(
  companyId: string,
  ids: string[] | undefined,
  opts: { invoiceId?: string; currency?: string | null } = {},
): Promise<AdvanceRef[] | { error: string }> {
  const list = [...new Set((ids ?? []).filter(x => typeof x === 'string' && x))]
  if (!list.length) return []
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('sales_invoices')
    .select(
      'id, company_id, kind, status, number, issue_date, ksef_number, currency, gross_total, order_total, vat_breakdown',
    )
    .in('id', list)
  if (error) return { error: safeErrorText(error.message) }
  const rows = data ?? []
  if (
    rows.length !== list.length ||
    rows.some(r => r.company_id !== companyId || r.kind !== 'ZAL' || r.status !== 'issued')
  )
    return { error: 'Rozliczać można tylko wystawione faktury zaliczkowe tej firmy' }
  const currency = (str(opts.currency) ?? 'UAH').toUpperCase()
  if (rows.some(r => (r.currency ?? 'UAH') !== currency))
    return { error: 'Faktura końcowa musi być w tej samej walucie co zaliczki' }
  try {
    const busy = alreadySettledError(list, await settledAdvances(companyId, opts.invoiceId))
    if (busy) return { error: busy }
    // Zaliczka po korektach: faktura końcowa odlicza tylko to, co po nich zostało
    const states = await advanceStates(rows)
    const zeroed = rows.find(r => states.get(r.id)!.gross < 0.005)
    if (zeroed) return { error: `Zaliczka ${zeroed.number} jest skorygowana do zera, więc nie ma czego rozliczyć` }
    return rows.map(r => ({
      id: r.id,
      number: r.number,
      issue_date: r.issue_date,
      ksef_number: r.ksef_number,
      gross_total: states.get(r.id)!.gross,
      vat_breakdown: states.get(r.id)!.breakdown,
    }))
  } catch (e) {
    return { error: safeErrorText((e as Error).message) }
  }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
/** Data RRRR-MM-DD istniejąca w kalendarzu (2025-02-29, 2026-04-31, 2026-13-01 – nie; baza odrzuciłaby je błędem 500). */
const DATE = {
  test: (s: string) => {
    if (!DATE_RE.test(s)) return false
    const d = new Date(`${s}T12:00:00Z`)
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
  },
}
/** Ile dni naprzód można wystawić fakturę – dalsza data to prawie zawsze literówka w roku */
export const MAX_ISSUE_DAYS_AHEAD = 31
/** Data wystawienia przy wystawieniu: nie wcześniej niż 2000 r. i najwyżej MAX_ISSUE_DAYS_AHEAD dni od dziś (czas polski). */
export function issueDateRangeError(issueDate: string, today: string): string | null {
  if (issueDate < '2000-01-01') return 'Data wystawienia jest zbyt odległa – sprawdź rok'
  const limit = new Date(`${today}T12:00:00Z`)
  limit.setUTCDate(limit.getUTCDate() + MAX_ISSUE_DAYS_AHEAD)
  if (issueDate > limit.toISOString().slice(0, 10))
    return `Data wystawienia może być najwyżej ${MAX_ISSUE_DAYS_AHEAD} dni od dzisiaj – sprawdź rok i miesiąc`
  return null
}
/** Najwyższa kwota w kolumnach numeric(15,2) faktury i pozycji */
const MAX_MONEY = 9_999_999_999_999.99
/** Kurs waluty: numeric(12,6) */
const MAX_RATE = 999_999.999999
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
/** Limity pól tekstowych schematu FA(3): TZnakowy512 (P_7, Nazwa) i TZnakowy (256, np. P_8A). */
const KSEF_TEXT_512 = 512
const KSEF_TEXT_256 = 256
/** Wartość, która nie jest liczbą (tekst bez cyfr, NaN, nieskończoność); puste pole = 0 jest dozwolone. */
const notANumber = (v: unknown) =>
  (typeof v === 'number' && !Number.isFinite(v)) || (typeof v === 'string' && v.trim() !== '' && !/\d/.test(v))

/** Dane do klasyfikacji transakcji z formularza faktury (pozycje po korekcie / pozycje faktury). */
export function classificationInput(input: InvoiceInput): ClassificationInput {
  return {
    buyer_country: input.buyer_country,
    buyer_id_type: input.buyer_id_type,
    buyer_eu_code: input.buyer_eu_code,
    buyer_tax_id: input.buyer_tax_id,
    transaction_type: input.transaction_type,
    vies_status: input.vies_status,
    items: (input.items ?? [])
      .filter(i => !i.is_before && (str(i.name) || num(i.unit_price) !== 0))
      .map(i => ({ vat_rate: getVatRate(String(i.vat_rate)).code, kind: i.supply_kind ?? null })),
  }
}

export interface BuiltInvoice {
  row: Record<string, unknown>
  items: Record<string, unknown>[]
}

/**
 * Sprawdza dane i liczy sumy. `forIssue` = pełna walidacja (wystawienie),
 * w przeciwnym razie szkic może być niekompletny.
 */
/**
 * opts.skipClassification: sprzedaż wystawiona poza aplikacją (zdjęcie faktury, import) – bez sprawdzania klasyfikacji.
 * Tylko z kodu serwera, nie z danych żądania (A2-02: pole w body pozwalało pominąć kontrolę stawek 0%/np).
 */
export function buildInvoice(
  input: InvoiceInput,
  forIssue: boolean,
  opts: { skipClassification?: boolean } = {},
): BuiltInvoice | { errors: string[] } {
  const errors: string[] = []
  const kind: InvoiceKind = INVOICE_KINDS.includes(input.kind as InvoiceKind) ? (input.kind as InvoiceKind) : 'VAT'
  // Dzień w Polsce, nie UTC: o 00:30 1 stycznia serwer (UTC) ma jeszcze 31 grudnia – zły okres VAT i numeracja
  const issueDate = str(input.issue_date) ?? todayWarsaw()
  if (!DATE.test(issueDate)) errors.push('Nieprawidłowa data wystawienia')
  // Literówka w roku (2099, 1026) przechodziła przy wystawieniu i dawała numer „1/01/2099” (ST-FUZ-003, PLT-F03)
  if (forIssue && DATE.test(issueDate)) {
    const err = issueDateRangeError(issueDate, todayWarsaw())
    if (err) errors.push(err)
  }
  const saleDate = str(input.sale_date)
  if (saleDate && !DATE.test(saleDate)) errors.push('Nieprawidłowa data sprzedaży')
  const dueDate = str(input.due_date)
  if (dueDate && !DATE.test(dueDate)) errors.push('Nieprawidłowy termin płatności')

  const currency = (str(input.currency) ?? 'UAH').toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) errors.push('Nieprawidłowa waluta')
  const rate = currency === 'UAH' ? null : num(input.exchange_rate as string) || null
  if (rate !== null && !(rate >= 0.000001 && rate <= MAX_RATE)) errors.push('Nieprawidłowy kurs waluty')
  if (forIssue && currency !== 'UAH' && !rate) errors.push('Вкажіть курс валюти (курс НБУ на дату операції)')
  // Kurs NBP z dnia przed datą sprzedaży; korekta ma kurs faktury pierwotnej, kurs ręczny – bez kontroli
  if (forIssue && rate && !isCorrectionKind(kind) && str(input.exchange_rate_source) === FT_RATE_SOURCE.code) {
    // faktura przed dostawą – kurs sprzed wystawienia (art. 31a ust. 2); WDT – obowiązek wg art. 20 ust. 1
    const wdt = isWdtOnly(
      (input.items ?? [])
        .filter(i => str(i.name) || num(i.unit_price) !== 0)
        .map(i => (isVatRateCode(String(i.vat_rate)) ? getVatRate(String(i.vat_rate)).group : '')),
    )
    const e = rateDateError({ rateDate: str(input.exchange_rate_date), saleDate, issueDate, wdt })
    if (e) errors.push(e)
  }

  const calcFrom: CalcFrom = input.calc_from === 'gross' ? 'gross' : 'net'
  const idType = (['NIP', 'UE', 'OTHER', 'NONE'] as const).includes(input.buyer_id_type as 'NIP')
    ? input.buyer_id_type!
    : 'NIP'
  const buyerNip = idType === 'NIP' ? cleanNip(input.buyer_nip) : null
  if (forIssue) {
    if (!str(input.buyer_name)) errors.push('Podaj nazwę nabywcy')
    if (idType === 'NIP' && !isValidUaTaxId(buyerNip)) errors.push(TAX_ID_T.buyerInvalid)
    if (idType === 'UE' && (!str(input.buyer_eu_code) || !str(input.buyer_tax_id)))
      errors.push('Podaj kod kraju UE i numer VAT nabywcy')
    if (idType === 'OTHER' && !str(input.buyer_tax_id)) errors.push('Podaj identyfikator podatkowy nabywcy')
  }
  const thirdParties = cleanThirdParties(input.third_parties)
  if (forIssue) errors.push(...thirdPartyErrors(thirdParties))

  const rawItems = (input.items ?? []).filter(i => str(i.name) || num(i.unit_price) !== 0)
  for (const [i, it] of rawItems.entries()) {
    if (!str(it.name)) errors.push(`Pozycja ${i + 1}: brak nazwy`)
    if (!isVatRateCode(String(it.vat_rate))) errors.push(`Pozycja ${i + 1}: nieznana stawka VAT`)
    if (str(it.gtu) && !/^GTU_(0[1-9]|1[0-3])$/.test(String(it.gtu))) errors.push(`Pozycja ${i + 1}: zły kod GTU`)
    // Cena „NaN” / „abc” cicho zamieniała się w 0 i faktura za 0 zł dostawała numer (audyt od zera 18.12, R6-FIN-01)
    if (notANumber(it.unit_price)) errors.push(`Pozycja ${i + 1}: cena musi być liczbą`)
    if (notANumber(it.quantity)) errors.push(`Pozycja ${i + 1}: ilość musi być liczbą`)
    // Limity schematu KSeF FA(3): P_7 TZnakowy512, P_8A TZnakowy (256). Dłuższe – KSeF odrzuca już ponumerowaną fakturę (R6-FIN-02)
    if (forIssue && (str(it.name)?.length ?? 0) > KSEF_TEXT_512)
      errors.push(`Pozycja ${i + 1}: nazwa może mieć najwyżej ${KSEF_TEXT_512} znaków (limit KSeF)`)
    if (forIssue && (str(it.unit)?.length ?? 0) > KSEF_TEXT_256)
      errors.push(`Pozycja ${i + 1}: jednostka może mieć najwyżej ${KSEF_TEXT_256} znaków (limit KSeF)`)
  }
  if (forIssue && (str(input.buyer_name)?.length ?? 0) > KSEF_TEXT_512)
    errors.push(`Nazwa nabywcy może mieć najwyżej ${KSEF_TEXT_512} znaków (limit KSeF)`)

  const isCorrection = isCorrectionKind(kind)
  const after = rawItems.filter(i => !i.is_before)
  const before = rawItems.filter(i => i.is_before)
  if (forIssue && after.length === 0 && !(isCorrection && input.correction_type === 'non_amount'))
    errors.push('Dodaj co najmniej jedną pozycję')
  if (isCorrection) {
    if (!str(input.corrected_invoice_id) && !str(input.corrected_ksef_number)) errors.push('Brak faktury korygowanej')
    if (forIssue && !str(input.correction_reason)) errors.push('Podaj przyczynę korekty')
  }

  const isAdvance = kind === 'ZAL'
  const isFinal = kind === 'ROZ'
  const isAdvanceCorrection = kind === 'KOR_ZAL'
  const isFinalCorrection = kind === 'KOR_ROZ'
  const advanceBefore = isAdvanceCorrection ? (input.corrected_advance ?? null) : null
  if (isAdvanceCorrection && !advanceBefore) errors.push('Nie udało się wczytać korygowanej faktury zaliczkowej')
  // Korekta bez podanej kwoty (np. sama zmiana danych) zostawia zaliczkę bez zmian
  const advanceGross =
    advanceBefore && (input.advance_amount == null || input.advance_amount === '')
      ? advanceBefore.gross
      : round2(num(input.advance_amount as string))
  if (isAdvanceCorrection && (notANumber(input.advance_amount) || advanceGross < 0))
    errors.push('Zaliczka po korekcie musi być kwotą od zera w górę')
  if (isAdvance && forIssue && advanceGross <= 0) errors.push('Podaj kwotę otrzymanej zaliczki')
  if (isFinal && forIssue && !(input.advance_refs ?? []).length)
    errors.push('Wybierz faktury zaliczkowe do rozliczenia')

  const usesZw = after.some(i => getVatRate(String(i.vat_rate)).code === 'zw')
  if (forIssue && usesZw && !str(input.exemption_basis)) errors.push('Podaj podstawę zwolnienia z VAT (stawka zw)')

  // Procedura OSS: stawka kraju konsumenta (UE poza Polską), bez mieszania ze stawkami krajowymi
  const ossItems = after.filter(i => isOssRate(String(i.vat_rate)))
  const isOss = ossItems.length > 0 || before.some(i => isOssRate(String(i.vat_rate)))
  const ossCountry = isOss ? ossCountryCode(input.buyer_country) : null
  if (isOss) {
    if (!ossCountry) errors.push('Faktura OSS: kraj nabywcy musi być krajem UE innym niż Polska (pole „Kraj” nabywcy)')
    if (ossItems.length !== after.length) errors.push('Faktura OSS może mieć tylko pozycje ze stawką OSS')
    if (kind === 'UPR') errors.push('Faktura OSS nie może być fakturą uproszczoną')
  }

  // Sprzedaż zagraniczna: rodzaj transakcji, stawki 0%/np tylko świadomie, niejednoznaczne – potwierdza księgowa
  const cls = classifyTransaction(classificationInput(input))
  if (
    forIssue &&
    !opts.skipClassification &&
    !isOss &&
    kind !== 'PRO' &&
    !(isCorrection && input.correction_type === 'non_amount')
  ) {
    errors.push(...cls.errors)
    if (
      !cls.errors.length &&
      cls.needsConfirmation &&
      !isClassificationConfirmed({
        ...classificationInput(input),
        classification_fingerprint: input.classification_fingerprint,
        classification_confirmed_at: input.classification_confirmed_at,
      })
    )
      errors.push(`${FT_T.needsConfirmation} ${cls.reasons.join(' ')}`.trim())
  }

  if (errors.length) return { errors }

  // Sumy: faktura zwykła = pozycje; korekta = różnica (po − przed);
  // zaliczkowa = zaliczka rozłożona na stawki; końcowa = zamówienie − zaliczki
  const calcAfter = calcInvoice(after, calcFrom, rate)
  const calcBefore = calcInvoice(before, calcFrom, rate)
  let breakdown: VatBreakdownRow[] = calcAfter.breakdown
  if (isCorrection && !isAdvanceCorrection && before.length)
    breakdown = correctionBreakdown(calcAfter.breakdown, calcBefore.breakdown, input.corrected_booked, !!rate)
  if (isAdvance) {
    if (forIssue && advanceGross > calcAfter.gross_total + 0.001)
      return { errors: ['Zaliczka nie może być wyższa niż wartość zamówienia'] }
    breakdown = advanceBreakdown(calcAfter.breakdown, advanceGross, rate)
  }
  if (advanceBefore) {
    if (forIssue && advanceGross > calcAfter.gross_total + 0.001)
      return { errors: ['Zaliczka po korekcie nie może być wyższa niż wartość zamówienia po korekcie'] }
    breakdown = subtractBreakdown(
      advanceBreakdown(calcAfter.breakdown, advanceGross, rate),
      advanceBefore.breakdown,
      !!rate,
    )
  }
  if (isFinal) {
    const adv = (input.advance_refs ?? []).flatMap(a => a.vat_breakdown)
    breakdown = subtractBreakdown(calcAfter.breakdown, adv, !!rate)
  }
  const totals = sumBreakdown(breakdown)
  // Kwota ponad zakres kolumn (numeric(15,2)) albo nieliczbowa: czytelny błąd zamiast „numeric field overflow” z bazy
  const money = [
    totals.net,
    totals.vat,
    totals.gross,
    totals.vat_pln,
    calcAfter.gross_total,
    num(input.paid_amount as string),
    advanceGross,
    ...[...calcAfter.items, ...calcBefore.items].flatMap(x => [x.net, x.vat, x.gross]),
    ...rawItems.map(it => num(it.quantity) * num(it.unit_price)),
  ]
  if (
    money.some(v => !Number.isFinite(v) || Math.abs(v) > MAX_MONEY) ||
    // ilość numeric(18,6), cena numeric(18,4)
    rawItems.some(it => Math.abs(num(it.quantity)) >= 1e12 || Math.abs(num(it.unit_price)) >= 1e14)
  )
    return { errors: ['Kwota faktury jest zbyt duża (najwyżej 9 999 999 999 999,99)'] }
  // Ujemna faktura zwykła (np. −500 zł) przechodziła przy wystawieniu; zmniejszenie wartości to korekta (PLT-F03)
  if (forIssue && !isCorrection && !isFinal && totals.gross < 0)
    return {
      errors: [
        'Wartość faktury nie może być ujemna. Aby zmniejszyć wartość wcześniejszej sprzedaży, wystaw fakturę korygującą.',
      ],
    }
  const net = totals.net
  const vat = totals.vat
  const gross = totals.gross
  const vatPln = rate ? totals.vat_pln : null

  const itemRows = [
    ...after.map((it, i) => ({ it, res: calcAfter.items[i], before: false, pos: i + 1 })),
    ...before.map((it, i) => ({ it, res: calcBefore.items[i], before: true, pos: i + 1 })),
  ].map(({ it, res, before: b, pos }) => ({
    position: pos,
    is_before: b,
    product_id: str(it.product_id),
    name: String(it.name).trim().slice(0, 512),
    pkwiu: str(it.pkwiu),
    gtu: str(it.gtu),
    unit: str(it.unit) ?? 'szt.',
    quantity: num(it.quantity),
    unit_price: num(it.unit_price),
    discount_pct: Math.min(Math.max(num(it.discount_pct as string), 0), 100),
    vat_rate: getVatRate(String(it.vat_rate)).code,
    net: res.net,
    vat: res.vat,
    gross: res.gross,
  }))

  const paid = num(input.paid_amount as string)
  const row: Record<string, unknown> = {
    company_id: input.company_id,
    kind,
    issue_date: issueDate,
    sale_date: saleDate,
    place_of_issue: str(input.place_of_issue),
    contract_number: str(input.contract_number)?.slice(0, 256) ?? null,
    contract_date: DATE.test(String(input.contract_date ?? '')) ? input.contract_date : null,
    order_number: str(input.order_number)?.slice(0, 256) ?? null,
    order_date: DATE.test(String(input.order_date ?? '')) ? input.order_date : null,
    buyer_eori: str(input.buyer_eori)?.toUpperCase().replace(/\s+/g, '').slice(0, 256) ?? null,
    third_parties: thirdParties,
    due_date: dueDate,
    payment_method: str(input.payment_method) ?? 'transfer',
    // Zaliczka jest z definicji otrzymana, więc faktura zaliczkowa jest zapłacona
    payment_status: isAdvance || input.payment_status === 'paid' ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
    paid_amount: isAdvance || input.payment_status === 'paid' ? gross : paid,
    bank_account_id: str(input.bank_account_id),
    currency,
    exchange_rate: rate,
    exchange_rate_date: rate ? str(input.exchange_rate_date) : null,
    exchange_rate_table: rate ? str(input.exchange_rate_table) : null,
    exchange_rate_source: rate
      ? (str(input.exchange_rate_source) ?? (str(input.exchange_rate_table) ? FT_RATE_SOURCE.code : 'manual'))
      : null,
    transaction_type: cleanTransactionType(input.transaction_type),
    vies_status: str(input.vies_status),
    vies_checked_at: str(input.vies_checked_at),
    vies_request_id: str(input.vies_request_id),
    vies_name: str(input.vies_name),
    vies_address: str(input.vies_address),
    calc_from: calcFrom,
    buyer_id_type: idType,
    buyer_nip: buyerNip || null,
    buyer_eu_code: idType === 'UE' ? (str(input.buyer_eu_code)?.toUpperCase() ?? null) : null,
    buyer_tax_id: idType === 'UE' || idType === 'OTHER' ? str(input.buyer_tax_id) : null,
    buyer_name: str(input.buyer_name),
    buyer_address: str(input.buyer_address),
    buyer_postal_code: str(input.buyer_postal_code),
    buyer_city: str(input.buyer_city),
    buyer_country: (str(input.buyer_country) ?? 'UA').toUpperCase().slice(0, 2),
    buyer_email: str(input.buyer_email),
    net_total: net,
    vat_total: vat,
    gross_total: gross,
    vat_total_pln: vatPln,
    vat_breakdown: breakdown,
    exemption_type: usesZw ? (str(input.exemption_type) ?? 'ustawa') : null,
    exemption_basis: usesZw ? str(input.exemption_basis) : null,
    split_payment: !!input.split_payment,
    payment_link: !!input.payment_link,
    doc_language: cleanInvoiceLanguage(input.doc_language),
    reverse_charge: !!input.reverse_charge || after.some(i => String(i.vat_rate) === 'oo') || cls.reverseCharge,
    cash_method: !!input.cash_method,
    self_billing: !!input.self_billing,
    margin_procedure: ['travel', 'used', 'art', 'antiques'].includes(String(input.margin_procedure))
      ? String(input.margin_procedure)
      : null,
    oss_country: ossCountry,
    oss_supply: ossCountry ? (input.oss_supply === 'goods' ? 'goods' : 'services') : null,
    notes: str(input.notes),
    number_pattern: isCorrectionKind(kind) || kind === 'PRO' ? null : (str(input.number_pattern)?.slice(0, 60) ?? null),
    corrected_invoice_id: isCorrection ? str(input.corrected_invoice_id) : null,
    correction_type: isCorrection ? (input.correction_type === 'non_amount' ? 'non_amount' : 'amount') : null,
    correction_reason: isCorrection ? str(input.correction_reason) : null,
    order_total: isAdvance || isFinal || isAdvanceCorrection || isFinalCorrection ? calcAfter.gross_total : null,
    advance_amount: isAdvance || isAdvanceCorrection ? advanceGross : null,
    advance_invoices: isFinal || isFinalCorrection ? (input.advance_refs ?? []) : [],
    updated_at: new Date().toISOString(),
  }
  return { row, items: itemRows }
}

/** Dane sprzedawcy zapisywane na fakturze w chwili wystawienia. */
export async function sellerSnapshot(companyId: string) {
  const supabase = createServiceRoleClient()
  const [{ data: c }, { data: s }] = await Promise.all([
    supabase.from('companies').select('*').eq('id', companyId).maybeSingle(),
    supabase.from('invoice_settings').select('*').eq('company_id', companyId).maybeSingle(),
  ])
  const co = (c ?? {}) as Record<string, string | null>
  return {
    name: co.name ?? '',
    nip: cleanNip(co.nip),
    address: co.street || co.address || '',
    postal_code: co.postal_code ?? '',
    city: co.city ?? '',
    country: (s as Record<string, string> | null)?.seller_country ?? 'UA',
    email: (s as Record<string, string> | null)?.seller_email ?? null,
    phone: (s as Record<string, string> | null)?.seller_phone ?? null,
    regon: co.regon ?? null,
    krs: co.krs ?? null,
    bdo: (s as Record<string, string> | null)?.bdo_number ?? null,
    eori: (s as Record<string, string> | null)?.eori_number ?? null,
  }
}

/**
 * Szkic faktury na podglądzie: dane sprzedawcy i numer rachunku z bieżącej firmy (od razu, nie dopiero po wystawieniu).
 * Przy wystawieniu i tak zapisuje się świeży stan (issueInvoiceNow), więc to tylko podgląd.
 */
export async function draftSellerPreview(inv: {
  company_id: string
  bank_account_id?: unknown
  bank_account?: unknown
}) {
  const supabase = createServiceRoleClient()
  const seller = await sellerSnapshot(inv.company_id)
  let account = (inv.bank_account as string | null) ?? null
  if (inv.bank_account_id) {
    const { data: acc } = await supabase
      .from('company_bank_accounts')
      .select('account_number')
      .eq('id', String(inv.bank_account_id))
      .eq('company_id', inv.company_id)
      .maybeSingle()
    if (acc?.account_number) account = cleanAccount(acc.account_number)
  }
  return { seller, bank_account: account }
}

/**
 * Nadaje numer (jeśli faktura go nie ma) i zmienia status na „wystawiona”.
 * Jedno wystawienie naraz dla faktury (znacznik issuing_at): dwa równoległe żądania (podwójne kliknięcie,
 * „TAK” na WhatsAppie i przycisk w aplikacji) pobierały wcześniej dwa numery z licznika, przez co jeden przepadał.
 */
export async function issueInvoice(
  invoiceId: string,
  issuedBy?: string | null,
): Promise<{ number: string } | { error: string }> {
  const nipErr = await correctionNipError(invoiceId)
  if (nipErr) return { error: nipErr }
  const r = await issueWithAdvances(invoiceId, () => issueInvoiceOnce(invoiceId))
  // Kto wystawił (id użytkownika albo „recurring”); pierwszy zapis zostaje. Bez migracji 062 tylko pomijamy.
  if (issuedBy && 'number' in r) {
    const { error } = await createServiceRoleClient()
      .from('sales_invoices')
      .update({ issued_by: issuedBy })
      .eq('id', invoiceId)
      .is('issued_by', null)
    if (error) console.error('[issueInvoice] issued_by:', error.message)
  }
  if ('number' in r) {
    // Dalsze kroki (dokument ze zdjęcia, prowizja biura, dostarczenie do nabywcy w MiSK) robią odbiorcy zdarzenia
    // „faktura wystawiona” – lib/events/handlers.ts; nieudane ponawia cron /api/cron/zdarzenia (A1-01)
    const { emitEvent } = await import('@/lib/events/outbox')
    const ev = await emitEvent('invoice.issued', invoiceId, { invoiceId, issuedBy: issuedBy ?? null }, null)
    if (!ev.ok) console.error('[issueInvoice] zdarzenie faktura wystawiona:', ev.errors.join('; '))
  }
  return r
}

async function issueInvoiceOnce(invoiceId: string): Promise<{ number: string } | { error: string }> {
  const supabase = createServiceRoleClient()
  const now = new Date().toISOString()
  const stale = new Date(Date.now() - 2 * 60_000).toISOString()
  const { data: claimed, error: claimErr } = await supabase
    .from('sales_invoices')
    .update({ issuing_at: now })
    .eq('id', invoiceId)
    .or(`issuing_at.is.null,issuing_at.lt.${stale}`)
    // issuing_at też w odpowiedzi: starszy PostgREST filtruje po kolumnach z select i bez niej zwraca błąd 42703
    .select('id, issuing_at')
  if (claimErr) {
    // Bez blokady nie wystawiamy: drugie żądanie w tej samej chwili pobrałoby drugi numer
    console.error('[issueInvoice] blokada:', claimErr.message)
    return { error: 'Nie udało się rozpocząć wystawiania. Faktura nie dostała numeru. Spróbuj ponownie za chwilę' }
  }
  if (!claimed?.length) {
    // Ktoś właśnie wystawia tę fakturę: czekamy na jego numer zamiast pobierać drugi
    for (let i = 0; i < 30; i++) {
      await sleep(500)
      const { data: cur } = await supabase
        .from('sales_invoices')
        .select('status, number, issuing_at')
        .eq('id', invoiceId)
        .maybeSingle()
      if (!cur) return { error: 'Nie znaleziono faktury' }
      if (cur.status === 'issued' && cur.number) return { number: cur.number as string }
      if (!cur.issuing_at) return issueInvoiceOnce(invoiceId)
    }
    return { error: 'Faktura jest właśnie wystawiana – odśwież stronę za chwilę' }
  }
  try {
    return await issueInvoiceNow(invoiceId)
  } finally {
    await supabase.from('sales_invoices').update({ issuing_at: null }).eq('id', invoiceId)
  }
}

async function issueInvoiceNow(invoiceId: string): Promise<{ number: string } | { error: string }> {
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase.from('sales_invoices').select('*').eq('id', invoiceId).maybeSingle()
  if (!inv) return { error: 'Nie znaleziono faktury' }
  // Numer dostaje tylko faktura z kompletem pozycji zgodnym z sumami (przerwany zapis zostawia sam nagłówek – CH-B01)
  let problem: string | null
  try {
    const items = await fetchAll((from, to) =>
      supabase
        .from('sales_invoice_items')
        .select('is_before, net, gross')
        .eq('invoice_id', invoiceId)
        .order('id')
        .range(from, to),
    )
    problem = invoiceItemsProblem(inv, items)
  } catch (e) {
    return { error: safeErrorText((e as Error).message) }
  }
  if (problem) return { error: `${problem}. Otwórz szkic, sprawdź pozycje i zapisz go ponownie.` }
  const seller = await sellerSnapshot(inv.company_id)
  if (!seller.nip || !isValidUaCompanyCode(seller.nip)) return { error: TAX_ID_T.sellerInvalid }
  if (!seller.name) return { error: 'Firma nie ma nazwy w karcie klienta' }

  // Konto bankowe: zapisujemy numer na fakturze, żeby późniejsze zmiany kont jej nie zmieniły
  let account: string | null = inv.bank_account ?? null
  if (inv.bank_account_id) {
    const { data: acc } = await supabase
      .from('company_bank_accounts')
      .select('account_number, bank_name, swift')
      .eq('id', inv.bank_account_id)
      .eq('company_id', inv.company_id)
      .maybeSingle()
    if (acc) account = cleanAccount(acc.account_number)
  }

  let number = inv.number as string | null
  let seq = inv.number_seq as number | null
  let period = inv.number_period as string | null
  let numberSeries = (inv.number_series as string | null) ?? null
  // Numer pobrany teraz z licznika – oddajemy go, gdy zapis wystawienia się nie uda (inaczej dziura w numeracji)
  let allocated: { series: string; period: string; seq: number } | null = null
  if (!number) {
    // Serie numeracji: z Ustawień faktur albo (bez ustawień) kontynuacja wzorów z faktur sprzedaży w KSeF
    const ctx = await numberingContext(String(inv.company_id))
    const isKor = isCorrectionKind(inv.kind)
    const isPro = inv.kind === 'PRO'
    const chosen =
      isKor || isPro
        ? null
        : resolveSeries(ctx, inv.number_pattern as string | null, { splitPayment: !!inv.split_payment })
    const reset = chosen?.reset ?? ctx.main.reset
    const series = isKor ? 'KOR' : isPro ? 'PRO' : chosen!.key
    const pattern = isKor ? ctx.correction : isPro ? DEFAULT_PROFORMA_PATTERN : chosen!.pattern
    numberSeries = series
    period = numberPeriod(inv.issue_date, reset)
    // Daty w jednej numeracji idą po kolei: nie dajemy numeru „wstecz” przed fakturą już wystawioną z późniejszą datą
    if (!isPro) {
      const last = await lastInSequence(
        supabase,
        String(inv.company_id),
        pattern,
        reset,
        inv.issue_date,
        invoiceId,
      ).catch(() => null)
      const conflict = issueDateConflict(last, inv.issue_date, todayWarsaw())
      if (conflict) return { error: conflict }
    }
    // Do 5 prób, gdyby numer był już zajęty (np. wpisany ręcznie wcześniej)
    for (let attempt = 0; attempt < 5 && !number; attempt++) {
      const { data: n, error } = await supabase.rpc('next_invoice_number', {
        p_company_id: String(inv.company_id),
        p_series: series,
        p_period: period,
      })
      if (error) return { error: safeErrorText(error.message) }
      // Numer nie może być niższy niż już zajęte (faktury z KSeF, wcześniejsze w aplikacji)
      // (bez licznika: ten właśnie zwiększyliśmy, liczyłby się podwójnie i numer przeskakiwał o 1)
      const floor = await usedSeqFloor(supabase, String(inv.company_id), pattern, reset, inv.issue_date, series, false)
      const seqNo = Math.max(Number(n), floor + 1)
      if (seqNo > Number(n)) {
        // Tylko w górę: równoległe wystawienie mogło już przesunąć licznik dalej (cofnięcie = ten sam numer dwa razy)
        await supabase
          .from('invoice_counters')
          .update({ last_number: seqNo, updated_at: new Date().toISOString() })
          .eq('company_id', inv.company_id)
          .eq('series', series)
          .eq('period', period)
          .lt('last_number', seqNo)
      }
      const candidate = formatInvoiceNumber(pattern, seqNo, inv.issue_date)
      const { count } = await supabase
        .from('sales_invoices')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', inv.company_id)
        .eq('number', candidate)
        .neq('status', 'cancelled')
      if (!count) {
        number = candidate
        seq = seqNo
        allocated = { series, period, seq: seqNo }
      }
    }
    if (!number) return { error: 'Nie udało się nadać numeru, spróbuj ponownie' }
  }

  const { error } = await supabase
    .from('sales_invoices')
    .update({
      status: 'issued',
      number,
      number_seq: seq,
      number_period: period,
      number_series: numberSeries,
      seller,
      bank_account: account,
      // Link do płatności: publiczny link (/f/[token]/zaplac) potrzebny od razu, żeby był na fakturze
      ...(inv.payment_link && !inv.share_token
        ? {
            share_token: crypto.randomBytes(18).toString('base64url'),
            share_token_expires_at: shareLinkExpiry(inv.issue_date as string | null),
          }
        : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', invoiceId)
  if (error) {
    // Awaria bazy po pobraniu numeru: licznik wraca o jeden (tylko gdy nikt w międzyczasie nie wziął następnego),
    // więc ponowne „Wystaw” dostaje ten sam numer – bez dziury w numeracji (test)
    if (allocated) {
      await supabase
        .from('invoice_counters')
        .update({ last_number: allocated.seq - 1, updated_at: new Date().toISOString() })
        .eq('company_id', inv.company_id)
        .eq('series', allocated.series)
        .eq('period', allocated.period)
        .eq('last_number', allocated.seq)
        .then(
          () => null,
          () => null,
        )
    }
    return { error: safeErrorText(error.message) }
  }
  // Szablon i logo z chwili wystawienia: faktura z historii wygląda tak samo jak dziś
  await snapshotInvoicePrint(invoiceId, String(inv.company_id))
  if (inv.kind === 'KOR' && inv.corrected_invoice_id)
    await releaseWhenZeroed(String(inv.company_id), String(inv.corrected_invoice_id)).catch(e =>
      console.error('[korekta] zwolnienie zlecenia:', (e as Error).message),
    )
  return { number }
}

/**
 * Faktura skorygowana do zera działa jak anulowana (przyjętej przez KSeF anulować się nie da): zlecenie, godziny,
 * wypożyczenie, miesiąc najmu albo karnet można zafakturować od nowa.
 */
async function releaseWhenZeroed(companyId: string, originalId: string): Promise<void> {
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('sales_invoices')
      .select('id, gross_total')
      .eq('company_id', companyId)
      .eq('status', 'issued')
      .or(`id.eq.${originalId},corrected_invoice_id.eq.${originalId}`),
  )
  if (error) throw new Error(error.message)
  const original = data.find(r => r.id === originalId)
  const left = data.reduce((s, r) => s + Number(r.gross_total ?? 0), 0)
  if (!original || !(Number(original.gross_total) > 0) || Math.abs(left) >= 0.005) return
  const { releaseModuleRecords } = await import('@/lib/modules/invoice-source-server')
  await releaseModuleRecords(companyId, originalId)
}

export async function saveItems(invoiceId: string, items: Record<string, unknown>[]) {
  const supabase = createServiceRoleClient()
  // Usunięcie i wstawienie w jednej transakcji z blokadą faktury (migracja 289): dwa równoczesne zapisy
  // (np. dwie osoby na tym samym szkicu) nie dublują już pozycji. Bez migracji – po staremu.
  const rpc = await supabase.rpc('misk_replace_invoice_items', {
    p_invoice_id: invoiceId,
    p_items: items.map(i => ({ ...i, invoice_id: invoiceId })),
  })
  if (!rpc.error) return null
  if (!/misk_replace_invoice_items|schema cache|Could not find the function/i.test(rpc.error.message))
    return rpc.error.message
  const del = await supabase.from('sales_invoice_items').delete().eq('invoice_id', invoiceId)
  if (del.error) return del.error.message
  if (!items.length) return null
  const ins = await supabase.from('sales_invoice_items').insert(items.map(i => ({ ...i, invoice_id: invoiceId })))
  return ins.error?.message ?? null
}
