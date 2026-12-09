import { cleanNip } from '@/lib/invoicing/validators'
import { compact, containsToken, round2, words } from './text'

/**
 * Dopasowanie wydatków (obciążeń) z wyciągu do faktur zakupowych pobranych z KSeF (subject_type = 'Subject2')
 * oraz rozpoznawanie operacji, które nie wymagają faktury (ZUS, podatki, wynagrodzenia, opłaty bankowe…).
 * Same obliczenia, bez bazy — używane przy imporcie wyciągu, na liście operacji i na stronie faktury.
 */

export interface PurchaseInvoice {
  id: string
  number: string | null
  seller_name: string | null
  seller_nip: string | null
  issue_date: string | null
  currency: string
  net: number
  vat: number
  gross: number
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
    t.match(/Kwota VAT:?\s*([\d ]+(?:[.,]\d{1,2})?)\W+ID Dostawcy:?\s*([\d -]+)\W*(?:Nr faktury lub okres zbiorczo[śs]ci:?\s*(.*?)\s*(?:,?\s*Tytu[łl]:.*)?)?$/i)
  if (!m) return null
  const vat = Number(m[1].replace(/\s/g, '').replace(',', '.'))
  if (!Number.isFinite(vat)) return null
  const nip = cleanNip(m[2])
  return { vat: round2(vat), nip: nip.length === 10 ? nip : null, invoice: (m[3] ?? '').trim() || null }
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
  { reason: 'podatek', re: /URZ[ĄA]D SKARBOWY|\bUS\s+[A-ZŁŚŻŹĆŃÓ]|MIKRORACHUN|\/TI\/|\bPIT[- ]?\d|\bCIT[- ]?\d|\bVAT[- ]?7|\bJPK\b|PODATEK|\bPPE\b/i },
  { reason: 'wynagrodzenie', re: /WYNAGRODZ|\bPENSJA\b|\bP[ŁL]ACA\b|LISTA P[ŁL]AC|UMOWA ZLECEN|UMOWA O DZIE[ŁL]O/i },
  {
    reason: 'opłata bankowa',
    re: /PROWIZJ|OP[ŁL]ATA ZA|OP[ŁL]ATA MIES|OP[ŁL](ATA|\.)? ?(ZA )?(PRZEL|PRZELEW|POLECEN|ZLECEN|EXPRESS|ELIXIR|SORBNET|BLIK|SMS|KART|WYP[ŁL]AT|WP[ŁL]AT|PROWADZ|ZEW)|SPLIT[- ]?PAYMENT.{0,20}(OP[ŁL]|PROW)|\bODSETKI\b|KAPITALIZACJ|PROW\. ?ZA|OPŁ\.|ABONAMENT ZA KONTO|PROWADZENIE RACHUNKU/i,
  },
  { reason: 'przelew własny', re: /PRZELEW W[ŁL]ASNY|MI[ĘE]DZY RACHUNKAMI|NA RACHUNEK W[ŁL]ASNY|\bLOKAT|ZASILENIE RACHUNKU|WYP[ŁL]ATA W[ŁL]ASNA|WP[ŁL]ATA W[ŁL]ASNA/i },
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
const daysBetween = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000)

/** Ranking faktur zakupowych dla jednego wydatku (kwota z wyciągu jest ujemna). */
export function rankPurchaseCandidates(tx: TxLike, invoices: PurchaseInvoice[]): PurchaseCandidate[] {
  const amount = round2(Math.abs(tx.amount) - (tx.matched_amount ?? 0))
  if (tx.amount >= 0 || amount <= 0) return []
  const mpp = parseSplitPayment(tx.title)
  const title = compact(`${tx.title ?? ''} ${mpp?.invoice ?? ''}`)
  const nips = new Set((`${tx.title ?? ''} ${tx.counterparty_name ?? ''}`.match(/\d[\d -]{8,12}\d/g) ?? []).map(cleanNip).filter(n => n.length === 10))
  if (mpp?.nip) nips.add(mpp.nip)
  const payee = words(tx.counterparty_name || tx.title)
  const ref = referencedInvoice(mpp)
  const out: PurchaseCandidate[] = []
  for (const inv of invoices) {
    if ((inv.currency || 'UAH') !== (tx.currency || 'UAH')) continue
    const remaining = round2(Math.max(0, inv.gross - inv.paid_amount))
    if (remaining <= 0) continue
    let score = 0
    const reasons: string[] = []
    let split = false
    let vatAmount: number | null = null

    const num = compact(inv.number)
    if (num.length >= 3 && containsToken(title, num)) {
      score += 60
      reasons.push('numer faktury w tytule')
    } else if (num.length >= 5) {
      const short = compact((inv.number ?? '').replace(/\/?(20\d{2})$/, ''))
      if (short.length >= 4 && containsToken(title, short)) {
        score += 40
        reasons.push('numer faktury (skrócony) w tytule')
      }
    }

    // Przelew wskazuje wprost inną fakturę (np. „Nr faktury: FS 172/07/2026”) — ta faktura raczej nie pasuje
    const otherInvoice = !!ref && !reasons.some(r => r.startsWith('numer')) && !(num.length >= 3 && ref.includes(num))
    // Zapłata długo przed wystawieniem faktury to nie zapłata tej faktury (zaliczki trwają zwykle kilka dni)
    const daysAfterIssue = inv.issue_date && tx.booking_date ? daysBetween(tx.booking_date, inv.issue_date) : 0
    if (daysAfterIssue < -30) continue

    // Kwota: całość brutto albo — przy podzielonej płatności — część netto z rachunku głównego lub sam VAT
    const vat = round2(inv.vat)
    if (near(amount, remaining)) {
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
    const sellerWords = words(inv.seller_name)
    const common = [...sellerWords].filter(w => payee.has(w)).length
    if (sellerWords.size && common) {
      score += Math.min(20, Math.round((common / sellerWords.size) * 20))
      reasons.push('nazwa odbiorcy')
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
      amount: round2(Math.min(amount, remaining)),
      split_payment: split,
      vat_amount: vatAmount,
    })
  }
  return out.sort((a, b) => b.score - a.score || (b.issue_date ?? '').localeCompare(a.issue_date ?? '')).slice(0, 8)
}

const amountHit = (c: PurchaseCandidate) => c.reasons.some(r => r === 'kwota zgodna' || r.includes('split payment'))
const numberHit = (c: PurchaseCandidate) => c.reasons.some(r => r.startsWith('numer'))

/**
 * Automatyczny wybór: numer faktury + zgodna kwota, albo zgodna kwota + NIP/nazwa odbiorcy bez konkurencji,
 * albo kilka faktur z numerami w tytule, których suma równa się przelewowi.
 */
export function autoPickPurchase(tx: TxLike, invoices: PurchaseInvoice[]): PurchaseCandidate[] | null {
  const amount = round2(Math.abs(tx.amount) - (tx.matched_amount ?? 0))
  const c = rankPurchaseCandidates(tx, invoices)
  if (!c.length) return null
  // Pełny numer faktury w tytule i ta sama kwota w tej samej walucie: łączymy od razu (9.12.2026)
  const sure = surePurchase(tx, c, invoices)
  if (sure) return [sure]
  const [best, second] = c
  // Wątpliwe dopasowania zostają tylko jako propozycje
  if (best.reasons.includes('w tytule inny numer faktury') || best.reasons.includes('zapłata przed wystawieniem faktury')) return null
  if (numberHit(best) && amountHit(best) && (!second || second.score < best.score)) return [best]
  if (amountHit(best) && best.score >= 55 && (!second || second.score <= best.score - 20)) return [best]
  const byNumber = c.filter(numberHit)
  if (byNumber.length > 1) {
    const sum = round2(byNumber.reduce((s, x) => s + x.remaining, 0))
    if (near(sum, amount)) return byNumber.map(x => ({ ...x, amount: x.remaining }))
  }
  return null
}

/**
 * Pewne dopasowanie: pełny numer faktury (min. 5 znaków) stoi w tytule przelewu jako osobny ciąg, kwota zgadza się
 * co do grosza w tej samej walucie i jest to jedyna taka faktura. Nie łączymy, gdy tytuł wskazuje inną fakturę,
 * zapłacono ponad 7 dni przed wystawieniem albo w tytule jest numer podatkowy inny niż sprzedawcy.
 * Różne kwoty zostają propozycją.
 */
export function surePurchase(tx: TxLike, ranked: PurchaseCandidate[], invoices: PurchaseInvoice[]): PurchaseCandidate | null {
  const title = compact(`${tx.title ?? ''} ${parseSplitPayment(tx.title)?.invoice ?? ''}`)
  const hits = ranked.filter(x => {
    const num = compact(x.number)
    return (
      num.length >= 5 &&
      /\d/.test(num) &&
      containsToken(title, num) &&
      x.reasons.includes('kwota zgodna') &&
      !x.reasons.includes('w tytule inny numer faktury') &&
      !x.reasons.includes('zapłata przed wystawieniem faktury')
    )
  })
  if (hits.length !== 1) return null
  const inv = invoices.find(i => i.id === hits[0].id)
  const nips = (`${tx.title ?? ''}`.match(/\d[\d -]{8,12}\d/g) ?? []).map(cleanNip).filter(n => n.length === 10)
  const sellerNip = cleanNip(inv?.seller_nip ?? '')
  if (nips.length && sellerNip.length === 10 && !nips.includes(sellerNip)) return null
  return hits[0]
}

/**
 * Ostrzeżenia przy ręcznym łączeniu wydatku z fakturą zakupową. Serwer wymaga potwierdzenia,
 * gdy przelew wskazuje inną fakturę albo zapłacono go ponad 30 dni przed jej wystawieniem.
 */
export function purchaseMatchWarnings(tx: Pick<TxLike, 'title' | 'booking_date'>, inv: Pick<PurchaseInvoice, 'number' | 'issue_date'>): string[] {
  const out: string[] = []
  const ref = referencedInvoice(parseSplitPayment(tx.title))
  const num = compact(inv.number)
  if (ref && num.length >= 3 && !ref.includes(num) && !containsToken(compact(tx.title), num)) {
    out.push(`Przelew wskazuje fakturę ${parseSplitPayment(tx.title)?.invoice}, a nie ${inv.number}.`)
  }
  if (inv.issue_date && tx.booking_date) {
    const d = daysBetween(tx.booking_date, inv.issue_date)
    if (d < -30) out.push(`Przelew z ${tx.booking_date} jest o ${-d} dni wcześniejszy niż faktura ${inv.number ?? ''} (${inv.issue_date}).`)
  }
  return out
}

/** Status płatności faktury zakupowej po zmianie zapłaconej kwoty. */
export function purchaseStatus(gross: number, paid: number): 'unpaid' | 'partial' | 'paid' {
  if (gross > 0 && paid >= gross - 0.005) return 'paid'
  if (paid > 0.005) return 'partial'
  return 'unpaid'
}
