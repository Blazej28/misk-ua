/**
 * Stan kasy (gotówka w firmie) — część bez bazy danych.
 *
 * Saldo kasy liczymy z tego, co już jest w aplikacji:
 *  - zakupy zapłacone gotówką (faktury zakupowe i dokumenty z płatnością „gotówka”) → kasa maleje,
 *  - sprzedaż zapłacona gotówką (wpłaty gotówkowe na fakturach sprzedaży) → kasa rośnie,
 *  - wypłaty gotówki z rachunku firmy (bankomat, kasa banku) → kasa rośnie,
 *  - wpłaty gotówki na rachunek (wpłatomat, kasa banku) → kasa maleje,
 *  - stan początkowy i ręczne wpłaty / wypłaty z kasy wpisane przez użytkownika.
 * Każdą pozycję policzoną automatycznie można wyłączyć („Nie licz”), a podejrzaną operację
 * z wyciągu dołączyć ręcznie („Licz do kasy”).
 *
 * Podwójne liczenie: faktura oznaczona „gotówka”, ale powiązana z operacją z wyciągu
 * (zapłacona z rachunku), nie zmienia kasy — tę zasadę stosuje cash-store przy odczycie.
 */

export type CashSource = 'opening' | 'manual' | 'bank' | 'purchase' | 'sale' | 'document'
export type CashRefType = 'bank_tx' | 'purchase' | 'sale_payment' | 'sale_invoice' | 'ksef_sale' | 'document'

export interface CashMove {
  /** stały klucz pozycji, np. purchase:<id>, manual:<id> */
  key: string
  date: string
  /** wpływ na kasę: + zwiększa, − zmniejsza */
  amount: number
  source: CashSource
  label: string
  counterparty?: string | null
  ref_type?: CashRefType
  ref_id?: string
  /** id wpisu w company_cash_entries (ręczne pozycje, stan początkowy, dołączone operacje) */
  entry_id?: string
  /** wyłączona przez użytkownika („Nie licz”) — nie wchodzi do salda */
  excluded?: boolean
  /** adres podglądu dokumentu źródłowego */
  href?: string
}

export interface CashEntry {
  id: string
  kind: 'opening' | 'in' | 'out' | 'include' | 'exclude'
  entry_date: string
  amount: number
  description: string | null
  ref_type: string | null
  ref_id: string | null
}

export interface CashLedger {
  balance: number
  opening: { id: string; date: string; amount: number } | null
  totals: { in: number; out: number }
  /** pozycje od najnowszej, z saldem po każdej (saldo tylko dla liczonych) */
  moves: (CashMove & { running: number | null })[]
  /** liczba pozycji sprzed stanu początkowego (pominięte) */
  beforeOpening: number
  lastDate: string | null
}

export const round2 = (n: number) => Math.round(n * 100) / 100

export const refKey = (refType: string, refId: string) => `${refType}:${refId}`

// --- Operacje gotówkowe na wyciągu -------------------------------------------------------------

const FEE = /prowizj|op[łl]at[ay] za|poplatok|komisi|коміс/i
const WITHDRAWAL = [
  // „bankomat”, „w bankomacie”, „z bankomatu”
  /bankoma(t|ci)/i,
  /\bATM\b/i,
  /ATM-TX/i,
  /wyp[łl]at[ay]? got[oó]wk/i,
  /wyp[łl]ata (w|z) kas/i,
  /wyp[łl]at[aęy]? got\./i,
  /v[ýy]ber (z bankomatu|hotovosti|v hotovosti)/i,
  /v[ýy]ber z ATM/i,
  /зняття готівк/i,
  /видача готівк/i,
  /банкомат/i,
]
const DEPOSIT = [
  /wp[łl]atomat/i,
  /wp[łl]at[ay]? got[oó]wk/i,
  /wp[łl]ata (w|do) kas/i,
  /vklad (hotovosti|v hotovosti)/i,
  /vkladomat/i,
  /внесення готівк/i,
  /поповнення готівк/i,
]
// sam tytuł „WYPŁATA” (PL), „VÝBER” (SK), „ВИДАЧА” / „ВИДАЧА КОШТІВ” (UA)
const BARE_WITHDRAWAL = /^\s*(wyp[łl]ata|v[ýy]ber|видача( коштів)?)\s*$/i
// prowizja „za wypłatę gotówki w kasie”, „poplatok za výber hotovosti na pobočke”, „комісія за видачу готівки в касі”
const BRANCH_FEE = /wyp[łl]at\S*\s+got|v[ýy]ber\S*\s+(v\s+)?hotovost|видач\S*\s+готівк/i
const ATM_FEE = /bankoma|банкомат|\bATM\b/i

/** Prowizja banku za wypłatę gotówki w kasie (okienku) — znak, że operacja „WYPŁATA” z tego dnia to gotówka. */
export const isBranchCashFee = (title: string | null | undefined) => !!title && FEE.test(title) && BRANCH_FEE.test(title) && !ATM_FEE.test(title)

const MAYBE = /got[oó]wk|\bcash\b|hotovos|готівк/i

/**
 * Rodzaj operacji z wyciągu z punktu widzenia kasy:
 *  - 'withdrawal' — wypłata gotówki z rachunku (kwota ujemna) → kasa rośnie,
 *  - 'deposit' — wpłata gotówki na rachunek (kwota dodatnia) → kasa maleje,
 *  - 'maybe' — w opisie jest „gotówka”, ale nie wiadomo, czy to kasa firmy (podpowiedź do ręcznego dołączenia),
 *  - null — nie dotyczy kasy.
 * Prowizje za bankomat to koszt banku, nie gotówka w kasie.
 */
export function cashBankKind(
  title: string | null | undefined,
  counterparty: string | null | undefined,
  amount: number,
  /** tego dnia na tym rachunku jest prowizja „za wypłatę gotówki w kasie” banku */
  branchFeeSameDay = false,
): 'withdrawal' | 'deposit' | 'maybe' | null {
  const text = `${title ?? ''} ${counterparty ?? ''}`
  if (!text.trim() || !amount || FEE.test(text)) return null
  // Wypłata w okienku banku: sam tytuł „WYPŁATA”, a obok prowizja za wypłatę gotówki w kasie
  if (amount < 0 && branchFeeSameDay && BARE_WITHDRAWAL.test(title ?? '')) return 'withdrawal'
  if (amount < 0 && WITHDRAWAL.some(r => r.test(text))) return 'withdrawal'
  if (amount > 0 && DEPOSIT.some(r => r.test(text))) return 'deposit'
  if (MAYBE.test(text)) return 'maybe'
  return null
}

/** Słowa do wstępnego zawężenia operacji w bazie (ilike); ostateczna decyzja w cashBankKind. */
export const BANK_CASH_WORDS = [
  'bankoma',
  'wypłatę got',
  'wyplate got',
  'atm',
  'gotówk',
  'gotowk',
  'wpłatomat',
  'wplatomat',
  'cash',
  'hotovos',
  'výber',
  'vyber',
  'vklad',
  'готівк',
  'банкомат',
  'видач',
]

// --- Saldo ------------------------------------------------------------------------------------------

/**
 * Łączy pozycje automatyczne z wpisami użytkownika i liczy saldo.
 * Stan początkowy ustala dzień startu: pozycje wcześniejsze nie wchodzą do salda (są już w kwocie startowej).
 */
export function buildLedger(auto: CashMove[], entries: CashEntry[], labels: { opening: string; in: string; out: string }): CashLedger {
  const excluded = new Set(entries.filter(e => e.kind === 'exclude' && e.ref_type && e.ref_id).map(e => refKey(e.ref_type!, e.ref_id!)))
  const openingEntry = entries.filter(e => e.kind === 'opening').sort((a, b) => b.entry_date.localeCompare(a.entry_date))[0] ?? null
  const opening = openingEntry ? { id: openingEntry.id, date: openingEntry.entry_date, amount: round2(Number(openingEntry.amount)) } : null

  const all: CashMove[] = []
  const seen = new Set<string>()
  for (const m of auto) {
    if (seen.has(m.key)) continue
    seen.add(m.key)
    all.push({ ...m, excluded: m.ref_type && m.ref_id ? excluded.has(refKey(m.ref_type, m.ref_id)) : false })
  }
  for (const e of entries) {
    if (e.kind === 'in' || e.kind === 'out') {
      const amt = Math.abs(Number(e.amount))
      all.push({
        key: `manual:${e.id}`,
        date: e.entry_date,
        amount: round2(e.kind === 'in' ? amt : -amt),
        source: 'manual',
        label: e.description?.trim() || (e.kind === 'in' ? labels.in : labels.out),
        entry_id: e.id,
      })
    }
  }

  let beforeOpening = 0
  const counted = all.filter(m => {
    if (opening && m.date < opening.date) {
      beforeOpening++
      return false
    }
    return true
  })
  if (opening) {
    counted.push({ key: `opening:${opening.id}`, date: opening.date, amount: opening.amount, source: 'opening', label: labels.opening, entry_id: opening.id })
  }

  // Od najstarszej: stan początkowy pierwszy w swoim dniu, potem wpływy przed wydatkami
  const rank = (m: CashMove) => (m.source === 'opening' ? 0 : m.amount >= 0 ? 1 : 2)
  counted.sort((a, b) => a.date.localeCompare(b.date) || rank(a) - rank(b) || a.key.localeCompare(b.key))
  let bal = 0
  let tin = 0
  let tout = 0
  const withRunning = counted.map(m => {
    if (m.excluded) return { ...m, running: null }
    bal = round2(bal + m.amount)
    if (m.source !== 'opening') {
      if (m.amount >= 0) tin += m.amount
      else tout += -m.amount
    }
    return { ...m, running: bal }
  })
  const lastDate = withRunning.length ? withRunning[withRunning.length - 1].date : null
  return {
    balance: round2(bal),
    opening,
    totals: { in: round2(tin), out: round2(tout) },
    moves: withRunning.reverse(),
    beforeOpening,
    lastDate,
  }
}
