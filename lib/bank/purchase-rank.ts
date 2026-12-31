import { hasCompanyCodeLength, hasTaxIdLength, taxIdsInText } from '@/lib/country/ua/ids'
import { cleanNip } from '@/lib/invoicing/validators'
import { compact, containsToken, ksefInTitle, remember, words } from './text'
import { round2 } from '@/lib/utils'

/**
 * Dopasowanie wydatków (obciążeń) z wyciągu do faktur zakupowych pobranych z KSeF (subject_type = 'Subject2')
 * oraz rozpoznawanie operacji, które nie wymagają faktury (ZUS, podatki, wynagrodzenia, opłaty bankowe…).
 * Same obliczenia, bez bazy — używane przy imporcie wyciągu, na liście operacji i na stronie faktury.
 */

export interface PurchaseInvoice {
  id: string
  number: string | null
  ksef_number?: string | null
  seller_name: string | null
  seller_nip: string | null
  issue_date: string | null
  currency: string
  net: number
  vat: number
  gross: number
  /** brutto w PLN (kurs НБУ) — dla faktur w walutach obcych */
  gross_pln?: number | null
  paid_amount: number
  payment_status: string
}

export interface TxLike {
  amount: number
  matched_amount: number
  currency: string
  booking_date: string
  title: string | null
  counterparty_name: string | null
}

export interface PurchaseCandidate {
  source: 'purchase'
  id: string
  number: string | null
  seller_name: string | null
  issue_date: string | null
  currency: string
  gross: number
  remaining: number
  score: number
  reasons: string[]
  /** kwota, jaką proponujemy zaksięgować na tę fakturę */
  amount: number
  split_payment: boolean
  vat_amount: number | null
  /** ile z operacji (w walucie rachunku) zużywa to powiązanie, gdy faktura jest w innej walucie */
  tx_amount?: number
}

/** Komunikat przelewu w mechanizmie podzielonej płatności: /VAT/123,45/IDC/1234567890/INV/FV 1/2026/TXT/... */
export interface SplitPayment {
  vat: number
  nip: string | null
  invoice: string | null
}

export function parseSplitPayment(title: string | null | undefined): SplitPayment | null {
  const t = (title ?? '').replace(/\s+/g, ' ')
  // Format standardowy (/VAT/…/IDC/…/INV/…) albo opisowy z wyciągów PKO i innych banków:
  // „Kwota VAT:36,00 ID Dostawcy:5921843983 Nr faktury lub okres zbiorczości:FS 172/07/2026”
  const m =
    t.match(/\/VAT\/\s*([\d ]+(?:[.,]\d{1,2})?)\s*\/IDC\/\s*([^/]*)\/INV\/\s*(.*?)\s*(?:\/TXT\/|$)/i) ??
    t.match(
      /Kwota VAT:?\s*([\d ]+(?:[.,]\d{1,2})?)\W+ID Dostawcy:?\s*([\d -]+)\W*(?:Nr faktury lub okres zbiorczo[śs]ci:?\s*(.*?)\s*(?:,?\s*Tytu[łl]:.*)?)?$/i,
    )
  if (!m) return null
  const vat = Number(m[1].replace(/\s/g, '').replace(',', '.'))
  if (!Number.isFinite(vat)) return null
  const nip = cleanNip(m[2])
  return { vat: round2(vat), nip: hasTaxIdLength(nip) ? nip : null, invoice: (m[3] ?? '').trim() || null }
}

/** Numer faktury wskazany w komunikacie MPP, jeśli to konkretna faktura (nie proforma, zamówienie czy zestawienie). */
function referencedInvoice(mpp: SplitPayment | null): string | null {
  const ref = mpp?.invoice
  // Pomijamy proformy, zamówienia, zestawienia, kilka numerów naraz i numery KSeF (NIP-data-…)
  if (!ref || /PRO ?-?FORMA|ZAM[OÓ]WIE|ZESTAWIE|OKRES|,|^\d{10}-\d{8}-/i.test(ref.trim())) return null
  const c = compact(ref)
  return c.length >= 5 && /\d/.test(c) ? c : null
}

const NO_INVOICE: { reason: string; re: RegExp }[] = [
  { reason: 'ZUS', re: /\bZUS\b|ZAK[ŁL]AD UBEZPIECZE[ŃN] SPO[ŁL]ECZNYCH|\bPUE ZUS\b/i },
  {
    reason: 'podatek',
    re: /URZ[ĄA]D SKARBOWY|\bUS\s+[A-ZŁŚŻŹĆŃÓ]|MIKRORACHUN|\/TI\/|\bPIT[- ]?\d|\bCIT[- ]?\d|\bVAT[- ]?7|\bJPK\b|PODATEK|\bPPE\b/i,
  },
  { reason: 'wynagrodzenie', re: /WYNAGRODZ|\bPENSJA\b|\bP[ŁL]ACA\b|LISTA P[ŁL]AC|UMOWA ZLECEN|UMOWA O DZIE[ŁL]O/i },
  {
    reason: 'opłata bankowa',
    re: /PROWIZJ|OP[ŁL]ATA ZA|OP[ŁL]ATA MIES|OP[ŁL](ATA|\.)? ?(ZA )?(PRZEL|PRZELEW|POLECEN|ZLECEN|EXPRESS|ELIXIR|SORBNET|BLIK|SMS|KART|WYP[ŁL]AT|WP[ŁL]AT|PROWADZ|ZEW)|SPLIT[- ]?PAYMENT.{0,20}(OP[ŁL]|PROW)|\bODSETKI\b|KAPITALIZACJ|PROW\. ?ZA|OPŁ\.|ABONAMENT ZA KONTO|PROWADZENIE RACHUNKU/i,
  },
  {
    reason: 'przelew własny',
    re: /PRZELEW W[ŁL]ASNY|MI[ĘE]DZY RACHUNKAMI|NA RACHUNEK W[ŁL]ASNY|\bLOKAT|ZASILENIE RACHUNKU|WYP[ŁL]ATA W[ŁL]ASNA|WP[ŁL]ATA W[ŁL]ASNA/i,
  },
  { reason: 'rachunek VAT', re: /RACHUNEK VAT|PRZEKSI[ĘE]GOWANIE.{0,20}VAT|Z RACHUNKU VAT|NA RACHUNEK VAT/i },
]

const BANK_FEE_TITLE = /^\s*(OP[ŁL](ATA|\.)|PROWIZJ|PROW\.)/i

/** Powód, dla którego operacja nie potrzebuje faktury (null = powinna mieć fakturę). */
export function noInvoiceReason(tx: Pick<TxLike, 'title' | 'counterparty_name'>): string | null {
  const text = `${tx.counterparty_name ?? ''} ${tx.title ?? ''}`
  // Przelew w podzielonej płatności zawsze dotyczy faktury
  if (parseSplitPayment(tx.title)) return null
  // Operacja bez kontrahenta zaczynająca się od „OPŁATA” / „PROWIZJA” to opłata banku
  if (!(tx.counterparty_name ?? '').trim() && BANK_FEE_TITLE.test(tx.title ?? '')) return 'opłata bankowa'
  for (const r of NO_INVOICE) if (r.re.test(text)) return r.reason
  return null
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.01

/**
 * Główny numer kolejny faktury: najdłuższy ciąg cyfr (min. 3) poza rokiem, np. FS/03/26/08/01175 → 01175,
 * FS 803/MAG/10/2026 → 803. Przelewy zbiorcze podają często tylko te końcówki („803,801,800” / „01175, 01358”).
 */
export function invoiceSerial(number: string | null | undefined): string | null {
  const parts = (number ?? '').match(/\d+/g) ?? []
  const cands = parts.filter(p => p.length >= 3 && !/^20\d{2}$/.test(p))
  if (!cands.length) return null
  return cands.sort((a, b) => b.length - a.length)[0]
}

/** Czy w tytule jest osobny token z tym numerem (także bez zer wiodących). */
function titleHasSerial(rawTitle: string, serial: string): boolean {
  const strip = (x: string) => x.replace(/^0+/, '') || '0'
  const want = strip(serial)
  if (want.length < 3) return false
  return (rawTitle.match(/\d+/g) ?? []).some(t => t.length >= 3 && strip(t) === want)
}

/** Zakup w sklepie internetowym / na Allegro, BLIK-iem albo kartą: odbiorcą jest serwis, a nie sprzedawca z faktury. */
const ONLINE_SHOP =
  /prom\.ua|rozetka|розетка|\bolx\b|liqpay|wayforpay|fondy|monopay|allegro|\bblik\b|kod mobilny|p[łl]atno[śs][ćc] web|\.pl\b|\.com\b|\.eu\b|https?:|www\./i

/** Kwoty w walucie oryginalnej z opisu płatności kartą, np. „Kwota oryg.: 169,40 USD”, „kwota oryg. 538,33 USD”. */
export function originalAmounts(title: string | null | undefined, currency: string): number[] {
  const out: number[] = []
  const re = new RegExp(`(\\d[\\d ]{0,9}[.,]\\d{2})\\s*${currency}\\b`, 'gi')
  for (const m of (title ?? '').matchAll(re)) {
    const v = Number(m[1].replace(/\s/g, '').replace(',', '.'))
    if (Number.isFinite(v) && v > 0) out.push(round2(v))
  }
  return out
}

/** Skrót nazwy z pierwszych słów (Amazon Web Services → aws), żeby rozpoznać „AWS EMEA” na wyciągu. */
const acronym = remember((name): string | null => {
  const w = [...words(name)]
  if (w.length < 3) return null
  return w
    .slice(0, 3)
    .map(x => x[0])
    .join('')
})

/** Numer z separatorami „/” i bez zer wiodących w grupach cyfr: „FV 01/08/2026” → „FV/1/8/2026”. */
export const looseNumber = remember(s =>
  s
    .toUpperCase()
    .replace(/\d+/g, d => d.replace(/^0+(?=\d)/, ''))
    .replace(/[^A-Z0-9]+/g, '/')
    .replace(/^\/|\/$/g, ''),
)

/** Kurs z banku (karta) zwykle trochę gorszy niż НБУ: akceptujemy od -3% do +7% kwoty w PLN wg НБУ. */
const FX_LOW = 0.97
const FX_HIGH = 1.07
const daysBetween = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000)

/** Ranking faktur zakupowych dla jednego wydatku (kwota z wyciągu jest ujemna). */
export function rankPurchaseCandidates(tx: TxLike, invoices: PurchaseInvoice[]): PurchaseCandidate[] {
  const amount = round2(Math.abs(tx.amount) - (tx.matched_amount ?? 0))
  if (tx.amount >= 0 || amount <= 0) return []
  const mpp = parseSplitPayment(tx.title)
  const title = compact(`${tx.title ?? ''} ${mpp?.invoice ?? ''}`)
  const nips = new Set(taxIdsInText(`${tx.title ?? ''} ${tx.counterparty_name ?? ''}`))
  if (mpp?.nip) nips.add(mpp.nip)
  // Nazwa odbiorcy bywa w samym tytule (płatności kartą, „ROLKA … EKIPA ON AIR”)
  const payee = words(`${tx.counterparty_name ?? ''} ${tx.title ?? ''}`)
  const ref = referencedInvoice(mpp)
  const looseTitle = `/${looseNumber(`${tx.title ?? ''} ${mpp?.invoice ?? ''}`)}/`
  const out: PurchaseCandidate[] = []
  for (const inv of invoices) {
    const invCur = (inv.currency || 'UAH').toUpperCase().replace(/[^A-Z]/g, '')
    const txCur = (tx.currency || 'UAH').toUpperCase()
    // Faktura w walucie obcej zapłacona z rachunku w PLN (najczęściej kartą): kwota oryginalna z opisu albo przeliczenie kursem
    const foreign = invCur !== txCur
    if (foreign && txCur !== 'UAH') continue
    const remaining = round2(Math.max(0, inv.gross - inv.paid_amount))
    if (remaining <= 0) continue
    let score = 0
    const reasons: string[] = []
    let split = false
    let vatAmount: number | null = null
    let txAmount: number | undefined

    const num = compact(inv.number)
    const sellerKnown =
      (!!inv.seller_nip && nips.has(cleanNip(inv.seller_nip))) ||
      (() => {
        const sw = words(inv.seller_name)
        const ab = acronym(inv.seller_name)
        const common = [...sw].filter(w => payee.has(w)).length
        return (!!ab && payee.has(ab)) || (sw.size > 0 && common / sw.size >= 0.5)
      })()
    const loose = looseNumber(inv.number)
    const byKsef = ksefInTitle(tx.title, inv.ksef_number)
    if (byKsef === 'this') {
      score += 80
      reasons.push('numer eFaktury w tytule')
    } else if (num.length >= 3 && containsToken(title, num)) {
      score += 60
      reasons.push('numer faktury w tytule')
    } else if (loose.length >= 5 && /\d/.test(loose) && containsToken(looseTitle, loose)) {
      // „01/08/2026” w tytule, a faktura ma numer „1/08/2026” (zera wiodące w grupach cyfr)
      score += 55
      reasons.push('numer faktury w tytule')
    } else {
      const short = num.length >= 5 ? compact((inv.number ?? '').replace(/\/?(20\d{2})$/, '')) : ''
      const serial = invoiceSerial(inv.number)
      if (short.length >= 4 && containsToken(title, short)) {
        score += 40
        reasons.push('numer faktury (skrócony) w tytule')
      } else if (serial && sellerKnown && titleHasSerial(`${tx.title ?? ''} ${mpp?.invoice ?? ''}`, serial)) {
        // Przelew zbiorczy do tego dostawcy z samymi końcówkami numerów („803,801,800” / „01175, 01358”)
        score += 40
        reasons.push('numer faktury (końcówka) w tytule')
      }
    }

    // Przelew wskazuje wprost inną fakturę (np. „Nr faktury: FS 172/07/2026”) — ta faktura raczej nie pasuje
    const otherInvoice =
      !reasons.some(r => r.startsWith('numer')) &&
      (byKsef === 'other' || (!!ref && !(num.length >= 3 && ref.includes(num))))
    // Zapłata długo przed wystawieniem faktury to nie zapłata tej faktury (zaliczki trwają zwykle kilka dni)
    const daysAfterIssue = inv.issue_date && tx.booking_date ? daysBetween(tx.booking_date, inv.issue_date) : 0
    if (daysAfterIssue < -30) continue

    // Kwota: całość brutto albo — przy podzielonej płatności — część netto z rachunku głównego lub sam VAT
    const vat = round2(inv.vat)
    if (foreign) {
      const orig = originalAmounts(tx.title, invCur)
      const grossPln = Number(inv.gross_pln ?? 0)
      const ratio = grossPln > 0 ? amount / grossPln : 0
      if (orig.some(o => near(o, remaining))) {
        score += 30
        reasons.push(`kwota ${invCur} w opisie zgodna`)
      } else if (
        !orig.length &&
        remaining === round2(inv.gross) &&
        ratio >= FX_LOW &&
        ratio <= FX_HIGH &&
        daysAfterIssue >= -2 &&
        daysAfterIssue <= 20
      ) {
        score += 20
        reasons.push('kwota po przeliczeniu kursu')
      } else continue
      txAmount = amount
    } else if (near(amount, remaining)) {
      score += 30
      reasons.push('kwota zgodna')
      if (mpp) {
        split = true
        vatAmount = mpp.vat
      }
    } else if (vat > 0 && near(amount, round2(remaining - vat)) && (mpp || remaining === round2(inv.gross))) {
      score += mpp ? 30 : 20
      reasons.push('kwota netto (split payment)')
      split = true
      vatAmount = vat
    } else if (vat > 0 && near(amount, vat) && mpp) {
      score += 25
      reasons.push('VAT (split payment)')
      split = true
      vatAmount = vat
    } else if (amount < remaining) {
      score += 5
      reasons.push('zapłata częściowa')
    } else if (score > 0) {
      reasons.push('przelew większy niż faktura')
    } else continue

    if (mpp && vat > 0 && near(mpp.vat, vat) && !reasons.includes('VAT (split payment)')) {
      score += 15
      reasons.push('VAT z komunikatu MPP')
      split = true
      vatAmount = vat
    }
    if (inv.seller_nip && nips.has(cleanNip(inv.seller_nip))) {
      score += 25
      reasons.push('NIP sprzedawcy')
    }
    // Zakup na Allegro / w sklepie internetowym (BLIK, karta): ta sama kwota i dzień zakupu ±kilka dni od faktury
    if (
      !foreign &&
      reasons.includes('kwota zgodna') &&
      ONLINE_SHOP.test(`${tx.counterparty_name ?? ''} ${tx.title ?? ''}`) &&
      daysAfterIssue >= -3 &&
      daysAfterIssue <= 10
    ) {
      score += 20
      reasons.push('zakup w sklepie internetowym')
    }
    const sellerWords = words(inv.seller_name)
    const common = [...sellerWords].filter(w => payee.has(w)).length
    const abbr = acronym(inv.seller_name)
    if (abbr && payee.has(abbr)) {
      score += 20
      reasons.push('nazwa odbiorcy')
    } else if (sellerWords.size && common) {
      score += Math.min(20, Math.round((common / sellerWords.size) * 20))
      reasons.push('nazwa odbiorcy')
    } else if (
      sellerWords.size &&
      [...words(tx.counterparty_name)].some(w => /[a-z]{3}/.test(w)) &&
      !/\bzwrot/i.test(tx.title ?? '') &&
      !(inv.seller_nip && nips.has(cleanNip(inv.seller_nip))) &&
      !ONLINE_SHOP.test(`${tx.counterparty_name ?? ''} ${tx.title ?? ''}`)
    ) {
      // Przelew poszedł do kogoś innego niż sprzedawca (np. trzech podwykonawców z numerami „01/08/2026”,
      // przeksięgowanie VAT na własny rachunek) — sam numer czy kwota tego nie przesądzają
      score -= 40
      reasons.push(OTHER_PAYEE)
    }
    if (otherInvoice) {
      score -= 30
      reasons.push('w tytule inny numer faktury')
    }
    if (inv.issue_date && tx.booking_date) {
      const d = daysAfterIssue
      if (d < -7) {
        score -= 15
        reasons.push('zapłata przed wystawieniem faktury')
      } else if (d <= 90) {
        score += 5
        reasons.push('data pasuje')
      }
    }
    out.push({
      source: 'purchase',
      id: inv.id,
      number: inv.number,
      seller_name: inv.seller_name,
      issue_date: inv.issue_date,
      currency: inv.currency,
      gross: round2(inv.gross),
      remaining,
      score,
      reasons,
      amount: foreign ? remaining : round2(Math.min(amount, remaining)),
      split_payment: split,
      vat_amount: vatAmount,
      ...(txAmount !== undefined ? { tx_amount: txAmount } : {}),
    })
  }
  out.sort((a, b) => b.score - a.score || (b.issue_date ?? '').localeCompare(a.issue_date ?? ''))
  // Przelew zbiorczy może wymieniać więcej faktur niż 8 — te z numerem w tytule zostają wszystkie
  const top = out.slice(0, 8)
  const extra = out.slice(8).filter(x => x.reasons.some(r => r.startsWith('numer')))
  return [...top, ...extra]
}

/** Odbiorca przelewu nie ma nic wspólnego ze sprzedawcą faktury. */
export const OTHER_PAYEE = 'inny odbiorca przelewu'

const amountHit = (c: PurchaseCandidate) =>
  c.reasons.some(r => r === 'kwota zgodna' || r.includes('split payment') || r.endsWith('w opisie zgodna'))
const fxApprox = (c: PurchaseCandidate) => c.reasons.includes('kwota po przeliczeniu kursu')
const nameHit = (c: PurchaseCandidate) => c.reasons.includes('nazwa odbiorcy') || c.reasons.includes('NIP sprzedawcy')
const numberHit = (c: PurchaseCandidate) => c.reasons.some(r => r.startsWith('numer'))

/**
 * Automatyczny wybór: numer faktury + zgodna kwota, albo zgodna kwota + NIP/nazwa odbiorcy bez konkurencji,
 * albo kilka faktur z numerami w tytule, których suma równa się przelewowi.
 */
export function autoPickPurchase(tx: TxLike, invoices: PurchaseInvoice[]): PurchaseCandidate[] | null {
  const amount = round2(Math.abs(tx.amount) - (tx.matched_amount ?? 0))
  const all = rankPurchaseCandidates(tx, invoices)
  // Pełny numer faktury w tytule i ta sama kwota w tej samej walucie: łączymy od razu, także gdy nazwa sprzedawcy
  // z faktury nie przypomina odbiorcy przelewu (np. „HANDELSGESELLSCHAFT” vs „METALCOOP”) – 9.12.2026
  const sure = surePurchase(tx, all, invoices)
  if (sure) return [sure]
  // Faktury innego sprzedawcy niż odbiorca przelewu tylko jako propozycje do ręcznego wyboru
  const c = all.filter(x => !x.reasons.includes(OTHER_PAYEE))
  if (!c.length) return null
  const [best, second] = c
  // Wątpliwe dopasowania zostają tylko jako propozycje
  // Wyjątek: rata zapłacona przed wystawieniem faktury, ale z jej numerem w tytule i do tego samego sprzedawcy
  // („FV/1/07/2026 CZ. 1” 9.07, faktura z 20.07) — do 30 dni wcześniej (dalsze odrzuca już ranking)
  const earlyButNamed = numberHit(best) && nameHit(best)
  if (
    best.reasons.includes('w tytule inny numer faktury') ||
    (best.reasons.includes('zapłata przed wystawieniem faktury') && !earlyButNamed)
  )
    return null
  if (numberHit(best) && amountHit(best) && (!second || second.score < best.score)) return [best]
  if (amountHit(best) && best.score >= 55 && (!second || second.score <= best.score - 20)) return [best]
  // Rata faktury („FMPP/43/10/2025 CZĘŚĆ 2”, „FAKTURA NUMER 1/09/2026 CZ. 1”): numer w tytule, przelew do tego sprzedawcy,
  // kwota mniejsza niż pozostało do zapłaty i żadna inna faktura nie pasuje numerem
  const numbered = c.filter(numberHit)
  if (
    numbered.length === 1 &&
    best.id === numbered[0].id &&
    nameHit(best) &&
    best.reasons.includes('zapłata częściowa')
  )
    return [best]
  // Płatność kartą w PLN za fakturę w walucie (bez kwoty oryginalnej w opisie): jedyna faktura tego dostawcy w zakresie kursu
  if (fxApprox(best) && nameHit(best) && c.filter(x => fxApprox(x) && nameHit(x)).length === 1) return [best]
  // Zakup na Allegro / w sklepie internetowym: jedyna faktura z tą kwotą w dniach zakupu
  const shop = c.filter(x => x.reasons.includes('zakup w sklepie internetowym'))
  if (shop.length === 1 && best.id === shop[0].id && !numberHit(best)) return [best]
  const byNumber = c.filter(numberHit)
  if (byNumber.length > 1) {
    const sum = round2(byNumber.reduce((s, x) => s + x.remaining, 0))
    if (near(sum, amount))
      return byNumber.map(x => ({ ...x, amount: x.remaining, split_payment: false, vat_amount: null }))
    // Podzielona płatność zbiorcza: z rachunku głównego schodzi brutto minus VAT, z rachunku VAT sam VAT
    const mpp = parseSplitPayment(tx.title)
    const byId = new Map(invoices.map(i => [i.id, i]))
    const vats = byNumber.map(x => round2(byId.get(x.id)?.vat ?? 0))
    const vatSum = round2(vats.reduce((s, v) => s + v, 0))
    const untouched = byNumber.every(x => near(x.remaining, x.gross))
    if (mpp && untouched && vatSum > 0 && Math.abs(vatSum - mpp.vat) <= 0.05) {
      if (Math.abs(round2(sum - vatSum) - amount) <= 0.05) {
        return byNumber.map((x, i) => ({
          ...x,
          amount: round2(x.remaining - vats[i]),
          split_payment: true,
          vat_amount: vats[i],
        }))
      }
      if (Math.abs(vatSum - amount) <= 0.05) {
        return byNumber.map((x, i) => ({ ...x, amount: vats[i], split_payment: true, vat_amount: vats[i] }))
      }
    }
  }
  // Przelew za zestawienie faktur („ZESTAWIENIE Z 19.06.26 POZ. 12-14”) bez numerów: faktury dostawcy, których suma VAT
  // zgadza się co do grosza z kwotą VAT z komunikatu MPP, a suma brutto z kwotą przelewu
  if (!byNumber.length) {
    const statement = statementSubset(tx, amount, invoices)
    if (statement) return statement
  }
  return null
}

/**
 * Pewne dopasowanie: pełny numer faktury (min. 5 znaków) stoi w tytule przelewu jako osobny ciąg, kwota zgadza się
 * co do grosza w tej samej walucie i jest to jedyna taka faktura. Nie łączymy, gdy tytuł wskazuje inną fakturę,
 * zapłacono ponad 7 dni przed wystawieniem albo w tytule jest NIP inny niż NIP sprzedawcy.
 * Różne kwoty (np. -8700 zł z numerem faktury na 3040 zł) zostają propozycją.
 */
export function surePurchase(
  tx: TxLike,
  ranked: PurchaseCandidate[],
  invoices: PurchaseInvoice[],
): PurchaseCandidate | null {
  const title = compact(`${tx.title ?? ''} ${parseSplitPayment(tx.title)?.invoice ?? ''}`)
  const hits = ranked.filter(x => {
    const num = compact(x.number)
    return (
      num.length >= 5 &&
      /\d/.test(num) &&
      containsToken(title, num) &&
      x.reasons.includes('kwota zgodna') &&
      x.tx_amount === undefined &&
      !x.reasons.includes('w tytule inny numer faktury') &&
      !x.reasons.includes('zapłata przed wystawieniem faktury')
    )
  })
  if (hits.length !== 1) return null
  const inv = invoices.find(i => i.id === hits[0].id)
  const nips = taxIdsInText(tx.title)
  const sellerNip = cleanNip(inv?.seller_nip ?? '')
  if (nips.length && hasCompanyCodeLength(sellerNip) && !nips.includes(sellerNip)) return null
  return hits[0]
}

/** Liczba pozycji zestawienia z tytułu: „POZ. 9-14” → 6, „POZYCJA 1,2” → 2. */
export function statementPositions(title: string | null | undefined): number | null {
  const t = title ?? ''
  const range = t.match(/POZ(?:YCJ[AEI])?\.?\s*(\d{1,3})\s*-\s*(\d{1,3})/i)
  if (range) {
    const n = Number(range[2]) - Number(range[1]) + 1
    return n > 0 && n <= 40 ? n : null
  }
  const list = t.match(/POZ(?:YCJ[AEI])?\.?\s*(\d{1,3}(?:\s*,\s*\d{1,3})+)/i)
  return list ? list[1].split(',').length : null
}

/**
 * Jedyny zestaw otwartych faktur dostawcy (NIP z komunikatu MPP), wystawionych do dnia przelewu, którego suma VAT
 * równa się VAT z przelewu, a suma brutto kwocie przelewu (±0,10 zł na zaokrąglenia). Gdy tytuł podaje pozycje
 * zestawienia, liczba faktur musi się zgadzać. Dwa różne pasujące zestawy → nic nie wybieramy.
 */
export function statementSubset(tx: TxLike, amount: number, invoices: PurchaseInvoice[]): PurchaseCandidate[] | null {
  const mpp = parseSplitPayment(tx.title)
  if (!mpp?.nip || !(mpp.vat > 0) || (tx.currency || 'UAH').toUpperCase() !== 'UAH') return null
  const k = statementPositions(`${tx.title ?? ''}`)
  const pool = invoices
    .filter(i => i.seller_nip && cleanNip(i.seller_nip) === mpp.nip && (i.currency || 'UAH').toUpperCase() === 'UAH')
    .filter(i => i.gross > 0 && i.vat > 0 && round2(i.gross - i.paid_amount) > 0)
    .filter(
      i =>
        !i.issue_date ||
        !tx.booking_date ||
        (daysBetween(tx.booking_date, i.issue_date) >= -3 && daysBetween(tx.booking_date, i.issue_date) <= 150),
    )
    .sort((a, b) => b.vat - a.vat)
    .slice(0, 40)
  const target = Math.round(mpp.vat * 100)
  const vats = pool.map(i => Math.round(i.vat * 100))
  const found: number[][] = []
  let steps = 0
  const pick: number[] = []
  const dfs = (from: number, vatSum: number, gross: number) => {
    if (found.length > 1 || ++steps > 300_000) return
    if (vatSum === target) {
      if ((k == null || pick.length === k) && Math.abs(gross - amount) <= 0.1) found.push([...pick])
      return
    }
    if (k != null && pick.length >= k) return
    for (let i = from; i < pool.length; i++) {
      if (vatSum + vats[i] > target) continue
      pick.push(i)
      dfs(i + 1, vatSum + vats[i], round2(gross + pool[i].gross))
      pick.pop()
    }
  }
  dfs(0, 0, 0)
  if (found.length !== 1 || steps > 300_000) return null
  const chosen = found[0].map(i => pool[i])
  const parts = chosen.map(i => {
    const remaining = round2(i.gross - i.paid_amount)
    return {
      source: 'purchase' as const,
      id: i.id,
      number: i.number,
      seller_name: i.seller_name,
      issue_date: i.issue_date,
      currency: i.currency || 'UAH',
      gross: round2(i.gross),
      remaining,
      score: 0,
      reasons: ['zestawienie: suma VAT i brutto zgodna'],
      amount: remaining,
      split_payment: true,
      vat_amount: round2(i.vat),
    }
  })
  // Zaokrąglenia w zestawieniu: nie rozliczamy więcej, niż wynosi przelew
  const over = round2(parts.reduce((s, x) => s + x.amount, 0) - amount)
  if (over > 0) {
    const last = parts[parts.length - 1]
    last.amount = round2(last.amount - over)
    if (last.amount <= 0) return null
  }
  return parts
}

/**
 * Ostrzeżenia przy ręcznym łączeniu wydatku z fakturą zakupową. Serwer wymaga potwierdzenia,
 * gdy przelew wskazuje inną fakturę albo zapłacono go ponad 30 dni przed jej wystawieniem.
 */
export function purchaseMatchWarnings(
  tx: Pick<TxLike, 'title' | 'booking_date'>,
  inv: Pick<PurchaseInvoice, 'number' | 'issue_date' | 'ksef_number'>,
): string[] {
  const out: string[] = []
  const ref = referencedInvoice(parseSplitPayment(tx.title))
  const num = compact(inv.number)
  if (ref && num.length >= 3 && !ref.includes(num) && !containsToken(compact(tx.title), num)) {
    out.push(`Przelew wskazuje fakturę ${parseSplitPayment(tx.title)?.invoice}, a nie ${inv.number}.`)
  }
  if (
    ksefInTitle(tx.title, inv.ksef_number) === 'other' &&
    !(num.length >= 3 && containsToken(compact(tx.title), num))
  ) {
    out.push(`W tytule przelewu jest numer eFaktury innej faktury niż ${inv.number ?? 'wybrana'}.`)
  }
  if (inv.issue_date && tx.booking_date) {
    const d = daysBetween(tx.booking_date, inv.issue_date)
    if (d < -30)
      out.push(
        `Przelew z ${tx.booking_date} jest o ${-d} dni wcześniejszy niż faktura ${inv.number ?? ''} (${inv.issue_date}).`,
      )
  }
  return out
}

/** Status płatności faktury zakupowej po zmianie zapłaconej kwoty. */
export function purchaseStatus(gross: number, paid: number): 'unpaid' | 'partial' | 'paid' {
  if (gross > 0 && paid >= gross - 0.005) return 'paid'
  if (paid > 0.005) return 'partial'
  return 'unpaid'
}
