import { round2 } from './text'
import { UA_NOT_TOPUP, UA_TOPUP_TITLE, sameUaSupplier, uaCodesInText, uaCompact, uaWords } from '@/lib/country/ua/prepaid'

/**
 * Konta przedpłatowe u dostawców (ОККО / WOG i karty paliwowe, Київстар i inni operatorzy, reklamy…): firma zasila
 * konto przelewem, a kolejne faktury od tego dostawcy schodzą z salda. Same obliczenia, bez bazy (lib/bank/prepaid.ts zapisuje).
 * MiSK Україна: dostawcę rozpoznajemy po ЄДРПОУ / РНОКПП / ІПН (pole seller_nip), słowa w tytułach są ukraińskie
 * (lib/country/ua/prepaid.ts), a nazwy porównujemy z cyrylicą.
 */

export interface PrepaidAccount {
  id: string
  company_id: string
  seller_nip: string | null
  seller_name: string
  counterparty_account: string | null
  title_hint: string | null
  auto_settle: boolean
  active: boolean
  /** „Liczymy od”: faktury wystawione wcześniej są zamknięte (rozliczone przed startem), a saldo liczy się od zera od tej daty */
  start_date?: string | null
  note?: string | null
}

export interface PrepaidTxLike {
  amount: number
  matched_amount: number
  title: string | null
  counterparty_name: string | null
  counterparty_account: string | null
}

/** Tytuł przelewu, który wygląda na zasilenie konta u dostawcy (a nie zapłatę faktury) – słowa ukraińskie, rosyjskie i angielskie. */
export const TOPUP_TITLE = UA_TOPUP_TITLE

/** Wydatek z tytułem typu „поповнення рахунку”, „передоплата”, „аванс” (bez rozpoznanego konta przedpłatowego). */
export function looksLikeTopUp(tx: Pick<PrepaidTxLike, 'amount' | 'title' | 'counterparty_name'>): boolean {
  if (tx.amount >= 0) return false
  const text = `${tx.title ?? ''} ${tx.counterparty_name ?? ''}`
  // Przelew między własnymi rachunkami i zaliczki dla pracowników (płace, delegacje, підзвіт) to nie przedpłata u dostawcy
  if (UA_NOT_TOPUP.test(text)) return false
  return TOPUP_TITLE.test(text)
}

const accDigits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '').slice(-26)

/** Czy nazwa kontrahenta z wyciągu pasuje do nazwy dostawcy (wspólne znaczące słowo, np. „ОККО”; formy prawne ТОВ, ФОП, ПП się nie liczą). */
export function nameMatches(sellerName: string | null | undefined, text: string | null | undefined): boolean {
  const a = [...uaWords(sellerName)].filter(w => w.length >= 4)
  if (!a.length) return false
  const b = uaWords(text)
  return a.some(w => b.has(w))
}

/**
 * Konto przedpłatowe, którego dotyczy wydatek: ten sam rachunek odbiorcy (IBAN), ЄДРПОУ / РНОКПП dostawcy w tytule,
 * słowo z pola „słowa w tytule” albo nazwa dostawcy w nazwie odbiorcy. Tylko aktywne konta.
 * Zwraca też, po czym rozpoznano (do podpowiedzi na ekranie).
 */
export function accountForTx(tx: PrepaidTxLike, accounts: PrepaidAccount[]): { account: PrepaidAccount; reason: string } | null {
  if (tx.amount >= 0) return null
  const active = accounts.filter(a => a.active)
  if (!active.length) return null
  const digits = accDigits(tx.counterparty_account)
  if (digits.length >= 10) {
    const hit = active.find(a => accDigits(a.counterparty_account) === digits)
    if (hit) return { account: hit, reason: 'той самий рахунок отримувача' }
  }
  const text = `${tx.title ?? ''} ${tx.counterparty_name ?? ''}`
  const codes = uaCodesInText(text)
  const byNip = active.find(a => [...codes].some(c => sameUaSupplier(a.seller_nip, c)))
  if (byNip) return { account: byNip, reason: 'код ЄДРПОУ / РНОКПП постачальника в призначенні платежу' }
  const flat = uaCompact(text)
  const byHint = active.find(a => {
    const h = uaCompact(a.title_hint)
    return h.length >= 3 && flat.includes(h)
  })
  if (byHint) return { account: byHint, reason: 'слово з призначення платежу' }
  const byName = active.filter(a => nameMatches(a.seller_name, tx.counterparty_name))
  // Nazwa wystarcza tylko, gdy jest jednoznaczna, a przelew nie wskazuje rachunku innego niż zapisany
  if (byName.length === 1 && !(digits.length >= 10 && accDigits(byName[0].counterparty_account).length >= 10)) {
    return { account: byName[0], reason: 'назва постачальника' }
  }
  return null
}

/** Dostawca z faktur zakupowych, który najlepiej pasuje do nazwy odbiorcy przelewu (podpowiedź w oknie). */
export function guessSeller<T extends { seller_name: string | null; seller_nip: string | null }>(tx: Pick<PrepaidTxLike, 'title' | 'counterparty_name'>, sellers: T[]): T | null {
  const text = `${tx.counterparty_name ?? ''} ${tx.title ?? ''}`
  const codes = uaCodesInText(text)
  const byNip = sellers.find(s => [...codes].some(c => sameUaSupplier(s.seller_nip, c)))
  if (byNip) return byNip
  const tw = uaWords(tx.counterparty_name || tx.title)
  let best: T | null = null
  let bestScore = 0
  for (const s of sellers) {
    const sw = [...uaWords(s.seller_name)].filter(w => w.length >= 3)
    if (!sw.length) continue
    const common = sw.filter(w => tw.has(w)).length
    const score = common / sw.length
    if (common && score > bestScore) {
      best = s
      bestScore = score
    }
  }
  return best
}

/** Początek notatki konta założonego automatycznie (znaczek na zakładce przedpłat). */
export const AUTO_NOTE = 'Розпізнано автоматично'

/**
 * Dostawca przedpłatowy do założenia automatycznie: wydatek wygląda na zasilenie konta,
 * a nazwa odbiorcy ma wspólne znaczące słowo z dostawcą z faktur zakupowych. Bez zgodnej nazwy nic nie zakładamy.
 */
export function supplierForTopUp<T extends { seller_name: string | null; seller_nip: string | null }>(
  tx: Pick<PrepaidTxLike, 'amount' | 'title' | 'counterparty_name'>,
  sellers: T[],
): T | null {
  if (!looksLikeTopUp(tx)) return null
  const g = guessSeller(tx, sellers)
  if (!g || !g.seller_nip) return null
  return nameMatches(g.seller_name, tx.counterparty_name || tx.title) ? g : null
}

/** Faktury do zamknięcia przy starcie przedpłat: wystawione przed datą „Liczymy od”. */
export function closedAtStart<T extends { issue_date: string | null }>(invoices: T[], start: string | null | undefined): T[] {
  if (!start) return []
  return invoices.filter(i => !!i.issue_date && i.issue_date < start)
}

export interface TopUpSlot {
  id: string
  booking_date: string
  /** ile zostało z tego zasilenia */
  free: number
}

export interface OpenCharge {
  id: string
  issue_date: string | null
  /** ile zostało do zapłaty na fakturze */
  remaining: number
}

export interface Allocation {
  tx_id: string
  invoice_id: string
  amount: number
}

/**
 * Rozliczenie faktur z salda przedpłaty: najstarsze faktury z najstarszych zasileń (FIFO).
 * Faktura sprzed pierwszego zasilenia (since) nie schodzi z przedpłaty — była opłacana inaczej.
 * Gdy saldo się kończy, faktura zostaje rozliczona częściowo; resztę pokryje następne zasilenie.
 */
export function allocatePrepaid(topUps: TopUpSlot[], invoices: OpenCharge[], since: string | null): Allocation[] {
  const slots = [...topUps].filter(t => t.free > 0.005).sort((a, b) => a.booking_date.localeCompare(b.booking_date) || a.id.localeCompare(b.id)).map(t => ({ ...t }))
  const queue = [...invoices]
    .filter(i => i.remaining > 0.005 && (!since || !i.issue_date || i.issue_date >= since))
    .sort((a, b) => (a.issue_date ?? '').localeCompare(b.issue_date ?? '') || a.id.localeCompare(b.id))
  const out: Allocation[] = []
  let s = 0
  for (const inv of queue) {
    let need = round2(inv.remaining)
    while (need > 0.005 && s < slots.length) {
      const slot = slots[s]
      const take = round2(Math.min(need, slot.free))
      if (take > 0.005) {
        const prev = out.find(o => o.tx_id === slot.id && o.invoice_id === inv.id)
        if (prev) prev.amount = round2(prev.amount + take)
        else out.push({ tx_id: slot.id, invoice_id: inv.id, amount: take })
        need = round2(need - take)
        slot.free = round2(slot.free - take)
      }
      if (slot.free <= 0.005) s++
    }
    if (s >= slots.length) break
  }
  return out
}
